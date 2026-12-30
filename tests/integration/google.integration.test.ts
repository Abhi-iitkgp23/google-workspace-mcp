import { describe, expect, it } from "vitest";
import { loadConfig, loadLocalEnv } from "../../src/config/env.js";
import { createRuntime } from "../../src/runtime.js";
import { handleCreateDraft } from "../../src/mcp/tools/gmailCreateDraft.js";
import { handleSendEmail } from "../../src/mcp/tools/gmailSendEmail.js";
import { handleAppendContent } from "../../src/mcp/tools/googleDocsAppendContent.js";

const enabled = process.env.RUN_GOOGLE_INTEGRATION_TESTS === "true";

describe.skipIf(!enabled)("Google integration", () => {
  it("creates a draft, sends unicode mail, and appends to a test doc", async () => {
    loadLocalEnv();
    const config = loadConfig();
    const runtime = createRuntime(config);
    const deps = { ...runtime, principal: config.localUserId };
    const recipient = process.env.GOOGLE_TEST_RECIPIENT;
    const documentId = process.env.GOOGLE_TEST_DOCUMENT_ID;
    if (!recipient || !documentId) {
      throw new Error("Set GOOGLE_TEST_RECIPIENT and GOOGLE_TEST_DOCUMENT_ID.");
    }

    const draft = await handleCreateDraft(
      {
        to: [recipient],
        subject: "MCP integration draft",
        body: "Draft only. Do not send from this test.",
        bodyType: "text",
      },
      deps,
    );
    expect(draft.structuredContent).toMatchObject({ ok: true, status: "draft_created" });

    const send = await handleSendEmail(
      {
        to: [recipient],
        subject: "MCP integration send — स्थिति",
        body: "Unicode body: नमस्ते",
        bodyType: "text",
      },
      deps,
    );
    expect(send.structuredContent).toMatchObject({ ok: true, status: "sent" });

    const marker = `mcp-append-${Date.now()}`;
    const append = await handleAppendContent(
      {
        documentId,
        content: `\n${marker}`,
      },
      deps,
    );
    expect(append.structuredContent).toMatchObject({
      ok: true,
      documentId,
      status: "appended",
    });
  });

  it("maps an invalid document ID", async () => {
    loadLocalEnv();
    const config = loadConfig();
    const runtime = createRuntime(config);
    const result = await handleAppendContent(
      { documentId: "invalid-document-id", content: "should fail" },
      { ...runtime, principal: config.localUserId },
    );
    expect(result.structuredContent).toMatchObject({ ok: false });
  });
});
