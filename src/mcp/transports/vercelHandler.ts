import { createMcpHandler } from "mcp-handler";
import { loadConfig, type AppConfig } from "../../config/env.js";
import { createLogger } from "../../logging/logger.js";
import { createRuntime } from "../../runtime.js";
import { SERVER_VERSION } from "../../types.js";
import type { RuntimeDeps } from "../deps.js";
import { registerTools } from "../server.js";
import { isAuthorizedBearer, unauthorizedMcpResponse } from "./httpAuth.js";

let cachedRuntime: RuntimeDeps | undefined;

export function handleHealthRequest(request: Request): Response {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405 });
  }
  return Response.json({ status: "ok" });
}

export async function handleVercelMcpRequest(request: Request): Promise<Response> {
  let logger = createLogger({
    level: "error",
    stream: "stderr",
  });

  let config: AppConfig;
  try {
    config = loadConfig({
      ...process.env,
      MCP_TRANSPORT: "http",
      VERCEL: process.env.VERCEL ?? "1",
    });
    logger = createLogger({
      level: config.logLevel,
      stream: "stderr",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid configuration.";
    logger.error("vercel_mcp_config_failed", { message });
    return misconfiguredResponse();
  }

  if (!config.mcpAuthToken || !config.googleRefreshToken) {
    logger.error("vercel_mcp_config_failed", {
      message: "MCP_AUTH_TOKEN and GOOGLE_REFRESH_TOKEN are required.",
    });
    return misconfiguredResponse();
  }

  if (!isAuthorizedBearer(request.headers.get("authorization") ?? undefined, config.mcpAuthToken)) {
    return unauthorizedMcpResponse();
  }

  try {
    const runtime = getRuntime(config);
    const handler = createMcpHandler(
      (server) => {
        registerTools(server, {
          ...runtime,
          principal: config.localUserId,
        });
      },
      {
        serverInfo: {
          name: config.serverName,
          version: SERVER_VERSION,
        },
        capabilities: { tools: {} },
        telemetry: false,
      },
    );
    return await handler(request);
  } catch (error) {
    logger.error("vercel_mcp_request_failed", {
      message: error instanceof Error ? error.message : String(error),
    });
    return new Response("Internal server error", { status: 500 });
  }
}

function getRuntime(config: AppConfig): RuntimeDeps {
  cachedRuntime ??= createRuntime(config);
  return cachedRuntime;
}

function misconfiguredResponse(): Response {
  return Response.json({ error: "server_misconfigured" }, { status: 500 });
}

export function resetVercelRuntimeCache(): void {
  cachedRuntime = undefined;
}
