import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AppConfig } from "../config/env.js";
import { AppError } from "../observability/errors.js";
import type { Logger } from "../observability/logger.js";
import {
  DOCS_WRITE_SCOPE,
  EMAIL_SCOPE,
  GMAIL_DRAFT_SCOPE,
  GMAIL_SEND_SCOPE,
  type GoogleCredentialSet,
  TOOL_NAMES,
} from "../types/contracts.js";
import type { TokenStore } from "./token-store.js";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";

export interface GoogleOAuth {
  scopesForEnabledTools(): string[];
  getValidCredentials(userId: string): Promise<GoogleCredentialSet>;
  authorizationUrl(input: {
    state: string;
    codeChallenge: string;
    promptConsent: boolean;
  }): string;
  exchangeCode(input: {
    userId: string;
    code: string;
    codeVerifier: string;
  }): Promise<GoogleCredentialSet>;
  disconnect(userId: string): Promise<void>;
  runLoopbackConsent(userId: string): Promise<GoogleCredentialSet>;
}

export function createGoogleOAuth(options: {
  config: AppConfig;
  tokenStore: TokenStore;
  logger: Logger;
}): GoogleOAuth {
  const { config, tokenStore, logger } = options;

  const requireClient = () => {
    if (!config.googleOAuthClientId || !config.googleOAuthClientSecret || !config.googleOAuthRedirectUri) {
      throw new AppError(
        "AUTH_REQUIRED",
        "Google OAuth is not configured. Set GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, and GOOGLE_OAUTH_REDIRECT_URI.",
      );
    }
    return {
      clientId: config.googleOAuthClientId,
      clientSecret: config.googleOAuthClientSecret,
      redirectUri: config.googleOAuthRedirectUri,
    };
  };

  return {
    scopesForEnabledTools() {
      const scopes = new Set<string>([EMAIL_SCOPE]);
      if (config.enabledTools.includes(TOOL_NAMES.gmailCreateDraft)) {
        scopes.add(GMAIL_DRAFT_SCOPE);
      }
      if (config.enabledTools.includes(TOOL_NAMES.gmailSendEmail)) {
        scopes.add(GMAIL_SEND_SCOPE);
      }
      if (config.enabledTools.includes(TOOL_NAMES.googleDocsAppendText)) {
        scopes.add(DOCS_WRITE_SCOPE);
      }
      return [...scopes];
    },

    async getValidCredentials(userId) {
      const stored = await tokenStore.get(userId);
      if (!stored) {
        throw new AppError(
          "AUTH_REQUIRED",
          "No Google account is connected for this user. Run npm run auth:google.",
        );
      }
      if (stored.expiryDate && stored.expiryDate - 60_000 > Date.now()) {
        return stored;
      }
      if (!stored.refreshToken) {
        throw new AppError(
          "AUTH_EXPIRED",
          "Google credentials expired and no refresh token is stored. Reconnect the Google account.",
        );
      }
      return refreshCredentials(stored);
    },

    authorizationUrl({ state, codeChallenge, promptConsent }) {
      const client = requireClient();
      const params = new URLSearchParams({
        client_id: client.clientId,
        redirect_uri: client.redirectUri,
        response_type: "code",
        scope: this.scopesForEnabledTools().join(" "),
        access_type: "offline",
        include_granted_scopes: "false",
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
      });
      if (promptConsent) {
        params.set("prompt", "consent");
      }
      return `${GOOGLE_AUTH_URL}?${params.toString()}`;
    },

    async exchangeCode({ userId, code, codeVerifier }) {
      const client = requireClient();
      const body = new URLSearchParams({
        client_id: client.clientId,
        client_secret: client.clientSecret,
        code,
        code_verifier: codeVerifier,
        grant_type: "authorization_code",
        redirect_uri: client.redirectUri,
      });
      const tokens = await postForm(GOOGLE_TOKEN_URL, body);
      const credentials = await toCredentialSet(userId, tokens, this.scopesForEnabledTools());
      await tokenStore.put(credentials);
      logger.info("google_oauth_connected", { userId, emailDisclosed: Boolean(credentials.email) });
      return credentials;
    },

    async disconnect(userId) {
      const stored = await tokenStore.get(userId);
      if (stored?.refreshToken || stored?.accessToken) {
        try {
          await postForm(
            GOOGLE_REVOKE_URL,
            new URLSearchParams({ token: stored.refreshToken ?? stored.accessToken }),
          );
        } catch (error) {
          logger.warn("google_oauth_revoke_failed", { userId, error: String(error) });
        }
      }
      await tokenStore.delete(userId);
      logger.info("google_oauth_disconnected", { userId });
    },

    async runLoopbackConsent(userId) {
      const client = requireClient();
      const redirect = new URL(client.redirectUri);
      if (redirect.hostname !== "127.0.0.1" && redirect.hostname !== "localhost") {
        throw new AppError(
          "CAPABILITY_UNAVAILABLE",
          "Loopback consent requires a localhost GOOGLE_OAUTH_REDIRECT_URI.",
        );
      }

      const existing = await tokenStore.get(userId);
      const verifier = base64Url(randomBytes(32));
      const challenge = base64Url(createHash("sha256").update(verifier).digest());
      const state = base64Url(randomBytes(16));
      const url = this.authorizationUrl({
        state,
        codeChallenge: challenge,
        promptConsent: !existing?.refreshToken,
      });

      const code = await waitForLoopbackCode({
        hostname: redirect.hostname,
        port: Number(redirect.port || "80"),
        path: redirect.pathname,
        expectedState: state,
        authorizationUrl: url,
        logger,
      });

      return this.exchangeCode({ userId, code, codeVerifier: verifier });
    },
  };

  async function refreshCredentials(stored: GoogleCredentialSet): Promise<GoogleCredentialSet> {
    const client = requireClient();
    try {
      const tokens = await postForm(
        GOOGLE_TOKEN_URL,
        new URLSearchParams({
          client_id: client.clientId,
          client_secret: client.clientSecret,
          refresh_token: stored.refreshToken!,
          grant_type: "refresh_token",
        }),
      );
      const next = await toCredentialSet(stored.userId, {
        ...tokens,
        refresh_token: tokens.refresh_token ?? stored.refreshToken,
      }, stored.scopes);
      await tokenStore.put(next);
      return next;
    } catch (error) {
      throw new AppError(
        "AUTH_EXPIRED",
        "Google credentials expired or were revoked. Reconnect the Google account.",
        { cause: error },
      );
    }
  }
}

async function toCredentialSet(
  userId: string,
  tokens: Record<string, unknown>,
  fallbackScopes: string[],
): Promise<GoogleCredentialSet> {
  const accessToken = String(tokens.access_token ?? "");
  if (!accessToken) {
    throw new AppError("AUTH_EXPIRED", "Google did not return an access token.");
  }
  const expiresIn = Number(tokens.expires_in ?? 3600);
  const scopes =
    typeof tokens.scope === "string" ? tokens.scope.split(" ").filter(Boolean) : fallbackScopes;
  const email = await fetchEmail(accessToken);
  return {
    userId,
    accessToken,
    refreshToken: typeof tokens.refresh_token === "string" ? tokens.refresh_token : undefined,
    expiryDate: Date.now() + expiresIn * 1000,
    scopes,
    tokenType: typeof tokens.token_type === "string" ? tokens.token_type : "Bearer",
    email,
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

async function postForm(url: string, body: URLSearchParams): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const json = (await response.json()) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(`OAuth request failed with HTTP ${response.status}`);
  }
  return json;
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
          reject(new AppError("AUTH_REQUIRED", "Google consent was denied."));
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
      process.stderr.write(
        `Open this URL to connect Google:\n${options.authorizationUrl}\n`,
      );
    });
    server.on("error", reject);
  });
}

function base64Url(buffer: Buffer): string {
  return buffer.toString("base64url");
}

export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}
