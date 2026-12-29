import { describe, expect, it } from "vitest";
import { handleCreateDraft } from "../../src/tools/gmail-create-draft.js";
import { handleConnectionStatus } from "../../src/tools/connection-status.js";
import { createFakeDeps, sampleDraft } from "../helpers.js";

describe("tool handlers", () => {
  it("creates a draft without sending", async () => {
    const deps = createFakeDeps();
    const result = await handleCreateDraft(sampleDraft, deps);
    expect(result.structuredContent).toMatchObject({
      success: true,
      status: "DRAFT_CREATED",
      data: { draft_id: "draft-1" },
    });
    expect(deps.calls.drafts).toBe(1);
    expect(deps.calls.sends).toBe(0);
  });

  it("returns AUTH_REQUIRED when Google is disconnected", async () => {
    const deps = createFakeDeps({ connected: false });
    const result = await handleCreateDraft(sampleDraft, deps);
    expect(result.structuredContent).toMatchObject({
      success: false,
      error: { code: "AUTH_REQUIRED" },
    });
    expect(deps.calls.drafts).toBe(0);
  });

  it("reports connection status without tokens", async () => {
    const deps = createFakeDeps();
    const result = await handleConnectionStatus({}, deps);
    const payload = JSON.stringify(result.structuredContent);
    expect(payload).not.toContain("ya29");
    expect(payload).not.toContain("refresh-token");
    expect(result.structuredContent).toMatchObject({
      success: true,
      data: { gmail_connected: true, account_email: "tester@example.com" },
    });
  });
});
