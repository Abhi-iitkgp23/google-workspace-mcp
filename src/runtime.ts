import { google } from "googleapis";
import { createCredentialProvider } from "./auth/credentialProvider.js";
import { createGoogleOAuth } from "./auth/googleOAuth.js";
import { createEncryptedFileTokenStore, createEnvTokenStore } from "./auth/tokenStore.js";
import { OAUTH_SCOPES } from "./types.js";
import { loadConfig, type AppConfig } from "./config/env.js";
import { createGmailApi, createGmailService } from "./integrations/gmail/gmailClient.js";
import {
  createGoogleDocsApi,
  createGoogleDocsService,
} from "./integrations/googleDocs/docsClient.js";
import { createLogger } from "./logging/logger.js";
import type { RuntimeDeps } from "./mcp/deps.js";

export function createRuntime(config: AppConfig = loadConfig()): RuntimeDeps {
  const logger = createLogger({
    level: config.logLevel,
    stream: "stderr",
  });
  const tokenStore = config.googleRefreshToken
    ? createEnvTokenStore({
        principal: config.localUserId,
        refreshToken: config.googleRefreshToken,
        scopes: [...OAUTH_SCOPES],
        ...(config.googleAccessToken ? { accessToken: config.googleAccessToken } : {}),
      })
    : createEncryptedFileTokenStore({
        path: config.googleTokenStorePath,
        encryptionKey: config.tokenEncryptionKey ?? "dev-only-token-encryption-key-change-me",
      });
  const googleOAuth = createGoogleOAuth({ config, tokenStore, logger });
  const credentials = createCredentialProvider({
    googleOAuth,
    defaultPrincipal: config.localUserId,
  });

  return {
    config,
    logger,
    tokenStore,
    googleOAuth,
    credentials,
    gmail: createGmailService({
      getGmailApi: async (principal) => {
        const auth = await googleOAuth.createAuthClient(principal ?? config.localUserId);
        return createGmailApi(google.gmail({ version: "v1", auth }));
      },
    }),
    docs: createGoogleDocsService({
      getDocsApi: async (principal) => {
        const auth = await googleOAuth.createAuthClient(principal ?? config.localUserId);
        return createGoogleDocsApi(google.docs({ version: "v1", auth }));
      },
    }),
  };
}
