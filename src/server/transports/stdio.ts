#!/usr/bin/env node
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { ConfigError, loadConfig, loadLocalEnv } from "../../config/env.js";
import { createLogger } from "../../observability/logger.js";
import { createRuntime } from "../../runtime.js";
import { createRequestStateCodecForConfig, createServer } from "../create-server.js";

export function startStdio(): void {
  try {
    loadLocalEnv();
    const config = loadConfig({ ...process.env, MCP_TRANSPORT: process.env.MCP_TRANSPORT ?? "stdio" });
    if (config.transport !== "stdio") {
      throw new ConfigError("start:stdio requires MCP_TRANSPORT=stdio.");
    }
    const runtime = createRuntime(config);
    const codec = createRequestStateCodecForConfig(config.requestStateKey);
    serveStdio(() =>
      createServer(
        {
          ...runtime,
          principal: {
            userId: config.localUserId,
            discloseEmail: config.discloseAccountEmail,
          },
        },
        codec,
      ),
    );
    runtime.logger.info("stdio_server_started", { server: config.serverName });
  } catch (error) {
    const logger = createLogger({ level: "error", stream: "stderr" });
    const message = error instanceof Error ? error.message : String(error);
    logger.error("startup_failed", { message });
    process.stderr.write(`${message}\n`);
    process.exit(1);
  }
}

const entry = process.argv[1] ?? "";
if (entry.endsWith("stdio.ts") || entry.endsWith("stdio.js")) {
  startStdio();
}
