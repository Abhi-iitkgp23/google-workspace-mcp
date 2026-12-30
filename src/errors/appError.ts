import type { ErrorCode, ErrorEnvelope, ToolEnvelope, ToolName } from "../types.js";

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly retryable: boolean;

  constructor(code: ErrorCode, message: string, options?: { retryable?: boolean; cause?: unknown }) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "AppError";
    this.code = code;
    this.retryable = options?.retryable ?? defaultRetryable(code);
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

export function createRequestId(): string {
  return `req_${crypto.randomUUID().replaceAll("-", "")}`;
}

export function successEnvelope(
  action: ToolName,
  fields: Record<string, unknown>,
): ToolEnvelope {
  return {
    ok: true,
    action,
    ...fields,
  };
}

export function errorEnvelope(action: ToolName, error: unknown): ErrorEnvelope {
  const mapped = isAppError(error)
    ? error
    : new AppError("INTERNAL_ERROR", "The operation failed because of an unexpected server error.");
  return {
    ok: false,
    action,
    error: {
      code: mapped.code,
      message: mapped.message,
      retryable: mapped.retryable,
    },
  };
}

export function toToolResult(envelope: ToolEnvelope): {
  content: Array<{ type: "text"; text: string }>;
  structuredContent: ToolEnvelope;
  isError?: boolean;
} {
  return {
    content: [{ type: "text", text: JSON.stringify(envelope) }],
    structuredContent: envelope,
    ...(envelope.ok ? {} : { isError: true }),
  };
}

function defaultRetryable(code: ErrorCode): boolean {
  return code === "GOOGLE_RATE_LIMITED" || code === "GOOGLE_API_UNAVAILABLE";
}
