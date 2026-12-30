import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

const UNAUTHORIZED_HEADERS = {
  "Content-Type": "application/json",
  "WWW-Authenticate": 'Bearer realm="google-workspace-mcp"',
} as const;

export function authorizeMcpRequest(
  req: IncomingMessage,
  res: ServerResponse,
  expectedToken: string | undefined,
): boolean {
  if (!expectedToken) {
    return true;
  }

  if (!isAuthorizedBearer(req.headers.authorization, expectedToken)) {
    res.writeHead(401, UNAUTHORIZED_HEADERS);
    res.end(JSON.stringify({ error: "unauthorized" }));
    return false;
  }

  return true;
}

export function isAuthorizedBearer(
  authorizationHeader: string | undefined,
  expectedToken: string | undefined,
): boolean {
  if (!expectedToken) {
    return false;
  }
  const provided = readBearerToken(authorizationHeader);
  return Boolean(provided && safeEqual(provided, expectedToken));
}

export function unauthorizedMcpResponse(): Response {
  return new Response(JSON.stringify({ error: "unauthorized" }), {
    status: 401,
    headers: UNAUTHORIZED_HEADERS,
  });
}

function readBearerToken(header: string | undefined): string | undefined {
  if (!header) return undefined;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || undefined;
}

function safeEqual(left: string, right: string): boolean {
  const leftHash = createHash("sha256").update(left).digest();
  const rightHash = createHash("sha256").update(right).digest();
  return timingSafeEqual(leftHash, rightHash);
}
