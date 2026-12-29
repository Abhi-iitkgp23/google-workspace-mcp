import { describe, expect, it } from "vitest";
import { AppError } from "../../src/observability/errors.js";
import { validateAppendTextInput } from "../../src/validation/document.js";
import { validateCreateDraftInput, validateSendEmailInput } from "../../src/validation/email.js";
import { sanitizeEmailHtml } from "../../src/validation/html.js";
import { sampleAppend, sampleDraft, sampleSend } from "../helpers.js";

describe("email validation", () => {
  it("accepts a valid draft payload", () => {
    expect(validateCreateDraftInput(sampleDraft).to).toEqual(["recipient@example.com"]);
  });

  it("rejects malformed addresses, empty recipients, blank subjects, and unknown fields", () => {
    expect(() => validateCreateDraftInput({ ...sampleDraft, to: ["not-an-email"] })).toThrow(AppError);
    expect(() => validateCreateDraftInput({ ...sampleDraft, to: [] })).toThrow(AppError);
    expect(() => validateCreateDraftInput({ ...sampleDraft, subject: "" })).toThrow(AppError);
    expect(() => validateCreateDraftInput({ ...sampleDraft, extra: true })).toThrow(AppError);
    expect(() =>
      validateCreateDraftInput({ ...sampleDraft, body_text: "x".repeat(100_001) }),
    ).toThrow(AppError);
  });

  it("rejects reply_to because upstream Gmail MCP cannot set it", () => {
    try {
      validateCreateDraftInput({ ...sampleDraft, reply_to: "reply@example.com" });
      throw new Error("expected failure");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe("CAPABILITY_UNAVAILABLE");
    }
  });

  it("requires an idempotency key for send", () => {
    expect(() => validateSendEmailInput(sampleDraft)).toThrow(AppError);
    expect(validateSendEmailInput(sampleSend).idempotency_key).toBe("send-key-1");
  });

  it("sanitizes HTML and requires consistency with body_text", () => {
    expect(sanitizeEmailHtml("<p>Hello</p><script>alert(1)</script>")).toBe("<p>Hello</p>");
    expect(() =>
      validateCreateDraftInput({
        ...sampleDraft,
        body_html: "<p>Different</p>",
      }),
    ).toThrow(AppError);
    expect(
      validateCreateDraftInput({
        ...sampleDraft,
        body_text: "Hello",
        body_html: "<p>Hello</p>",
      }).body_html,
    ).toBe("<p>Hello</p>");
  });
});

describe("document validation", () => {
  it("extracts a document id from a URL and defaults the separator", () => {
    const parsed = validateAppendTextInput({
      ...sampleAppend,
      document_id: "https://docs.google.com/document/d/abc123/edit",
    });
    expect(parsed.document_id).toBe("abc123");
    expect(parsed.separator).toBe("blank_line");
  });

  it("rejects missing ids, blank text, and short idempotency keys", () => {
    expect(() => validateAppendTextInput({ ...sampleAppend, document_id: "" })).toThrow(AppError);
    expect(() => validateAppendTextInput({ ...sampleAppend, text: "   " })).toThrow(AppError);
    expect(() => validateAppendTextInput({ ...sampleAppend, idempotency_key: "short" })).toThrow(
      AppError,
    );
    expect(() => validateAppendTextInput({ ...sampleAppend, extra: true })).toThrow(AppError);
  });
});
