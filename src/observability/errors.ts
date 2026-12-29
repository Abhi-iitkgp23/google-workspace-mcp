import type { ErrorCode, FailureEnvelope, ResultEnvelope, SuccessEnvelope } from "../types/contracts.js";

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly retryable: boolean;

  constructor(code: ErrorCode, message: string, options?: { retryable?: boolean; cause?: unknown }) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "AppError";
    this.code = code;
    this.retryable = options?.retryable ?? false;
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

export function createOperationId(): string {
  return `op_${crypto.randomUUID().replaceAll("-", "")}`;
}

export function successEnvelope<T>(
  operationId: string,
  status: SuccessEnvelope<T>["status"],
  message: string,
  data: T,
): SuccessEnvelope<T> {
  return {
    success: true,
    operation_id: operationId,
    status,
    message,
    data,
  };
}

export function failureEnvelope(
  operationId: string,
  code: ErrorCode,
  message: string,
  status: FailureEnvelope["status"] = "FAILED",
): FailureEnvelope {
  return {
    success: false,
    operation_id: operationId,
    status,
    error: { code, message },
  };
}

export function envelopeFromError(operationId: string, error: unknown): FailureEnvelope {
  if (isAppError(error)) {
    const status = error.code === "UNKNOWN_OUTCOME" ? "UNKNOWN" : "FAILED";
    return failureEnvelope(operationId, error.code, error.message, status);
  }
  return failureEnvelope(
    operationId,
    "PROVIDER_UNAVAILABLE",
    "The operation failed because an unexpected provider error occurred.",
  );
}

export function toToolResult(envelope: ResultEnvelope): {
  content: Array<{ type: "text"; text: string }>;
  structuredContent: ResultEnvelope;
  isError?: boolean;
} {
  return {
    content: [{ type: "text", text: JSON.stringify(envelope) }],
    structuredContent: envelope,
    ...(envelope.success ? {} : { isError: true }),
  };
}

const GOOGLE_ERROR_HINTS: Array<{ pattern: RegExp; code: ErrorCode; message: string }> = [
  {
    pattern: /UserDeniedAction/i,
    code: "PERMISSION_DENIED",
    message: "The user denied this Google Workspace action. Stop and do not retry with another write tool.",
  },
  {
    pattern: /AdminPolicyBlock/i,
    code: "PERMISSION_DENIED",
    message: "A Google Workspace administrator policy blocked this action.",
  },
  {
    pattern: /MissingRequiredClientCapability/i,
    code: "CAPABILITY_UNAVAILABLE",
    message: "The current host or provider combination cannot complete the required approval flow.",
  },
  {
    pattern: /insufficient.?scope|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i,
    code: "INSUFFICIENT_SCOPE",
    message: "The connected Google account has not granted the required permission.",
  },
  {
    pattern: /has not been used in project|it is disabled|gmailmcp\.googleapis\.com\/overview/i,
    code: "CAPABILITY_UNAVAILABLE",
    message: "The Gmail MCP API is disabled for the Google Cloud project that owns this OAuth client.",
  },
  {
    pattern: /invalid.?grant|invalid.?token|UNAUTHENTICATED|401/i,
    code: "AUTH_EXPIRED",
    message: "Google credentials expired or were revoked. Reconnect the Google account.",
  },
  {
    pattern: /rate.?limit|429|RESOURCE_EXHAUSTED/i,
    code: "RATE_LIMITED",
    message: "Google or the Workspace MCP provider imposed a rate limit. Retry later.",
  },
  {
    pattern: /PERMISSION_DENIED|403|forbidden/i,
    code: "PERMISSION_DENIED",
    message: "The authenticated Google user cannot perform this action or access the target document.",
  },
  {
    pattern: /revision/i,
    code: "REVISION_CONFLICT",
    message: "The document changed during the append workflow.",
  },
];

export function mapProviderError(error: unknown): AppError {
  if (isAppError(error)) {
    return error;
  }

  const text = stringifyUnknown(error);
  for (const hint of GOOGLE_ERROR_HINTS) {
    if (hint.pattern.test(text)) {
      return new AppError(hint.code, hint.message, { cause: error });
    }
  }

  if (/timeout|ECONNRESET|ENOTFOUND|503|502|504|unavailable/i.test(text)) {
    return new AppError(
      "PROVIDER_UNAVAILABLE",
      "The upstream Google Workspace MCP service is unavailable.",
      { cause: error },
    );
  }

  return new AppError(
    "PROVIDER_UNAVAILABLE",
    "The upstream Google Workspace MCP service returned an unexpected error.",
    { cause: error },
  );
}

function stringifyUnknown(error: unknown): string {
  if (error instanceof Error) {
    return `${error.name} ${error.message}`;
  }
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}
