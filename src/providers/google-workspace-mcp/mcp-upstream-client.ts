import { AppError, mapProviderError } from "../../observability/errors.js";
import type { Logger } from "../../observability/logger.js";
import { SERVER_NAME, SERVER_VERSION } from "../../types/contracts.js";
import type { ProviderOutcome, UpstreamInputRequired } from "../gmail-provider.js";

export interface UpstreamToolCall {
  url: string;
  accessToken: string;
  name: string;
  arguments: Record<string, unknown>;
  timeoutMs: number;
  requestState?: string;
  inputResponses?: Record<string, unknown>;
}

export interface UpstreamClient {
  listTools(input: {
    url: string;
    accessToken: string;
    timeoutMs: number;
  }): Promise<Array<{ name: string; inputSchema?: unknown }>>;
  callTool(input: UpstreamToolCall): Promise<ProviderOutcome<unknown>>;
}

export function createUpstreamMcpClient(logger: Logger): UpstreamClient {
  return {
    async listTools(input) {
      const result = await rpc(logger, {
        url: input.url,
        accessToken: input.accessToken,
        timeoutMs: input.timeoutMs,
        method: "tools/list",
        params: {},
      });
      const tools = Array.isArray((result as { tools?: unknown }).tools)
        ? ((result as { tools: Array<{ name: string; inputSchema?: unknown }> }).tools)
        : [];
      return tools;
    },

    async callTool(input) {
      const params: Record<string, unknown> = {
        name: input.name,
        arguments: input.arguments,
      };
      if (input.requestState) {
        params.requestState = input.requestState;
      }
      if (input.inputResponses) {
        params.inputResponses = input.inputResponses;
      }
      const result = await rpc(logger, {
        url: input.url,
        accessToken: input.accessToken,
        timeoutMs: input.timeoutMs,
        method: "tools/call",
        params,
      });
      const inputRequired = asInputRequired(result);
      if (inputRequired) {
        return inputRequired;
      }
      return { kind: "complete", value: unwrapToolResult(result) };
    },
  };
}

async function rpc(
  logger: Logger,
  input: {
    url: string;
    accessToken: string;
    timeoutMs: number;
    method: string;
    params: Record<string, unknown>;
  },
): Promise<unknown> {
  const id = crypto.randomUUID();
  const body = {
    jsonrpc: "2.0",
    id,
    method: input.method,
    params: {
      ...input.params,
      _meta: {
        "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientInfo": {
          name: SERVER_NAME,
          version: SERVER_VERSION,
        },
        "io.modelcontextprotocol/clientCapabilities": {
          elicitation: { form: {} },
        },
      },
    },
  };

  logger.debug("upstream_mcp_request", {
    url: input.url,
    method: input.method,
    tool: input.params.name,
  });

  const headers: Record<string, string> = {
    Authorization: `Bearer ${input.accessToken}`,
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "MCP-Protocol-Version": "2026-07-28",
    "Mcp-Method": input.method,
  };
  if (typeof input.params.name === "string" && input.params.name.length > 0) {
    headers["Mcp-Name"] = input.params.name;
  }

  let response: Response;
  try {
    response = await fetch(input.url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(input.timeoutMs),
    });
  } catch (error) {
    throw mapProviderError(error);
  }

  if (response.status === 401) {
    throw new AppError("AUTH_EXPIRED", "Google credentials expired or were revoked.");
  }
  if (response.status === 429) {
    throw new AppError("RATE_LIMITED", "Google imposed a rate limit.");
  }
  if (response.status >= 500) {
    throw new AppError("PROVIDER_UNAVAILABLE", "The upstream Workspace MCP service is unavailable.");
  }

  const payload = await readJsonOrSse(response);
  if (!response.ok && !payload) {
    if (response.status === 403) {
      throw new AppError("PERMISSION_DENIED", "Google denied this Workspace MCP request.");
    }
    throw new AppError(
      "PROVIDER_UNAVAILABLE",
      `Upstream MCP request failed with HTTP ${response.status}.`,
    );
  }

  const message = payload as {
    error?: { code?: number; message?: string; data?: unknown };
    result?: unknown;
  };
  if (message?.error) {
    throw mapProviderError(message.error);
  }
  if (response.status === 403 && message?.result === undefined) {
    throw new AppError("PERMISSION_DENIED", "Google denied this Workspace MCP request.");
  }
  return message?.result ?? payload;
}

async function readJsonOrSse(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") ?? "";
  const text = await response.text();
  if (contentType.includes("text/event-stream")) {
    const dataLines = text
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .filter(Boolean);
    const last = dataLines.at(-1);
    return last ? JSON.parse(last) : undefined;
  }
  if (!text) return undefined;
  return JSON.parse(text);
}

function asInputRequired(result: unknown): UpstreamInputRequired | undefined {
  if (!result || typeof result !== "object") return undefined;
  const value = result as Record<string, unknown>;
  if (value.resultType !== "input_required" || typeof value.requestState !== "string") {
    return undefined;
  }
  return {
    kind: "input_required",
    requestState: value.requestState,
    inputRequests:
      value.inputRequests && typeof value.inputRequests === "object"
        ? (value.inputRequests as Record<string, unknown>)
        : {},
  };
}

function unwrapToolResult(result: unknown): unknown {
  if (!result || typeof result !== "object") {
    return result;
  }
  const value = result as {
    isError?: boolean;
    structuredContent?: unknown;
    content?: Array<{ type?: string; text?: string }>;
    resultType?: string;
  };
  if (value.isError) {
    const text = value.content?.map((item) => item.text).filter(Boolean).join("\n") ?? "Tool error";
    throw mapProviderError(text);
  }
  if (value.structuredContent !== undefined) {
    return value.structuredContent;
  }
  const text = value.content?.find((item) => item.type === "text")?.text;
  if (text) {
    try {
      return JSON.parse(text);
    } catch {
      return { text };
    }
  }
  return result;
}

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

export function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}
