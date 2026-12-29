import type { ApprovalService } from "../approvals/approval-service.js";
import type { GoogleOAuth } from "../auth/google-oauth.js";
import type { TokenStore } from "../auth/token-store.js";
import type { AppConfig } from "../config/env.js";
import type { OperationStore } from "../idempotency/operation-store.js";
import type { Logger } from "../observability/logger.js";
import type { DocsProvider } from "../providers/docs-provider.js";
import type { GmailProvider } from "../providers/gmail-provider.js";
import type { Principal } from "../types/contracts.js";

export interface ServerDeps {
  config: AppConfig;
  logger: Logger;
  tokenStore: TokenStore;
  googleOAuth: GoogleOAuth;
  approvalService: ApprovalService;
  operationStore: OperationStore;
  gmailProvider: GmailProvider;
  docsProvider: DocsProvider;
  principal: Principal;
}

export type RuntimeDeps = Omit<ServerDeps, "principal">;
