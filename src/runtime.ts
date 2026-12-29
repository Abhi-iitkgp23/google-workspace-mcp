import { createSqliteApprovalService } from "./approvals/approval-service.js";
import { createGoogleOAuth } from "./auth/google-oauth.js";
import { createEncryptedFileTokenStore } from "./auth/token-store.js";
import { loadConfig, type AppConfig } from "./config/env.js";
import {
  createSqliteOperationStore,
  sqlitePathFromUrl,
} from "./idempotency/operation-store.js";
import { createLogger } from "./observability/logger.js";
import { createDocsMcpProvider } from "./providers/google-workspace-mcp/docs-mcp-client.js";
import { createGmailMcpProvider } from "./providers/google-workspace-mcp/gmail-mcp-client.js";
import { createUpstreamMcpClient } from "./providers/google-workspace-mcp/mcp-upstream-client.js";
import type { RuntimeDeps } from "./server/deps.js";

export function createRuntime(config: AppConfig = loadConfig()): RuntimeDeps {
  const logger = createLogger({
    level: config.logLevel,
    stream: "stderr",
  });
  const tokenStore = createEncryptedFileTokenStore({
    path: config.tokenStorePath,
    encryptionKey: config.tokenEncryptionKey ?? "dev-only-token-encryption-key-change-me",
  });
  const googleOAuth = createGoogleOAuth({ config, tokenStore, logger });
  const dbPath = sqlitePathFromUrl(config.operationStoreUrl);
  const approvalService = createSqliteApprovalService(dbPath);
  const operationStore = createSqliteOperationStore(dbPath);
  const upstream = createUpstreamMcpClient(logger);
  return {
    config,
    logger,
    tokenStore,
    googleOAuth,
    approvalService,
    operationStore,
    gmailProvider: createGmailMcpProvider({ url: config.gmailMcpUrl, client: upstream }),
    docsProvider: createDocsMcpProvider({ url: config.docsMcpUrl, client: upstream }),
  };
}
