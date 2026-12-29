#!/usr/bin/env node
import { createServer as createHttpServer } from "node:http";
import {
  createMcpHandler,
  getOAuthProtectedResourceMetadataUrl,
  oauthMetadataResponse,
  requireBearerAuth,
} from "@modelcontextprotocol/server";
import {
  localhostHostValidation,
  localhostOriginValidation,
  toNodeHandler,
} from "@modelcontextprotocol/node";
import { createHostTokenVerifier, principalFromAuthInfo } from "../../auth/host-auth.js";
import { ConfigError, loadConfig, loadLocalEnv } from "../../config/env.js";
import { createLogger } from "../../observability/logger.js";
import { createRuntime } from "../../runtime.js";
import { createRequestStateCodecForConfig, createServer } from "../create-server.js";

export async function startHttp(): Promise<void> {
  loadLocalEnv();
  const config = loadConfig({ ...process.env, MCP_TRANSPORT: "http" });
  if (!config.publicBaseUrl) {
    throw new ConfigError("MCP_PUBLIC_BASE_URL is required for HTTP mode.");
  }

  const runtime = createRuntime(config);
  const codec = createRequestStateCodecForConfig(config.requestStateKey);
  const mcpUrl = new URL("/mcp", config.publicBaseUrl);
  const verifier = createHostTokenVerifier(config);
  const gate = requireBearerAuth({
    verifier,
    requiredScopes: config.hostAuthRequiredScopes,
    resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(mcpUrl),
    expectedResource: mcpUrl,
  });

  const handler = createMcpHandler(({ authInfo }) =>
    createServer(
      {
        ...runtime,
        principal: principalFromAuthInfo(authInfo, {
          userId: config.localUserId,
          discloseEmail: config.discloseAccountEmail,
        }),
      },
      codec,
    ),
  );

  const nodeHandler = toNodeHandler(handler, {
    maxRequestBodySize: config.maxRequestBytes,
  } as never);
  const isLoopback = config.httpHost === "127.0.0.1" || config.httpHost === "localhost";
  const validateHost = isLoopback ? localhostHostValidation() : undefined;
  const validateOrigin = isLoopback ? localhostOriginValidation() : undefined;

  const oauthMetadata = {
    issuer: config.hostAuthIssuer!,
    authorization_endpoint: `${config.hostAuthIssuer!.replace(/\/$/, "")}/authorize`,
    token_endpoint: `${config.hostAuthIssuer!.replace(/\/$/, "")}/token`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
  };

  const httpServer = createHttpServer((req, res) => {
    void (async () => {
      if (validateHost && !validateHost(req, res)) return;
      if (validateOrigin && !validateOrigin(req, res)) return;

      const host = req.headers.host ?? `${config.httpHost}:${config.httpPort}`;
      const url = new URL(req.url ?? "/", `http://${host}`);

      if (url.pathname === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "ok" }));
        return;
      }

      const metadata = oauthMetadataResponse(
        new Request(url, { method: req.method ?? "GET", headers: toHeaders(req.headers) }),
        {
          oauthMetadata,
          resourceServerUrl: mcpUrl,
          scopesSupported: config.hostAuthRequiredScopes,
          resourceName: config.serverName,
          dangerouslyAllowInsecureIssuerUrl: !config.httpRequireHttps,
        },
      );
      if (metadata) {
        res.writeHead(metadata.status, Object.fromEntries(metadata.headers.entries()));
        res.end(Buffer.from(await metadata.arrayBuffer()));
        return;
      }

      if (url.pathname !== "/mcp") {
        res.writeHead(404).end("Not found");
        return;
      }

      const auth = await gate(
        new Request(url, {
          method: req.method ?? "GET",
          headers: toHeaders(req.headers),
        }),
      );
      if (auth instanceof Response) {
        res.writeHead(auth.status, Object.fromEntries(auth.headers.entries()));
        res.end(Buffer.from(await auth.arrayBuffer()));
        return;
      }

      (req as typeof req & { auth?: typeof auth }).auth = auth;
      await nodeHandler(req, res);
    })().catch((error: unknown) => {
      runtime.logger.error("http_request_failed", {
        message: error instanceof Error ? error.message : String(error),
      });
      if (!res.headersSent) {
        res.writeHead(500).end("Internal server error");
      }
    });
  });

  httpServer.requestTimeout = config.requestTimeoutMs;
  await new Promise<void>((resolve) => {
    httpServer.listen(config.httpPort, config.httpHost, () => resolve());
  });
  runtime.logger.info("http_server_started", {
    host: config.httpHost,
    port: config.httpPort,
    endpoint: "/mcp",
  });
}

function toHeaders(headers: NodeJS.Dict<string | string[]>): Headers {
  const result = new Headers();
  for (const [key, value] of Object.entries(headers)) {
    if (typeof value === "string") {
      result.set(key, value);
    } else if (Array.isArray(value)) {
      result.set(key, value.join(", "));
    }
  }
  return result;
}

const entry = process.argv[1] ?? "";
if (entry.endsWith("streamable-http.ts") || entry.endsWith("streamable-http.js")) {
  startHttp().catch((error: unknown) => {
    const logger = createLogger({ level: "error", stream: "stderr" });
    const message = error instanceof Error ? error.message : String(error);
    logger.error("startup_failed", { message });
    process.stderr.write(`${message}\n`);
    process.exit(1);
  });
}
