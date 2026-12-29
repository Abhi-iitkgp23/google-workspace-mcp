import type { ServerDeps } from "../server/deps.js";
import {
  createOperationId,
  envelopeFromError,
  successEnvelope,
} from "../observability/errors.js";
import { TOOL_NAMES } from "../types/contracts.js";
import { audit } from "./pipeline.js";
import { toolResult } from "./result.js";

export async function handleConnectionStatus(_raw: unknown, deps: ServerDeps) {
  const operationId = createOperationId();
  try {
    const credentials = await deps.tokenStore.get(deps.principal.userId);
    const connected = Boolean(credentials);
    const envelope = successEnvelope(
      operationId,
      connected ? "CONNECTED" : "DISCONNECTED",
      connected
        ? "Google Workspace is connected for this user."
        : "No Google account is connected for this user.",
      {
        gmail_connected: connected,
        docs_connected: connected,
        enabled_tools: deps.config.enabledTools,
        account_email:
          connected && deps.principal.discloseEmail ? credentials?.email : undefined,
        writes_require_approval: true,
        send_endpoint: deps.config.gmailMcpUrl,
        docs_endpoint: deps.config.docsMcpUrl,
        draft_tool: TOOL_NAMES.gmailCreateDraft,
      },
    );
    audit(deps.logger, {
      userId: deps.principal.userId,
      tool: TOOL_NAMES.connectionStatus,
      outcome: connected ? "CONNECTED" : "DISCONNECTED",
      operationId,
    });
    return toolResult(envelope);
  } catch (error) {
    return toolResult(envelopeFromError(operationId, error));
  }
}
