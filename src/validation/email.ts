import * as z from "zod/v4";
import { AppError } from "../observability/errors.js";
import type { CreateDraftInput, SendEmailInput } from "../types/contracts.js";
import { assertHtmlConsistentWithText } from "./html.js";

const emailAddress = z.email();

export const createDraftSchema = z
  .strictObject({
    to: z.array(emailAddress).min(1),
    cc: z.array(emailAddress).optional(),
    bcc: z.array(emailAddress).optional(),
    subject: z.string().min(1).max(998),
    body_text: z.string().min(1).max(100_000),
    body_html: z.string().max(100_000).optional(),
    reply_to: emailAddress.optional(),
  });

export const sendEmailSchema = createDraftSchema.extend({
  thread_id: z.string().min(1).optional(),
  idempotency_key: z.string().min(8).max(128),
});

export const connectionStatusSchema = z.strictObject({});

export function validateCreateDraftInput(input: unknown): CreateDraftInput {
  return validateEmailPayload(createDraftSchema, input);
}

export function validateSendEmailInput(input: unknown): SendEmailInput {
  return validateEmailPayload(sendEmailSchema, input);
}

function validateEmailPayload<T extends CreateDraftInput>(
  schema: { safeParse: (input: unknown) => { success: true; data: T } | { success: false; error: z.ZodError } },
  input: unknown,
): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("INVALID_ARGUMENT", formatZodError(parsed.error));
  }

  const value = parsed.data;
  if (value.subject.trim().length === 0) {
    throw new AppError("INVALID_ARGUMENT", "subject must not be blank.");
  }
  if (value.body_text.trim().length === 0) {
    throw new AppError("INVALID_ARGUMENT", "body_text must not be blank.");
  }
  if (value.reply_to) {
    throw new AppError(
      "CAPABILITY_UNAVAILABLE",
      "reply_to cannot be set by the current Gmail MCP tools. Omit reply_to or use a documented provider limitation path.",
    );
  }

  const recipients = [...value.to, ...(value.cc ?? []), ...(value.bcc ?? [])];
  const unique = new Set(recipients.map((item) => item.toLowerCase()));
  if (unique.size !== recipients.length) {
    throw new AppError("INVALID_ARGUMENT", "Recipient lists must not contain duplicate addresses.");
  }

  if (value.body_html) {
    value.body_html = assertHtmlConsistentWithText(value.body_text, value.body_html);
  }

  return value;
}

export function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`)
    .join("; ");
}
