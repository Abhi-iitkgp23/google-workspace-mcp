import sanitizeHtml from "sanitize-html";
import { AppError } from "../observability/errors.js";

const ALLOWED_TAGS = [
  "p",
  "br",
  "b",
  "strong",
  "i",
  "em",
  "u",
  "ul",
  "ol",
  "li",
  "h1",
  "h2",
  "h3",
  "blockquote",
  "a",
  "span",
];

export function sanitizeEmailHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: {
      a: ["href", "title"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    disallowedTagsMode: "discard",
  }).trim();
}

export function htmlToPlainText(html: string): string {
  return sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} })
    .replace(/\s+/g, " ")
    .trim();
}

export function assertHtmlConsistentWithText(bodyText: string, bodyHtml: string): string {
  const sanitized = sanitizeEmailHtml(bodyHtml);
  if (!sanitized) {
    throw new AppError("INVALID_ARGUMENT", "body_html did not contain any allowed HTML content.");
  }
  const htmlText = htmlToPlainText(sanitized);
  const normalizedText = bodyText.replace(/\s+/g, " ").trim();
  if (htmlText !== normalizedText) {
    throw new AppError(
      "INVALID_ARGUMENT",
      "body_html must stay consistent with body_text after sanitization.",
    );
  }
  return sanitized;
}
