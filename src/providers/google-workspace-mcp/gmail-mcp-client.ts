import { AppError } from "../../observability/errors.js";
import type { CreateDraftInput, SendEmailInput } from "../../types/contracts.js";
import { GMAIL_UPSTREAM_TOOLS } from "../../types/contracts.js";
import type {
  CreateDraftResult,
  GmailProvider,
  ProviderCallContext,
  ProviderOutcome,
  SendEmailResult,
} from "../gmail-provider.js";
import { asRecord, asString, type UpstreamClient } from "./mcp-upstream-client.js";

export function createGmailMcpProvider(options: {
  url: string;
  client: UpstreamClient;
}): GmailProvider {
  const allowed = new Set<string>(GMAIL_UPSTREAM_TOOLS);

  const call = async (
    name: (typeof GMAIL_UPSTREAM_TOOLS)[number],
    args: Record<string, unknown>,
    context: ProviderCallContext,
  ) => {
    if (!allowed.has(name)) {
      throw new AppError("CAPABILITY_UNAVAILABLE", `Upstream Gmail tool ${name} is not allowlisted.`);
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
    async createDraft(input, context) {
      const outcome = await call("create_draft", mapDraftArgs(input), context);
      if (outcome.kind === "input_required") return outcome;
      return { kind: "complete", value: normalizeDraft(outcome.value) };
    },
    async sendEmail(input, context) {
      const outcome = await call("send_message", mapSendArgs(input), context);
      if (outcome.kind === "input_required") return outcome;
      return { kind: "complete", value: normalizeSend(outcome.value) };
    },
  };
}

export function mapDraftArgs(input: CreateDraftInput): Record<string, unknown> {
  return compact({
    to: input.to,
    cc: input.cc,
    bcc: input.bcc,
    subject: input.subject,
    body: input.body_text,
    htmlBody: input.body_html,
  });
}

export function mapSendArgs(input: SendEmailInput): Record<string, unknown> {
  return compact({
    to: input.to,
    cc: input.cc,
    bcc: input.bcc,
    subject: input.subject,
    body: input.body_text,
    htmlBody: input.body_html,
    replyThreadId: input.thread_id,
  });
}

function normalizeDraft(value: unknown): CreateDraftResult {
  const record = asRecord(value);
  const draftId = asString(record.id) ?? asString(record.draftId);
  if (!draftId) {
    throw new AppError("PROVIDER_UNAVAILABLE", "Gmail MCP did not return a draft identifier.");
  }
  return {
    draftId,
    threadId: asString(record.threadId),
    url: asString(record.viewUrl),
    sender: asString(record.sender),
  };
}

function normalizeSend(value: unknown): SendEmailResult {
  const record = asRecord(value);
  const messageId = asString(record.id) ?? asString(record.messageId);
  if (!messageId) {
    throw new AppError("PROVIDER_UNAVAILABLE", "Gmail MCP did not return a message identifier.");
  }
  return {
    messageId,
    threadId: asString(record.threadId),
    sender: asString(record.sender),
    timestamp: asString(record.date),
    url: asString(record.viewUrl),
  };
}

function compact(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(value).filter(([, nested]) => nested !== undefined),
  );
}

export type { ProviderOutcome };
