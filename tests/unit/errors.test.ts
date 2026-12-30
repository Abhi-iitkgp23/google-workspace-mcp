import { describe, expect, it } from "vitest";
import { errorEnvelope } from "../../src/errors/appError.js";
import { mapGoogleError } from "../../src/errors/googleErrorMapper.js";

describe("error mapping", () => {
  it("maps missing auth, rate limits, and missing docs", () => {
    expect(mapGoogleError({ status: 401, message: "invalid_token" }, "gmail_send").code).toBe(
      "GOOGLE_AUTH_REQUIRED",
    );
    expect(mapGoogleError({ status: 429, message: "rateLimitExceeded" }, "gmail_send").code).toBe(
      "GOOGLE_RATE_LIMITED",
    );
    expect(mapGoogleError({ status: 404, message: "Not Found" }, "docs_append").code).toBe(
      "DOC_NOT_FOUND",
    );
    expect(mapGoogleError({ status: 403, message: "PERMISSION_DENIED" }, "docs_append").code).toBe(
      "DOC_PERMISSION_DENIED",
    );
    expect(mapGoogleError({ status: 403, message: "PERMISSION_DENIED" }, "gmail_send").code).toBe(
      "INSUFFICIENT_SCOPE",
    );
  });

  it("does not mark ambiguous send timeouts as retryable", () => {
    const mapped = mapGoogleError({ code: "ETIMEDOUT", message: "timeout" }, "gmail_send");
    expect(mapped.code).toBe("GMAIL_SEND_FAILED");
    expect(mapped.retryable).toBe(false);
    expect(mapped.message).toMatch(/Do not retry automatically/);
  });

  it("returns the public error envelope", () => {
    const envelope = errorEnvelope(
      "gmail_send_email",
      mapGoogleError({ status: 401 }, "gmail_send"),
    );
    expect(envelope).toMatchObject({
      ok: false,
      action: "gmail_send_email",
      error: { code: "GOOGLE_AUTH_REQUIRED", retryable: false },
    });
  });
});
