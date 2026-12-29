import { createMemoryApprovalService } from "../src/approvals/approval-service.js";
import { createMemoryTokenStore } from "../src/auth/token-store.js";
import type { AppConfig } from "../src/config/env.js";
import { createMemoryOperationStore } from "../src/idempotency/operation-store.js";
import { createLogger } from "../src/observability/logger.js";
import type { DocsProvider } from "../src/providers/docs-provider.js";
import type { GmailProvider } from "../src/providers/gmail-provider.js";
import type { ServerDeps } from "../src/server/deps.js";
import type { GoogleCredentialSet } from "../src/types/contracts.js";
import { ALL_TOOL_NAMES } from "../src/types/contracts.js";

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    serverName: "google-workspace-actions",
    transport: "stdio",
    logLevel: "error",
    enabledTools: [...ALL_TOOL_NAMES],
    gmailMcpUrl: "https://gmailmcp.googleapis.com/mcp/v1",
    docsMcpUrl: "https://docsmcp.googleapis.com/mcp/v1",
    googleOAuthClientId: "test-client",
    googleOAuthClientSecret: "test-secret",
    googleOAuthRedirectUri: "http://127.0.0.1:8765/oauth/callback",
    approvalTtlSeconds: 600,
    idempotencyTtlSeconds: 86400,
    requestTimeoutMs: 5000,
    maxRequestBytes: 1_048_576,
    operationStoreUrl: "sqlite:.data/test.sqlite",
    tokenStorePath: ".data/test-tokens.json",
    tokenEncryptionKey: "a".repeat(64),
    requestStateKey: "test-request-state-key-32-bytes!!",
    localUserId: "user-1",
    discloseAccountEmail: true,
    verifiedHostWriteGate: false,
    allowMissingOAuth: true,
    httpHost: "127.0.0.1",
    httpPort: 3000,
    publicBaseUrl: "http://127.0.0.1:3000",
    httpRequireHttps: false,
    hostAuthRequiredScopes: ["mcp"],
    ...overrides,
  };
}

export function connectedCredentials(userId = "user-1"): GoogleCredentialSet {
  return {
    userId,
    accessToken: "ya29.test-token",
    refreshToken: "refresh-token",
    expiryDate: Date.now() + 3_600_000,
    scopes: [
      "email",
      "https://www.googleapis.com/auth/gmail.drafts.create",
      "https://www.googleapis.com/auth/gmail.send",
      "https://www.googleapis.com/auth/documents",
    ],
    tokenType: "Bearer",
    email: "tester@example.com",
  };
}

export function createFakeDeps(options?: {
  gmail?: Partial<GmailProvider>;
  docs?: Partial<DocsProvider>;
  connected?: boolean;
  userId?: string;
  config?: Partial<AppConfig>;
}): ServerDeps & {
  calls: { drafts: number; sends: number; reads: number; appends: number };
} {
  const userId = options?.userId ?? "user-1";
  const calls = { drafts: 0, sends: 0, reads: 0, appends: 0 };
  const logs: string[] = [];
  const tokenStore = createMemoryTokenStore(
    options?.connected === false ? [] : [connectedCredentials(userId)],
  );

  const gmailProvider: GmailProvider = {
    async createDraft() {
      calls.drafts += 1;
      return {
        kind: "complete",
        value: { draftId: "draft-1", threadId: "thread-1", url: "https://mail.google.com/draft-1" },
      };
    },
    async sendEmail() {
      calls.sends += 1;
      return {
        kind: "complete",
        value: {
          messageId: "msg-1",
          threadId: "thread-1",
          sender: "tester@example.com",
          timestamp: "2026-12-29T00:00:00Z",
          url: "https://mail.google.com/msg-1",
        },
      };
    },
    ...options?.gmail,
  };

  const docsProvider: DocsProvider = {
    async readDocument() {
      calls.reads += 1;
      return {
        kind: "complete",
        value: { documentId: "doc-1", title: "Test", revisionId: "rev-1", tabIds: [] },
      };
    },
    async appendText() {
      calls.appends += 1;
      return { kind: "complete", value: { documentId: "doc-1", revisionId: "rev-2" } };
    },
    ...options?.docs,
  };

  return {
    calls,
    config: testConfig(options?.config),
    logger: createLogger({
      level: "debug",
      sink: (line) => logs.push(line),
    }),
    tokenStore,
    googleOAuth: {
      scopesForEnabledTools: () => connectedCredentials().scopes,
      getValidCredentials: async (id) => {
        const stored = await tokenStore.get(id);
        if (!stored) {
          const { AppError } = await import("../src/observability/errors.js");
          throw new AppError("AUTH_REQUIRED", "No Google account is connected for this user.");
        }
        return stored;
      },
      authorizationUrl: () => "https://example.com",
      exchangeCode: async () => connectedCredentials(userId),
      disconnect: async (id) => tokenStore.delete(id),
      runLoopbackConsent: async () => connectedCredentials(userId),
    },
    approvalService: createMemoryApprovalService(),
    operationStore: createMemoryOperationStore(),
    gmailProvider,
    docsProvider,
    principal: { userId, discloseEmail: true },
  };
}

export const sampleDraft = {
  to: ["recipient@example.com"],
  subject: "Hello",
  body_text: "Body text",
};

export const sampleSend = {
  ...sampleDraft,
  idempotency_key: "send-key-1",
};

export const sampleAppend = {
  document_id: "doc-1",
  text: "Appended note",
  idempotency_key: "append-key-1",
};
