import * as z from "zod/v4";
import { AppError } from "../errors/appError.js";
import type { EmailInput } from "../types.js";

const emailAddress = z.email();

export const emailInputSchema = z.strictObject({
  to: z.array(emailAddress).min(1).describe("Recipient email addresses."),
  cc: z.array(emailAddress).default([]).describe("Cc recipient email addresses."),
  bcc: z.array(emailAddress).default([]).describe("Bcc recipient email addresses."),
  subject: z.string().max(998).describe("Email subject."),
  body: z.string().describe("Email body content."),
  bodyType: z.enum(["text", "html"]).default("text").describe("Body format. Defaults to plain text."),
});

export function validateEmailInput(
  input: unknown,
  limits: { maxEmailBodyBytes: number },
): EmailInput {
  const parsed = emailInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("INVALID_INPUT", formatZodError(parsed.error));
  }

  const bodyBytes = Buffer.byteLength(parsed.data.body, "utf8");
  if (bodyBytes > limits.maxEmailBodyBytes) {
    throw new AppError(
      "PAYLOAD_TOO_LARGE",
      `Email body exceeds the configured limit of ${limits.maxEmailBodyBytes} bytes.`,
    );
  }

  return {
    to: parsed.data.to,
    cc: parsed.data.cc,
    bcc: parsed.data.bcc,
    subject: parsed.data.subject,
    body: parsed.data.body,
    bodyType: parsed.data.bodyType,
  };
}

function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`)
    .join("; ");
}
