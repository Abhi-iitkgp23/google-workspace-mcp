import { describe, expect, it } from "vitest";
import { handleCreateDraft } from "../../src/mcp/tools/gmailCreateDraft.js";
import { handleSendEmail } from "../../src/mcp/tools/gmailSendEmail.js";
import { handleAppendContent } from "../../src/mcp/tools/googleDocsAppendContent.js";
import { createFakeDeps, sampleAppend, sampleEmail } from "../helpers.js";

describe("tool handlers", () => {
  it("creates a draft without sending", async () => {
    const deps = createFakeDeps();
    const result = await handleCreateDraft(sampleEmail, deps);
    expect(result.structuredContent).toMatchObject({
      ok: true,
      action: "gmail_create_draft",
      draftId: "draft-1",
      status: "draft_created",
    });
    expect(deps.calls).toEqual({ drafts: 1, sends: 0, appends: 0 });
  });

  it("sends email as a separate action", async () => {
    const deps = createFakeDeps();
    const result = await handleSendEmail(sampleEmail, deps);
    expect(result.structuredContent).toMatchObject({
      ok: true,
      action: "gmail_send_email",
      messageId: "msg-1",
      status: "sent",
    });
    expect(deps.calls.sends).toBe(1);
    expect(deps.calls.drafts).toBe(0);
  });

  it("blocks send without calling Gmail when MCP_ENABLE_SEND is false", async () => {
    const deps = createFakeDeps({ config: { enableSend: false }, connected: false });
    const result = await handleSendEmail(sampleEmail, deps);
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({
      ok: false,
      action: "gmail_send_email",
      error: {
        code: "SEND_DISABLED",
        retryable: false,
      },
    });
    expect(result.structuredContent).toMatchObject({
      error: { message: expect.stringMatching(/disabled/i) },
    });
    expect(deps.calls.sends).toBe(0);
    expect(deps.calls.drafts).toBe(0);
  });

  it("appends document content", async () => {
    const deps = createFakeDeps();
    const result = await handleAppendContent(sampleAppend, deps);
    expect(result.structuredContent).toMatchObject({
      ok: true,
      action: "google_docs_append_content",
      documentId: "doc-1",
      status: "appended",
    });
  });

  it("returns a structured auth error when Google is not connected", async () => {
    const deps = createFakeDeps({ connected: false });
    const result = await handleSendEmail(sampleEmail, deps);
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({
      ok: false,
      action: "gmail_send_email",
      error: { code: "GOOGLE_AUTH_REQUIRED" },
    });
    expect(deps.calls.sends).toBe(0);
  });
});
