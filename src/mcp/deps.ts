import type { GoogleOAuth } from "../auth/googleOAuth.js";
import type { TokenStore } from "../auth/tokenStore.js";
import type { AppConfig } from "../config/env.js";
import type { Logger } from "../logging/logger.js";
import type {
  CredentialProvider,
  GmailService,
  GoogleDocsService,
} from "../types.js";

export interface ServerDeps {
  config: AppConfig;
  logger: Logger;
  tokenStore: TokenStore;
  googleOAuth: GoogleOAuth;
  credentials: CredentialProvider;
  gmail: GmailService;
  docs: GoogleDocsService;
  principal: string;
}

export type RuntimeDeps = Omit<ServerDeps, "principal">;
