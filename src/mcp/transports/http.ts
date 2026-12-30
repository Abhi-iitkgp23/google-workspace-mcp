#!/usr/bin/env node
import { createServer as createHttpServer } from "node:http";
import { createMcpHandler } from "@modelcontextprotocol/server";
import {
  localhostHostValidation,
  localhostOriginValidation,
  toNodeHandler,
} from "@modelcontextprotocol/node";
import { ConfigError, isLoopbackHost, loadConfig, loadLocalEnv } from "../../config/env.js";
import { createLogger } from "../../logging/logger.js";
import { createRuntime } from "../../runtime.js";
import { createServer } from "../server.js";
import { authorizeMcpRequest } from "./httpAuth.js";

export async function startHttp(): Promise<void> {
  loadLocalEnv();
  const config = loadConfig({ ...process.env, MCP_TRANSPORT: "http" });
  const runtime = createRuntime(config);
  const handler = createMcpHandler(() =>
    createServer({
      ...runtime,
      principal: config.localUserId,
    }),
  );
  const nodeHandler = toNodeHandler(handler);
  const isLoopback = isLoopbackHost(config.httpHost);
  const validateHost = isLoopback ? localhostHostValidation() : undefined;
  const validateOrigin = isLoopback ? localhostOriginValidation() : undefined;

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

      if (url.pathname !== "/mcp") {
        res.writeHead(404).end("Not found");
        return;
      }

      if (!authorizeMcpRequest(req, res, config.mcpAuthToken)) {
        return;
      }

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

const entry = process.argv[1] ?? "";
if (entry.endsWith("http.ts") || entry.endsWith("http.js")) {
  startHttp().catch((error: unknown) => {
    const logger = createLogger({ level: "error", stream: "stderr" });
    const message = error instanceof Error ? error.message : String(error);
    logger.error("startup_failed", { message });
    process.stderr.write(`${message}\n`);
    process.exit(error instanceof ConfigError ? 1 : 1);
  });
}
