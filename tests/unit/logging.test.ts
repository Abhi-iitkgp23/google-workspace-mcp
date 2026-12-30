import { describe, expect, it } from "vitest";
import { createLogger, maskEmail, redact } from "../../src/logging/logger.js";

describe("log redaction", () => {
  it("redacts tokens, bodies, content, and bcc", () => {
    expect(
      redact({
        accessToken: "ya29.secret",
        refreshToken: "refresh",
        body: "full email body",
        content: "doc text",
        bcc: ["hidden@example.com"],
        recipientCount: 2,
      }),
    ).toEqual({
      accessToken: "[REDACTED]",
      refreshToken: "[REDACTED]",
      body: "[REDACTED]",
      content: "[REDACTED]",
      bcc: "[REDACTED]",
      recipientCount: 2,
    });
  });

  it("does not write secrets to the sink", () => {
    const lines: string[] = [];
    const logger = createLogger({ sink: (line) => lines.push(line) });
    logger.info("tool_completed", { accessToken: "ya29.secret-token", body: "hello" });
    expect(lines.join("\n")).not.toContain("ya29.secret-token");
    expect(lines.join("\n")).not.toContain("hello");
  });

  it("masks email addresses", () => {
    expect(maskEmail("alex@example.com")).toBe("a***@example.com");
  });
});
