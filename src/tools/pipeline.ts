import type { GoogleOAuth } from "../auth/google-oauth.js";
import { AppError } from "../observability/errors.js";
import type { Logger } from "../observability/logger.js";
import type { GoogleCredentialSet, Principal } from "../types/contracts.js";

export async function resolveGoogleSession(options: {
  principal: Principal;
  googleOAuth: GoogleOAuth;
  requiredScopes: string[];
}): Promise<GoogleCredentialSet> {
  const credentials = await options.googleOAuth.getValidCredentials(options.principal.userId);
  const granted = new Set(credentials.scopes);
  const missing = options.requiredScopes.filter((scope) => !granted.has(scope) && !hasBroaderScope(granted, scope));
  if (missing.length > 0 && credentials.scopes.length > 0) {
    throw new AppError(
      "INSUFFICIENT_SCOPE",
      "The connected Google account has not granted the required permission.",
    );
  }
  return credentials;
}

export function audit(
  logger: Logger,
  fields: {
    userId: string;
    tool: string;
    target?: string;
    outcome: string;
    operationId: string;
    idempotencyKey?: string;
    providerRequestId?: string;
  },
): void {
  logger.info("tool_audit", fields);
}

export function clientCapabilities(ctx: { mcpReq: { envelope?: Record<string, unknown> } }): unknown {
  return ctx.mcpReq.envelope;
}

function hasBroaderScope(granted: Set<string>, required: string): boolean {
  if (required.endsWith("/gmail.drafts.create") && granted.has("https://www.googleapis.com/auth/gmail.compose")) {
    return true;
  }
  if (required.endsWith("/documents.readonly") && granted.has("https://www.googleapis.com/auth/documents")) {
    return true;
  }
  return false;
}
