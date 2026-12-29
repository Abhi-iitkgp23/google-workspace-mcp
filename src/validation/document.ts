import * as z from "zod/v4";
import { AppError } from "../observability/errors.js";
import type { AppendSeparator, AppendTextInput } from "../types/contracts.js";
import { formatZodError } from "./email.js";

export const appendTextSchema = z.strictObject({
  document_id: z.string().min(1),
  text: z.string().min(1).max(100_000),
  tab_id: z.string().min(1).optional(),
  separator: z.enum(["newline", "blank_line", "none"]).default("blank_line"),
  idempotency_key: z.string().min(8).max(128),
});

const DOCUMENT_URL =
  /^https:\/\/docs\.google\.com\/document\/d\/([a-zA-Z0-9_-]+)(?:\/.*)?$/;

export function validateAppendTextInput(input: unknown): Required<Pick<AppendTextInput, "separator">> &
  AppendTextInput {
  const parsed = appendTextSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("INVALID_ARGUMENT", formatZodError(parsed.error));
  }

  const documentId = extractDocumentId(parsed.data.document_id);
  if (!documentId) {
    throw new AppError("INVALID_ARGUMENT", "document_id is missing or empty.");
  }
  if (parsed.data.text.trim().length === 0) {
    throw new AppError("INVALID_ARGUMENT", "text must not be blank.");
  }

  return {
    ...parsed.data,
    document_id: documentId,
    separator: parsed.data.separator ?? "blank_line",
  };
}

export function extractDocumentId(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const urlMatch = DOCUMENT_URL.exec(trimmed);
  if (urlMatch?.[1]) return urlMatch[1];
  if (/^[a-zA-Z0-9_-]+$/.test(trimmed)) return trimmed;
  return undefined;
}

export function separatorText(separator: AppendSeparator): string {
  switch (separator) {
    case "newline":
      return "\n";
    case "blank_line":
      return "\n\n";
    case "none":
      return "";
  }
}

export function documentUrl(documentId: string): string {
  return `https://docs.google.com/document/d/${documentId}/edit`;
}
