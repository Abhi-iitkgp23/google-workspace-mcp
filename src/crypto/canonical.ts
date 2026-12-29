import { createHash } from "node:crypto";

export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

export function sha256Hex(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

export function canonicalSendPayload(input: {
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  body_text: string;
  body_html?: string;
  reply_to?: string;
  thread_id?: string;
}): Record<string, unknown> {
  return {
    to: input.to,
    cc: input.cc ?? [],
    bcc: input.bcc ?? [],
    subject: input.subject,
    body_text: input.body_text,
    body_html: input.body_html ?? "",
    reply_to: input.reply_to ?? "",
    thread_id: input.thread_id ?? "",
  };
}

export function canonicalAppendPayload(input: {
  document_id: string;
  tab_id?: string;
  separator?: string;
  text: string;
}): Record<string, unknown> {
  return {
    document_id: input.document_id,
    tab_id: input.tab_id ?? "",
    separator: input.separator ?? "blank_line",
    text: input.text,
  };
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sortValue(item));
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    const output: Record<string, unknown> = {};
    for (const [key, nested] of entries) {
      output[key] = sortValue(nested);
    }
    return output;
  }
  return value;
}
