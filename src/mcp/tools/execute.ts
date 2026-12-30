import { createRequestId, errorEnvelope, successEnvelope, toToolResult } from "../../errors/appError.js";
import type { ServerDeps } from "../deps.js";
import type { ToolName } from "../../types.js";

export async function executeTool(
  action: ToolName,
  deps: ServerDeps,
  run: (requestId: string) => Promise<Record<string, unknown>>,
  googleApi?: string,
) {
  const requestId = createRequestId();
  const started = Date.now();
  try {
    const fields = await run(requestId);
    const envelope = successEnvelope(action, fields);
    deps.logger.info("tool_completed", {
      requestId,
      toolName: action,
      principal: deps.principal,
      durationMs: Date.now() - started,
      resultStatus: "success",
      ...(googleApi ? { googleApi } : {}),
    });
    return toToolResult(envelope);
  } catch (error) {
    const envelope = errorEnvelope(action, error);
    deps.logger.error("tool_failed", {
      requestId,
      toolName: action,
      principal: deps.principal,
      durationMs: Date.now() - started,
      resultStatus: "error",
      errorCode: envelope.ok ? undefined : envelope.error.code,
      ...(googleApi ? { googleApi } : {}),
    });
    return toToolResult(envelope);
  }
}
