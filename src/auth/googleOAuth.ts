import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { CodeChallengeMethod } from "google-auth-library";
import { google } from "googleapis";
import type { AppConfig } from "../config/env.js";
import { AppError } from "../errors/appError.js";
import { mapGoogleError } from "../errors/googleErrorMapper.js";
import type { Logger } from "../logging/logger.js";
import { OAUTH_SCOPES, type GoogleCredentials } from "../types.js";
import { RefreshTokenRotationError, type TokenStore } from "./tokenStore.js";

const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";

export interface GoogleOAuth {
  scopes(): string[];
  getValidCredentials(principal: string): Promise<GoogleCredentials>;
  createAuthClient(principal: string): Promise<InstanceType<typeof google.auth.OAuth2>>;
  runLoopbackConsent(principal: string): Promise<GoogleCredentials>;
  disconnect(principal: string): Promise<void>;
}

export function createGoogleOAuth(options: {
  config: AppConfig;
  tokenStore: TokenStore;
  logger: Logger;
}): GoogleOAuth {
  const { config, tokenStore, logger } = options;

  const requireClient = () => {
    if (!config.googleClientId || !config.googleClientSecret || !config.googleRedirectUri) {
      throw new AppError(
        "AUTH_NOT_CONFIGURED",
        "Google OAuth is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI.",
      );
    }
    return {
      clientId: config.googleClientId,
      clientSecret: config.googleClientSecret,
      redirectUri: config.googleRedirectUri,
    };
  };

  const createClient = () => {
    const client = requireClient();
    return new google.auth.OAuth2(client.clientId, client.clientSecret, client.redirectUri);
  };

  return {
    scopes() {
      return [...OAUTH_SCOPES];
    },

    async getValidCredentials(principal) {
      const stored = await tokenStore.get(principal);
      if (!stored) {
        throw new AppError(
          "GOOGLE_AUTH_REQUIRED",
          "Google authorization is required before this action can be completed. Run npm run auth:google.",
        );
      }
      const missingScopes = OAUTH_SCOPES.filter((scope) => !stored.scopes.includes(scope));
      if (missingScopes.length > 0) {
        throw new AppError(
          "INSUFFICIENT_SCOPE",
          "The connected Google account is missing required scopes. Run npm run auth:google to grant gmail.compose and documents.",
        );
      }
      if (stored.expiryDate && stored.expiryDate - 60_000 > Date.now()) {
        return stored;
      }
      if (!stored.refreshToken) {
        throw new AppError(
          "GOOGLE_TOKEN_REFRESH_FAILED",
          "Google credentials expired and no refresh token is stored. Reconnect the Google account.",
        );
      }
      return refreshCredentials({ ...stored, principal });
    },

    async createAuthClient(principal) {
      const credentials = await this.getValidCredentials(principal);
      const client = createClient();
      client.setCredentials({
        access_token: credentials.accessToken,
        refresh_token: credentials.refreshToken,
        expiry_date: credentials.expiryDate,
        token_type: credentials.tokenType,
      });
      client.on("tokens", (tokens) => {
        void tokenStore
          .put({
            ...credentials,
            accessToken: tokens.access_token ?? credentials.accessToken,
            refreshToken: tokens.refresh_token ?? credentials.refreshToken,
            expiryDate: tokens.expiry_date ?? credentials.expiryDate,
            tokenType: tokens.token_type ?? credentials.tokenType,
          })
          .catch((error: unknown) => {
            logger.error("google_token_store_failed", {
              principal,
              message: error instanceof Error ? error.message : "token store failed",
            });
          });
      });
      return client;
    },

    async runLoopbackConsent(principal) {
      const clientConfig = requireClient();
      const redirect = new URL(clientConfig.redirectUri);
      if (redirect.hostname !== "127.0.0.1" && redirect.hostname !== "localhost") {
        throw new AppError(
          "AUTH_NOT_CONFIGURED",
          "Loopback consent requires a localhost GOOGLE_REDIRECT_URI.",
        );
      }

      const existing = await tokenStore.get(principal);
      const verifier = base64Url(randomBytes(32));
      const challenge = base64Url(createHash("sha256").update(verifier).digest());
      const state = base64Url(randomBytes(16));
      const oauth2 = createClient();
      const url = oauth2.generateAuthUrl({
        access_type: "offline",
        include_granted_scopes: false,
        prompt: existing?.refreshToken ? "select_account" : "consent select_account",
        scope: [...OAUTH_SCOPES],
        state,
        code_challenge: challenge,
        code_challenge_method: CodeChallengeMethod.S256,
      });

      const code = await waitForLoopbackCode({
        hostname: redirect.hostname,
        port: Number(redirect.port || "80"),
        path: redirect.pathname,
        expectedState: state,
        authorizationUrl: url,
        logger,
      });

      try {
        const { tokens } = await oauth2.getToken({ code, codeVerifier: verifier });
        const credentials = await toCredentials(principal, tokens, [...OAUTH_SCOPES]);
        await tokenStore.put(credentials);
        logger.info("google_oauth_connected", { principal });
        return credentials;
      } catch (error) {
        throw mapGoogleError(error, "oauth");
      }
    },

    async disconnect(principal) {
      const stored = await tokenStore.get(principal);
      if (stored?.refreshToken || stored?.accessToken) {
        try {
          const oauth2 = createClient();
          await oauth2.revokeToken(stored.refreshToken ?? stored.accessToken);
        } catch (error) {
          logger.warn("google_oauth_revoke_failed", {
            principal,
            message: error instanceof Error ? error.message : "revoke failed",
          });
        }
      }
      await tokenStore.delete(principal);
      logger.info("google_oauth_disconnected", { principal });
    },
  };

  async function refreshCredentials(stored: GoogleCredentials): Promise<GoogleCredentials> {
    try {
      const oauth2 = createClient();
      oauth2.setCredentials({ refresh_token: stored.refreshToken });
      const { credentials } = await oauth2.refreshAccessToken();
      const next = await toCredentials(
        stored.principal,
        {
          ...credentials,
          refresh_token: credentials.refresh_token ?? stored.refreshToken,
        },
        stored.scopes,
      );
      await tokenStore.put(next);
      return next;
    } catch (error) {
      if (error instanceof RefreshTokenRotationError) {
        throw new AppError("GOOGLE_TOKEN_REFRESH_FAILED", error.message, { cause: error });
      }
      throw new AppError(
        "GOOGLE_TOKEN_REFRESH_FAILED",
        "Google token refresh failed. Reconnect the Google account.",
        { cause: error },
      );
    }
  }
}

async function toCredentials(
  principal: string,
  tokens: {
    access_token?: string | null;
    refresh_token?: string | null;
    expiry_date?: number | null;
    scope?: string | null;
    token_type?: string | null;
  },
  fallbackScopes: string[],
): Promise<GoogleCredentials> {
  const accessToken = tokens.access_token ?? "";
  if (!accessToken) {
    throw new AppError("GOOGLE_AUTH_REQUIRED", "Google did not return an access token.");
  }
  const scopes =
    typeof tokens.scope === "string" ? tokens.scope.split(" ").filter(Boolean) : fallbackScopes;
  return {
    principal,
    accessToken,
    refreshToken: tokens.refresh_token ?? undefined,
    expiryDate: tokens.expiry_date ?? Date.now() + 3600_000,
    scopes,
    tokenType: tokens.token_type ?? "Bearer",
    email: await fetchEmail(accessToken),
  };
}

async function fetchEmail(accessToken: string): Promise<string | undefined> {
  try {
    const response = await fetch(GOOGLE_USERINFO_URL, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) return undefined;
    const body = (await response.json()) as { email?: string };
    return body.email;
  } catch {
    return undefined;
  }
}

function waitForLoopbackCode(options: {
  hostname: string;
  port: number;
  path: string;
  expectedState: string;
  authorizationUrl: string;
  logger: Logger;
}): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      try {
        const url = new URL(req.url ?? "/", `http://${options.hostname}:${options.port}`);
        if (url.pathname !== options.path) {
          res.writeHead(404).end("Not found");
          return;
        }
        const error = url.searchParams.get("error");
        if (error) {
          res.writeHead(400, { "Content-Type": "text/plain" }).end("Google consent was denied.");
          server.close();
          reject(new AppError("GOOGLE_AUTH_REQUIRED", "Google consent was denied."));
          return;
        }
        const state = url.searchParams.get("state");
        const code = url.searchParams.get("code");
        if (state !== options.expectedState || !code) {
          res.writeHead(400, { "Content-Type": "text/plain" }).end("Invalid OAuth callback.");
          return;
        }
        res
          .writeHead(200, { "Content-Type": "text/plain" })
          .end("Google account connected. You can close this window.");
        server.close();
        resolve(code);
      } catch (error) {
        server.close();
        reject(error);
      }
    });

    server.listen(options.port, options.hostname, () => {
      options.logger.info("google_oauth_loopback_started", {
        redirect: `http://${options.hostname}:${options.port}${options.path}`,
      });
      process.stderr.write(`Open this URL to connect Google:\n${options.authorizationUrl}\n`);
    });
    server.on("error", reject);
  });
}

function base64Url(buffer: Buffer): string {
  return buffer.toString("base64url");
}
