import * as z from "zod/v4";
import { AppError } from "../errors/appError.js";
import type { AppendDocumentInput } from "../types.js";

export const appendDocumentSchema = z.strictObject({
  documentId: z.string().min(1).describe("Existing Google Doc ID."),
  content: z.string().min(1).describe("Text to append. Appended exactly as provided by default."),
  tabId: z
    .string()
    .min(1)
    .optional()
    .describe("Optional Google Docs tab ID. If omitted, append to the first/default tab."),
  ensureLeadingNewline: z
    .boolean()
    .default(false)
    .describe("If true, prepend a newline when content does not already start with one."),
});

export function validateAppendDocumentInput(
  input: unknown,
  limits: { maxDocAppendBytes: number },
): AppendDocumentInput {
  const parsed = appendDocumentSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("INVALID_INPUT", formatZodError(parsed.error));
  }

  const documentId = parsed.data.documentId.trim();
  if (!documentId) {
    throw new AppError("INVALID_INPUT", "documentId must not be empty.");
  }

  const contentBytes = Buffer.byteLength(parsed.data.content, "utf8");
  if (contentBytes > limits.maxDocAppendBytes) {
    throw new AppError(
      "PAYLOAD_TOO_LARGE",
      `Document content exceeds the configured limit of ${limits.maxDocAppendBytes} bytes.`,
    );
  }

  return {
    documentId,
    content: parsed.data.content,
    ...(parsed.data.tabId ? { tabId: parsed.data.tabId } : {}),
    ensureLeadingNewline: parsed.data.ensureLeadingNewline,
  };
}

function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`)
    .join("; ");
}
