import { describe, expect, it } from "vitest";
import { AppError } from "../../src/errors/appError.js";
import { validateAppendDocumentInput } from "../../src/validation/document.js";
import { validateEmailInput } from "../../src/validation/email.js";
import { sampleAppend, sampleEmail } from "../helpers.js";

const limits = { maxEmailBodyBytes: 100_000, maxDocAppendBytes: 100_000 };

describe("email validation", () => {
  it("accepts a valid payload and defaults optional fields", () => {
    const parsed = validateEmailInput(sampleEmail, limits);
    expect(parsed.to).toEqual(["recipient@example.com"]);
    expect(parsed.cc).toEqual([]);
    expect(parsed.bcc).toEqual([]);
    expect(parsed.bodyType).toBe("text");
  });

  it("rejects malformed addresses, empty recipients, and unknown fields", () => {
    expect(() => validateEmailInput({ ...sampleEmail, to: ["not-an-email"] }, limits)).toThrow(AppError);
    expect(() => validateEmailInput({ ...sampleEmail, to: [] }, limits)).toThrow(AppError);
    expect(() => validateEmailInput({ ...sampleEmail, extra: true }, limits)).toThrow(AppError);
  });

  it("rejects oversized bodies", () => {
    expect(() =>
      validateEmailInput({ ...sampleEmail, body: "x".repeat(100_001) }, limits),
    ).toThrow(AppError);
  });
});

describe("document validation", () => {
  it("accepts a valid append payload", () => {
    expect(validateAppendDocumentInput(sampleAppend, limits).documentId).toBe("doc-1");
  });

  it("rejects empty document IDs and empty content", () => {
    expect(() => validateAppendDocumentInput({ ...sampleAppend, documentId: "" }, limits)).toThrow(
      AppError,
    );
    expect(() => validateAppendDocumentInput({ ...sampleAppend, content: "" }, limits)).toThrow(
      AppError,
    );
  });
});
