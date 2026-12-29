import type { ServerDeps } from "../server/deps.js";
import {
  AppError,
  createOperationId,
  envelopeFromError,
  successEnvelope,
} from "../observability/errors.js";
import { GMAIL_DRAFT_SCOPE } from "../types/contracts.js";
import { validateCreateDraftInput } from "../validation/email.js";
import { resolveGoogleSession, audit } from "./pipeline.js";
import { toolResult } from "./result.js";

export async function handleCreateDraft(raw: unknown, deps: ServerDeps) {
  const operationId = createOperationId();
  try {
    const input = validateCreateDraftInput(raw);
    const credentials = await resolveGoogleSession({
      principal: deps.principal,
      googleOAuth: deps.googleOAuth,
      requiredScopes: [GMAIL_DRAFT_SCOPE],
    });
    const outcome = await deps.gmailProvider.createDraft(input, {
      userId: deps.principal.userId,
      accessToken: credentials.accessToken,
      timeoutMs: deps.config.requestTimeoutMs,
    });
    if (outcome.kind === "input_required") {
      throw new AppError(
        "CAPABILITY_UNAVAILABLE",
        "Google requested confirmation for this draft. Retry after completing the Google Workspace approval flow.",
      );
    }
    const envelope = successEnvelope(operationId, "DRAFT_CREATED", "Draft created successfully.", {
      draft_id: outcome.value.draftId,
      thread_id: outcome.value.threadId,
      url: outcome.value.url,
    });
    audit(deps.logger, {
      userId: deps.principal.userId,
      tool: "gmail_create_draft",
      target: credentials.email,
      outcome: "DRAFT_CREATED",
      operationId,
    });
    return toolResult(envelope);
  } catch (error) {
    audit(deps.logger, {
      userId: deps.principal.userId,
      tool: "gmail_create_draft",
      outcome: "FAILED",
      operationId,
    });
    return toolResult(envelopeFromError(operationId, error));
  }
}
