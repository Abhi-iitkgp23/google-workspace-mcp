import {
  inputRequired,
  type InputRequiredResult,
  type McpServer,
  type RequestStateCodec,
} from "@modelcontextprotocol/server";
import { canonicalAppendPayload, canonicalSendPayload, sha256Hex } from "../crypto/canonical.js";
import {
  AppError,
  createOperationId,
  envelopeFromError,
  isAppError,
  successEnvelope,
} from "../observability/errors.js";
import type { ServerDeps } from "../server/deps.js";
import type { AppendTextInput, ResultEnvelope, SendEmailInput } from "../types/contracts.js";
import {
  DOCS_WRITE_SCOPE,
  GMAIL_SEND_SCOPE,
  TOOL_NAMES,
} from "../types/contracts.js";
import { documentUrl, separatorText, validateAppendTextInput } from "../validation/document.js";
import { validateSendEmailInput } from "../validation/email.js";
import {
  hostSupportsFormElicitation,
  persistApproval,
  readApprovalDecision,
  readGoogleApproval,
  requestApproval,
  requestGoogleApproval,
} from "./approval.js";
import { googleApprovalResponses, bridgeGoogleInputRequired } from "../providers/google-workspace-mcp/elicitation-bridge.js";
import { audit, resolveGoogleSession } from "./pipeline.js";
import { toolResult } from "./result.js";

export type WriteFlowState =
  | {
      step: "await_approval";
      tool: typeof TOOL_NAMES.gmailSendEmail | typeof TOOL_NAMES.googleDocsAppendText;
      payloadHash: string;
    }
  | {
      step: "await_google";
      tool: typeof TOOL_NAMES.gmailSendEmail | typeof TOOL_NAMES.googleDocsAppendText;
      payloadHash: string;
      operationId: string;
      googleRequestState: string;
    };

export async function handleSendEmail(
  raw: unknown,
  ctx: Parameters<typeof hostSupportsFormElicitation>[0] & {
    mcpReq: {
      inputResponses?: Record<string, unknown>;
      requestState: <T>() => T | undefined;
    };
  },
  deps: ServerDeps,
  codec: RequestStateCodec<WriteFlowState>,
  server: McpServer,
) {
  return runWriteFlow({
    raw,
    ctx,
    deps,
    codec,
    server,
    tool: TOOL_NAMES.gmailSendEmail,
    validate: validateSendEmailInput,
    hash: (input: SendEmailInput) => sha256Hex(canonicalSendPayload(input)),
    preview: sendPreview,
    requiredScopes: [GMAIL_SEND_SCOPE],
    execute: async (input, credentials, operationId, google) => {
      const outcome = await deps.gmailProvider.sendEmail(input, {
        userId: deps.principal.userId,
        accessToken: credentials.accessToken,
        timeoutMs: deps.config.requestTimeoutMs,
        requestState: google?.requestState,
        inputResponses: google?.inputResponses,
      });
      if (outcome.kind === "input_required") return outcome;
      return {
        kind: "complete" as const,
        envelope: successEnvelope(operationId, "SENT", "Email sent successfully.", {
          message_id: outcome.value.messageId,
          thread_id: outcome.value.threadId,
          sender: outcome.value.sender ?? credentials.email,
          timestamp: outcome.value.timestamp,
          url: outcome.value.url,
        }),
      };
    },
  });
}

export async function handleAppendText(
  raw: unknown,
  ctx: Parameters<typeof hostSupportsFormElicitation>[0] & {
    mcpReq: {
      inputResponses?: Record<string, unknown>;
      requestState: <T>() => T | undefined;
    };
  },
  deps: ServerDeps,
  codec: RequestStateCodec<WriteFlowState>,
  server: McpServer,
) {
  return runWriteFlow({
    raw,
    ctx,
    deps,
    codec,
    server,
    tool: TOOL_NAMES.googleDocsAppendText,
    validate: validateAppendTextInput,
    hash: (input: AppendTextInput) => sha256Hex(canonicalAppendPayload(input)),
    preview: appendPreview,
    requiredScopes: [DOCS_WRITE_SCOPE],
    execute: async (input, credentials, operationId, google) => {
      const read = await deps.docsProvider.readDocument(
        { documentId: input.document_id, tabId: input.tab_id },
        {
          userId: deps.principal.userId,
          accessToken: credentials.accessToken,
          timeoutMs: deps.config.requestTimeoutMs,
        },
      );
      if (read.kind === "input_required") {
        return read;
      }
      const text = `${separatorText(input.separator ?? "blank_line")}${input.text}`;
      const outcome = await deps.docsProvider.appendText(
        {
          documentId: input.document_id,
          text,
          tabId: input.tab_id,
          requiredRevisionId: read.value.revisionId,
        },
        {
          userId: deps.principal.userId,
          accessToken: credentials.accessToken,
          timeoutMs: deps.config.requestTimeoutMs,
          requestState: google?.requestState,
          inputResponses: google?.inputResponses,
        },
      );
      if (outcome.kind === "input_required") return outcome;
      return {
        kind: "complete" as const,
        envelope: successEnvelope(operationId, "APPENDED", "Text appended successfully.", {
          document_id: input.document_id,
          url: documentUrl(input.document_id),
          appended_character_count: text.length,
          revision_id: outcome.value.revisionId,
        }),
      };
    },
  });
}

async function runWriteFlow<TInput extends { idempotency_key: string }>(options: {
  raw: unknown;
  ctx: {
    mcpReq: {
      envelope?: Record<string, unknown>;
      inputResponses?: Record<string, unknown>;
      requestState: <T>() => T | undefined;
    };
  };
  deps: ServerDeps;
  codec: RequestStateCodec<WriteFlowState>;
  server: McpServer;
  tool: WriteFlowState["tool"];
  validate: (raw: unknown) => TInput;
  hash: (input: TInput) => string;
  preview: (input: TInput) => string;
  requiredScopes: string[];
  execute: (
    input: TInput,
    credentials: Awaited<ReturnType<typeof resolveGoogleSession>>,
    operationId: string,
    google?: { requestState: string; inputResponses: Record<string, unknown> },
  ) => Promise<
    | { kind: "complete"; envelope: ResultEnvelope }
    | { kind: "input_required"; requestState: string; inputRequests: Record<string, unknown> }
  >;
}): Promise<ReturnType<typeof toolResult> | InputRequiredResult> {
  const operationId = createOperationId();
  try {
    const input = options.validate(options.raw);
    const payloadHash = options.hash(input);
    if (
      !hostSupportsFormElicitation(options.ctx, options.server) &&
      !options.deps.config.verifiedHostWriteGate
    ) {
      throw new AppError(
        "CAPABILITY_UNAVAILABLE",
        "This host cannot safely approve the write. Enable form elicitation or a verified host confirmation gate.",
      );
    }

    const credentials = await resolveGoogleSession({
      principal: options.deps.principal,
      googleOAuth: options.deps.googleOAuth,
      requiredScopes: options.requiredScopes,
    });

    const existing = options.deps.operationStore.get(
      options.deps.principal.userId,
      options.tool,
      input.idempotency_key,
    );
    if (existing) {
      if (existing.payloadHash !== payloadHash) {
        throw new AppError(
          "DUPLICATE_OPERATION",
          "This idempotency key was already used with a different payload.",
        );
      }
      if (existing.state === "SUCCEEDED" && existing.resultJson) {
        return toolResult(JSON.parse(existing.resultJson) as ResultEnvelope);
      }
      if (existing.state === "UNKNOWN") {
        throw new AppError(
          "UNKNOWN_OUTCOME",
          "The previous attempt has an unknown outcome. Do not retry automatically.",
        );
      }
      if (existing.state === "IN_PROGRESS") {
        throw new AppError("DUPLICATE_OPERATION", "This idempotency key is already in progress.");
      }
    }

    const state = options.ctx.mcpReq.requestState<WriteFlowState>();
    if (!state || state.step === "await_approval") {
      if (state && state.payloadHash !== payloadHash) {
        throw new AppError("APPROVAL_EXPIRED", "The payload changed after approval was requested.");
      }
      const decision = readApprovalDecision(options.ctx);
      if (decision === "denied") {
        throw new AppError(
          "PERMISSION_DENIED",
          "The user denied this action. Stop and do not retry with another write tool.",
        );
      }
      if (decision !== "accepted") {
        const minted = await options.codec.mint(
          { step: "await_approval", tool: options.tool, payloadHash },
          options.ctx as never,
        );
        const request = requestApproval(options.preview(input));
        return inputRequired({ ...request, requestState: minted });
      }

      const approval = persistApproval(options.deps.approvalService, {
        userId: options.deps.principal.userId,
        toolName: options.tool,
        payloadHash,
        ttlSeconds: options.deps.config.approvalTtlSeconds,
      });
      options.deps.approvalService.consume({
        approvalId: approval.approvalId,
        userId: options.deps.principal.userId,
        toolName: options.tool,
        payloadHash,
      });

      const claimed = options.deps.operationStore.claimInProgress({
        userId: options.deps.principal.userId,
        toolName: options.tool,
        idempotencyKey: input.idempotency_key,
        payloadHash,
        operationId,
      });
      if (claimed.state === "SUCCEEDED" && claimed.resultJson) {
        return toolResult(JSON.parse(claimed.resultJson) as ResultEnvelope);
      }

      return dispatch(options, input, credentials, claimed.operationId, payloadHash);
    }

    if (state.step === "await_google") {
      if (state.payloadHash !== payloadHash) {
        throw new AppError("APPROVAL_EXPIRED", "The payload changed during Google confirmation.");
      }
      const choice = readGoogleApproval(options.ctx);
      if (!choice) {
        const minted = await options.codec.mint(state, options.ctx as never);
        const request = requestGoogleApproval(
          "Google Workspace requires confirmation before this action can continue.",
        );
        return inputRequired({ ...request, requestState: minted });
      }
      if (choice === "DENY_ONCE") {
        throw new AppError(
          "PERMISSION_DENIED",
          "The user denied the Google Workspace confirmation. Stop and do not retry with another write tool.",
        );
      }
      return dispatch(options, input, credentials, state.operationId, payloadHash, {
        requestState: state.googleRequestState,
        inputResponses: googleApprovalResponses(choice),
      });
    }

    throw new AppError("APPROVAL_REQUIRED", "User approval is required for this exact payload.");
  } catch (error) {
    audit(options.deps.logger, {
      userId: options.deps.principal.userId,
      tool: options.tool,
      outcome: isAppError(error) ? error.code : "FAILED",
      operationId,
    });
    return toolResult(envelopeFromError(operationId, error));
  }
}

async function dispatch<TInput extends { idempotency_key: string }>(
  options: {
    ctx: { mcpReq: { requestState: <T>() => T | undefined } };
    deps: ServerDeps;
    codec: RequestStateCodec<WriteFlowState>;
    tool: WriteFlowState["tool"];
    execute: (
      input: TInput,
      credentials: Awaited<ReturnType<typeof resolveGoogleSession>>,
      operationId: string,
      google?: { requestState: string; inputResponses: Record<string, unknown> },
    ) => Promise<
      | { kind: "complete"; envelope: ResultEnvelope }
      | { kind: "input_required"; requestState: string; inputRequests: Record<string, unknown> }
    >;
  },
  input: TInput,
  credentials: Awaited<ReturnType<typeof resolveGoogleSession>>,
  operationId: string,
  payloadHash: string,
  google?: { requestState: string; inputResponses: Record<string, unknown> },
): Promise<ReturnType<typeof toolResult> | InputRequiredResult> {
  try {
    const outcome = await options.execute(input, credentials, operationId, google);
    if (outcome.kind === "input_required") {
      const bridged = bridgeGoogleInputRequired(outcome);
      const minted = await options.codec.mint(
        {
          step: "await_google",
          tool: options.tool,
          payloadHash,
          operationId,
          googleRequestState: bridged.requestState,
        },
        options.ctx as never,
      );
      const request = requestGoogleApproval(bridged.message);
      return inputRequired({ ...request, requestState: minted });
    }

    options.deps.operationStore.update({
      operationId,
      userId: options.deps.principal.userId,
      toolName: options.tool,
      idempotencyKey: input.idempotency_key,
      payloadHash,
      state: "SUCCEEDED",
      resultJson: JSON.stringify(outcome.envelope),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    audit(options.deps.logger, {
      userId: options.deps.principal.userId,
      tool: options.tool,
      outcome: outcome.envelope.success ? outcome.envelope.status : "FAILED",
      operationId,
      idempotencyKey: input.idempotency_key,
    });
    return toolResult(outcome.envelope);
  } catch (error) {
    const unknown = isTimeoutOrLost(error);
    options.deps.operationStore.update({
      operationId,
      userId: options.deps.principal.userId,
      toolName: options.tool,
      idempotencyKey: input.idempotency_key,
      payloadHash,
      state: unknown ? "UNKNOWN" : "FAILED",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    if (unknown) {
      throw new AppError(
        "UNKNOWN_OUTCOME",
        "The provider response was lost after dispatch. Do not retry automatically.",
        { cause: error },
      );
    }
    throw error;
  }
}

function sendPreview(input: SendEmailInput): string {
  return [
    "Approve sending this exact email?",
    `To: ${input.to.join(", ")}`,
    input.cc?.length ? `Cc: ${input.cc.join(", ")}` : undefined,
    input.bcc?.length ? `Bcc: ${input.bcc.join(", ")}` : undefined,
    `Subject: ${input.subject}`,
    "",
    input.body_text,
  ]
    .filter((line) => line !== undefined)
    .join("\n");
}

function appendPreview(input: AppendTextInput): string {
  return [
    "Approve appending this exact text to the document?",
    `Document: ${documentUrl(input.document_id)}`,
    input.tab_id ? `Tab: ${input.tab_id}` : undefined,
    `Separator: ${input.separator ?? "blank_line"}`,
    "",
    input.text,
  ]
    .filter((line) => line !== undefined)
    .join("\n");
}

function isTimeoutOrLost(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /timeout|aborted|ECONNRESET|network|fetch failed/i.test(text);
}
