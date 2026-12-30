import { AppError, isAppError } from "./appError.js";
import type { ErrorCode } from "../types.js";

export type GoogleOperation = "gmail_draft" | "gmail_send" | "docs_append" | "oauth";

export function mapGoogleError(error: unknown, operation: GoogleOperation): AppError {
  if (isAppError(error)) {
    return error;
  }

  const status = readStatus(error);
  const text = stringifyUnknown(error);

  if (status === 401 || /invalid.?grant|invalid.?token|UNAUTHENTICATED/i.test(text)) {
    return new AppError(
      operation === "oauth" ? "GOOGLE_TOKEN_REFRESH_FAILED" : "GOOGLE_AUTH_REQUIRED",
      operation === "oauth"
        ? "Google token refresh failed. Reconnect the Google account."
        : "Google authorization is required before this action can be completed.",
      { cause: error },
    );
  }

  if (
    /insufficient.?scope|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(text) ||
    ((operation === "gmail_draft" || operation === "gmail_send") &&
      (status === 403 || /PERMISSION_DENIED|forbidden/i.test(text)))
  ) {
    return new AppError(
      "INSUFFICIENT_SCOPE",
      "The connected Google account has not granted the required permission.",
      { cause: error },
    );
  }

  if (status === 429 || /rate.?limit|RESOURCE_EXHAUSTED/i.test(text)) {
    return new AppError(
      "GOOGLE_RATE_LIMITED",
      "Google imposed a rate limit. Retry later only if the previous write is known not to have completed.",
      { retryable: true, cause: error },
    );
  }

  if (operation === "docs_append" && (status === 404 || /not found|NOT_FOUND/i.test(text))) {
    return new AppError("DOC_NOT_FOUND", "The requested Google Doc was not found.", { cause: error });
  }

  if (
    operation === "docs_append" &&
    (status === 403 || /PERMISSION_DENIED|forbidden/i.test(text))
  ) {
    return new AppError(
      "DOC_PERMISSION_DENIED",
      "The authenticated Google account cannot edit this document.",
      { cause: error },
    );
  }

  if (status === 403 || /PERMISSION_DENIED|forbidden/i.test(text)) {
    return new AppError(
      "INSUFFICIENT_SCOPE",
      "The authenticated Google account is not allowed to perform this action.",
      { cause: error },
    );
  }

  if (isAmbiguousNetworkFailure(error, text)) {
    return ambiguousWriteError(operation, error);
  }

  if (status !== undefined && status >= 500) {
    return new AppError("GOOGLE_API_UNAVAILABLE", "The Google API is unavailable.", {
      retryable: true,
      cause: error,
    });
  }

  if (/timeout|ETIMEDOUT|ECONNRESET|ENOTFOUND|EAI_AGAIN|socket hang up/i.test(text)) {
    return new AppError("GOOGLE_API_UNAVAILABLE", "The Google API could not be reached.", {
      retryable: true,
      cause: error,
    });
  }

  return fallbackError(operation, error);
}

export function ambiguousWriteError(operation: GoogleOperation, cause?: unknown): AppError {
  const code = fallbackCode(operation);
  return new AppError(
    code,
    "The Google API request may have completed, but the result is unknown. Do not retry automatically because that can duplicate the write.",
    { retryable: false, cause },
  );
}

function fallbackError(operation: GoogleOperation, cause: unknown): AppError {
  return new AppError(fallbackCode(operation), fallbackMessage(operation), { cause });
}

function fallbackCode(operation: GoogleOperation): ErrorCode {
  switch (operation) {
    case "gmail_draft":
      return "GMAIL_DRAFT_CREATE_FAILED";
    case "gmail_send":
      return "GMAIL_SEND_FAILED";
    case "docs_append":
      return "DOC_APPEND_FAILED";
    case "oauth":
      return "GOOGLE_TOKEN_REFRESH_FAILED";
  }
}

function fallbackMessage(operation: GoogleOperation): string {
  switch (operation) {
    case "gmail_draft":
      return "Gmail could not create the draft.";
    case "gmail_send":
      return "Gmail could not send the email.";
    case "docs_append":
      return "Google Docs could not append the content.";
    case "oauth":
      return "Google token refresh failed. Reconnect the Google account.";
  }
}

function isAmbiguousNetworkFailure(error: unknown, text: string): boolean {
  const code = readCode(error);
  return (
    code === "ETIMEDOUT" ||
    code === "ECONNRESET" ||
    code === "UND_ERR_HEADERS_TIMEOUT" ||
    code === "UND_ERR_BODY_TIMEOUT" ||
    /timeout|ETIMEDOUT|ECONNRESET|socket hang up/i.test(text)
  );
}

function readStatus(error: unknown): number | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const record = error as { status?: unknown; code?: unknown; response?: { status?: unknown } };
  if (typeof record.status === "number") return record.status;
  if (typeof record.response?.status === "number") return record.response.status;
  if (typeof record.code === "number") return record.code;
  return undefined;
}

function readCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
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
