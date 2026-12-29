import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import {
  OAuthError,
  OAuthErrorCode,
  type AuthInfo,
} from "@modelcontextprotocol/server";
import type { AppConfig } from "../config/env.js";
import type { Principal } from "../types/contracts.js";

export function createHostTokenVerifier(config: AppConfig) {
  if (!config.hostAuthJwksUrl || !config.hostAuthIssuer || !config.hostAuthAudience) {
    throw new Error("Host authentication is not configured.");
  }
  const jwks = createRemoteJWKSet(new URL(config.hostAuthJwksUrl));
  const audience = config.hostAuthAudience;
  const issuer = config.hostAuthIssuer;
  const resource = new URL(audience.startsWith("http") ? audience : `${config.publicBaseUrl}/mcp`);

  return {
    async verifyAccessToken(token: string): Promise<AuthInfo> {
      if (looksLikeGoogleAccessToken(token)) {
        throw new OAuthError(
          OAuthErrorCode.InvalidToken,
          "Google access tokens are not valid credentials for this MCP server.",
        );
      }
      try {
        const { payload } = await jwtVerify(token, jwks, { issuer, audience });
        return authInfoFromPayload(token, payload, resource);
      } catch (error) {
        throw new OAuthError(
          OAuthErrorCode.InvalidToken,
          error instanceof Error ? error.message : "Invalid host access token.",
        );
      }
    },
  };
}

export function principalFromAuthInfo(
  authInfo: AuthInfo | undefined,
  fallback: Principal,
): Principal {
  if (!authInfo) {
    return fallback;
  }
  const extra = authInfo as AuthInfo & { extra?: { sub?: string } };
  const userId = extra.extra?.sub || authInfo.clientId;
  return {
    userId,
    discloseEmail: fallback.discloseEmail,
  };
}

export function looksLikeGoogleAccessToken(token: string): boolean {
  return token.startsWith("ya29.") || token.startsWith("ya29");
}

function authInfoFromPayload(token: string, payload: JWTPayload, resource: URL): AuthInfo {
  const scopes = parseScopes(payload);
  const sub = typeof payload.sub === "string" ? payload.sub : "unknown";
  return {
    token,
    clientId: sub,
    scopes,
    expiresAt: payload.exp,
    resource,
    extra: { sub },
  };
}

function parseScopes(payload: JWTPayload): string[] {
  if (typeof payload.scope === "string") {
    return payload.scope.split(" ").filter(Boolean);
  }
  if (Array.isArray(payload.scp)) {
    return payload.scp.filter((item): item is string => typeof item === "string");
  }
  return [];
}
