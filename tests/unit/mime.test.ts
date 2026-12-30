import { describe, expect, it } from "vitest";
import { buildGmailRawMessage, encodeBase64Url } from "../../src/integrations/gmail/mimeBuilder.js";

describe("MIME builder", () => {
  it("creates a text message with To, Cc, and Bcc headers", async () => {
    const result = await buildGmailRawMessage({
      to: ["to@example.com"],
      cc: ["cc@example.com"],
      bcc: ["bcc@example.com"],
      subject: "Hello",
      body: "Plain body",
      bodyType: "text",
    });

    expect(result.mime).toMatch(/To: .*to@example.com/i);
    expect(result.mime).toMatch(/Cc: .*cc@example.com/i);
    expect(result.mime).toMatch(/Bcc: .*bcc@example.com/i);
    expect(result.mime).toContain("Plain body");
    expect(result.raw).toBe(encodeBase64Url(Buffer.from(result.mime, "utf8")));
    expect(result.raw).not.toMatch(/[+/=]/);
  });

  it("encodes unicode subjects and HTML bodies", async () => {
    const result = await buildGmailRawMessage({
      to: ["to@example.com"],
      subject: "स्थिति अपडेट",
      body: "<p>नमस्ते</p>",
      bodyType: "html",
    });

    expect(result.mime.toLowerCase()).toContain("text/html");
    expect(result.mime).toContain("=?UTF-8?");
    const encodedBody = result.mime.split("\r\n\r\n")[1]?.replace(/\s+/g, "") ?? "";
    expect(Buffer.from(encodedBody, "base64").toString("utf8")).toContain("नमस्ते");
    expect(Buffer.from(result.raw, "base64url").toString("utf8")).toBe(result.mime);
  });
});
