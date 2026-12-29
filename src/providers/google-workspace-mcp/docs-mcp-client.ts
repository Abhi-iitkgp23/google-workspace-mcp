import { AppError } from "../../observability/errors.js";
import { DOCS_UPSTREAM_TOOLS } from "../../types/contracts.js";
import type {
  AppendTextProviderInput,
  AppendTextResult,
  DocsProvider,
  ReadDocumentResult,
} from "../docs-provider.js";
import type { ProviderCallContext } from "../gmail-provider.js";
import { asRecord, asString, type UpstreamClient } from "./mcp-upstream-client.js";

const ALLOWED_REQUEST_KEYS = new Set(["insertText"]);

export function createDocsMcpProvider(options: {
  url: string;
  client: UpstreamClient;
}): DocsProvider {
  const allowed = new Set<string>(DOCS_UPSTREAM_TOOLS);

  const call = async (
    name: (typeof DOCS_UPSTREAM_TOOLS)[number],
    args: Record<string, unknown>,
    context: ProviderCallContext,
  ) => {
    if (!allowed.has(name)) {
      throw new AppError("CAPABILITY_UNAVAILABLE", `Upstream Docs tool ${name} is not allowlisted.`);
    }
    return options.client.callTool({
      url: options.url,
      accessToken: context.accessToken,
      name,
      arguments: args,
      timeoutMs: context.timeoutMs,
      requestState: context.requestState,
      inputResponses: context.inputResponses,
    });
  };

  return {
    async readDocument(input, context) {
      const outcome = await call("read_doc", { documentId: input.documentId }, context);
      if (outcome.kind === "input_required") return outcome;
      return { kind: "complete", value: normalizeRead(input.documentId, outcome.value, input.tabId) };
    },
    async appendText(input, context) {
      const body = buildAppendBatch(input);
      assertAppendOnly(body);
      const outcome = await call("update_doc", body, context);
      if (outcome.kind === "input_required") return outcome;
      return { kind: "complete", value: normalizeAppend(input.documentId, outcome.value) };
    },
  };
}

export function buildAppendBatch(input: AppendTextProviderInput): Record<string, unknown> {
  const endOfSegmentLocation: Record<string, unknown> = {};
  if (input.tabId) {
    endOfSegmentLocation.tabId = input.tabId;
  }
  const batch: Record<string, unknown> = {
    documentId: input.documentId,
    requests: [
      {
        insertText: {
          text: input.text,
          endOfSegmentLocation,
        },
      },
    ],
  };
  if (input.requiredRevisionId) {
    batch.writeControl = { requiredRevisionId: input.requiredRevisionId };
  }
  return batch;
}

export function assertAppendOnly(batch: Record<string, unknown>): void {
  const requests = batch.requests;
  if (!Array.isArray(requests) || requests.length !== 1) {
    throw new AppError(
      "INVALID_ARGUMENT",
      "Docs writes must contain exactly one insertText request.",
    );
  }
  const request = requests[0];
  if (!request || typeof request !== "object") {
    throw new AppError("INVALID_ARGUMENT", "Docs write request is malformed.");
  }
  const keys = Object.keys(request as Record<string, unknown>);
  if (keys.length !== 1 || !ALLOWED_REQUEST_KEYS.has(keys[0]!)) {
    throw new AppError(
      "INVALID_ARGUMENT",
      "Docs writes may only insert text. Delete, replace, and other updates are rejected.",
    );
  }
  const insertText = (request as { insertText?: { endOfSegmentLocation?: unknown; location?: unknown } })
    .insertText;
  if (!insertText?.endOfSegmentLocation || insertText.location) {
    throw new AppError(
      "INVALID_ARGUMENT",
      "Docs appends must use endOfSegmentLocation insertion.",
    );
  }
}

function normalizeRead(
  documentId: string,
  value: unknown,
  tabId?: string,
): ReadDocumentResult {
  const record = asRecord(value);
  const content = asRecord(record.content ?? record);
  const revisionId =
    asString(content.revisionId) ??
    asString(record.revisionId) ??
    asString(asRecord(content.document).revisionId);
  const tabIds = extractTabIds(content);
  if (tabId && tabIds.length > 0 && !tabIds.includes(tabId)) {
    throw new AppError("INVALID_ARGUMENT", "The requested tab_id was not found on this document.");
  }
  return {
    documentId,
    title: asString(content.title) ?? asString(record.title),
    revisionId,
    tabIds,
  };
}

function normalizeAppend(documentId: string, value: unknown): AppendTextResult {
  const record = asRecord(value);
  const writeControl = asRecord(record.writeControl);
  return {
    documentId,
    revisionId: asString(writeControl.requiredRevisionId) ?? asString(record.revisionId),
  };
}

function extractTabIds(content: Record<string, unknown>): string[] {
  const tabs = content.tabs;
  if (!Array.isArray(tabs)) return [];
  return tabs
    .map((tab) => asString(asRecord(tab).tabId) ?? asString(asRecord(asRecord(tab).tabProperties).tabId))
    .filter((item): item is string => Boolean(item));
}
