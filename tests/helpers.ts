import { createMemoryTokenStore } from "../src/auth/tokenStore.js";
import type { AppConfig } from "../src/config/env.js";
import { createLogger } from "../src/logging/logger.js";
import type { ServerDeps } from "../src/mcp/deps.js";
import type { GoogleCredentials, GoogleDocsService, GmailService } from "../src/types.js";

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    serverName: "google-workspace-mcp",
    transport: "stdio",
    logLevel: "error",
    googleClientId: "test-client",
    googleClientSecret: "test-secret",
    googleRedirectUri: "http://127.0.0.1:8765/oauth/callback",
    googleTokenStorePath: ".data/test-tokens.json",
    tokenEncryptionKey: "a".repeat(64),
    localUserId: "user-1",
    maxEmailBodyBytes: 100_000,
    maxDocAppendBytes: 100_000,
    requestTimeoutMs: 5000,
    httpHost: "127.0.0.1",
    httpPort: 3000,
    allowMissingOAuth: true,
    enableSend: true,
    ...overrides,
  };
}

export function connectedCredentials(principal = "user-1"): GoogleCredentials {
  return {
    principal,
    accessToken: "ya29.test-token",
    refreshToken: "refresh-token",
    expiryDate: Date.now() + 3_600_000,
    scopes: [
      "https://www.googleapis.com/auth/gmail.compose",
      "https://www.googleapis.com/auth/documents",
    ],
    tokenType: "Bearer",
    email: "tester@example.com",
  };
}

export function createFakeDeps(options?: {
  gmail?: Partial<GmailService>;
  docs?: Partial<GoogleDocsService>;
  connected?: boolean;
  principal?: string;
  config?: Partial<AppConfig>;
}): ServerDeps & {
  calls: { drafts: number; sends: number; appends: number };
  logs: string[];
} {
  const principal = options?.principal ?? "user-1";
  const calls = { drafts: 0, sends: 0, appends: 0 };
  const logs: string[] = [];
  const tokenStore = createMemoryTokenStore(
    options?.connected === false ? [] : [connectedCredentials(principal)],
  );

  const gmail: GmailService = {
    async createDraft() {
      calls.drafts += 1;
      return { draftId: "draft-1", threadId: "thread-1" };
    },
    async sendEmail() {
      calls.sends += 1;
      return { messageId: "msg-1", threadId: "thread-1" };
    },
    ...options?.gmail,
  };

  const docs: GoogleDocsService = {
    async appendContent(input) {
      calls.appends += 1;
      return {
        documentId: input.documentId,
        charactersAppended: [...input.content].length,
        revisionId: "rev-2",
      };
    },
    ...options?.docs,
  };

  return {
    calls,
    logs,
    config: testConfig(options?.config),
    logger: createLogger({
      level: "debug",
      sink: (line) => logs.push(line),
    }),
    tokenStore,
    googleOAuth: {
      scopes: () => connectedCredentials().scopes,
      getValidCredentials: async (id) => {
        const stored = await tokenStore.get(id);
        if (!stored) {
          const { AppError } = await import("../src/errors/appError.js");
          throw new AppError(
            "GOOGLE_AUTH_REQUIRED",
            "Google authorization is required before this action can be completed.",
          );
        }
        return stored;
      },
      createAuthClient: async () => {
        throw new Error("createAuthClient is not used in unit tests");
      },
      runLoopbackConsent: async () => connectedCredentials(principal),
      disconnect: async (id) => tokenStore.delete(id),
    },
    credentials: {
      getGoogleCredentials: async (id) => {
        const stored = await tokenStore.get(id ?? principal);
        if (!stored) {
          const { AppError } = await import("../src/errors/appError.js");
          throw new AppError(
            "GOOGLE_AUTH_REQUIRED",
            "Google authorization is required before this action can be completed.",
          );
        }
        return stored;
      },
    },
    gmail,
    docs,
    principal,
  };
}

export const sampleEmail = {
  to: ["recipient@example.com"],
  subject: "Hello",
  body: "Body text",
};

export const sampleAppend = {
  documentId: "doc-1",
  content: "Appended note",
};
