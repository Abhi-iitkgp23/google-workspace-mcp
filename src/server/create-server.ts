import {
  createRequestStateCodec,
  McpServer,
  type RequestStateCodec,
} from "@modelcontextprotocol/server";
import { SERVER_VERSION } from "../types/contracts.js";
import type { WriteFlowState } from "../tools/write-flow.js";
import type { ServerDeps } from "./deps.js";
import { registerTools } from "./register-tools.js";

export function createRequestStateCodecForConfig(key: string): RequestStateCodec<WriteFlowState> {
  return createRequestStateCodec<WriteFlowState>({
    key,
    ttlSeconds: 600,
  });
}

export function createServer(
  deps: ServerDeps,
  codec: RequestStateCodec<WriteFlowState> = createRequestStateCodecForConfig(
    deps.config.requestStateKey,
  ),
): McpServer {
  const server = new McpServer(
    {
      name: deps.config.serverName,
      version: SERVER_VERSION,
    },
    {
      capabilities: { tools: {} },
      requestState: { verify: codec.verify },
    },
  );
  registerTools(server, deps, codec);
  return server;
}
