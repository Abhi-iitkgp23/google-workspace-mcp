import MailComposer from "nodemailer/lib/mail-composer";
import type { EmailInput } from "../../types.js";

export interface MimeBuildResult {
  mime: string;
  raw: string;
}

export async function buildGmailRawMessage(input: EmailInput): Promise<MimeBuildResult> {
  const composer = new MailComposer({
    to: input.to,
    ...(input.cc && input.cc.length > 0 ? { cc: input.cc } : {}),
    ...(input.bcc && input.bcc.length > 0 ? { bcc: input.bcc } : {}),
    subject: input.subject,
    ...(input.bodyType === "html" ? { html: input.body } : { text: input.body }),
    disableFileAccess: true,
    disableUrlAccess: true,
  });

  const node = composer.compile();
  node.keepBcc = true;
  const mimeBuffer = await node.build();
  const mime = mimeBuffer.toString("utf8");
  return {
    mime,
    raw: mimeBuffer.toString("base64url"),
  };
}

export function encodeBase64Url(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}
