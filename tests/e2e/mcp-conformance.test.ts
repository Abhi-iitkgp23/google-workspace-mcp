import { createMcpHandler } from "@modelcontextprotocol/server";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { describe, expect, it } from "vitest";
import { createServer } from "../../src/mcp/server.js";
import { createFakeDeps, sampleAppend, sampleEmail } from "../helpers.js";

async function withClient(deps = createFakeDeps()) {
  const handler = createMcpHandler(() => createServer(deps));
  const client = new Client(
    { name: "test-host", version: "1.0.0" },
    { capabilities: {}, versionNegotiation: { mode: "auto" } },
  );
  const transport = new StreamableHTTPClientTransport(new URL("http://test.local/mcp"), {
    fetch: (url, init) => handler.fetch(new Request(url, init)),
  });
  await client.connect(transport);
  return { client, handler, deps };
}

describe("MCP conformance", () => {
  it("lists the three public tools with schemas and annotations", async () => {
    const { client, handler } = await withClient();
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "gmail_create_draft",
      "gmail_send_email",
      "google_docs_append_content",
    ]);
    const send = tools.find((tool) => tool.name === "gmail_send_email");
    expect(send?.description).toMatch(/external side effect/i);
    expect(send?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    });
    await client.close();
    await handler.close();
  });

  it("creates a draft, sends email, and appends doc content through MCP", async () => {
    const { client, handler, deps } = await withClient();
    const draft = await client.callTool({ name: "gmail_create_draft", arguments: sampleEmail });
    const send = await client.callTool({ name: "gmail_send_email", arguments: sampleEmail });
    const append = await client.callTool({
      name: "google_docs_append_content",
      arguments: sampleAppend,
    });
    expect(draft.structuredContent).toMatchObject({ ok: true, status: "draft_created" });
    expect(send.structuredContent).toMatchObject({ ok: true, status: "sent" });
    expect(append.structuredContent).toMatchObject({ ok: true, status: "appended" });
    expect(deps.calls).toEqual({ drafts: 1, sends: 1, appends: 1 });
    await client.close();
    await handler.close();
  });

  it("keeps gmail_send_email listed and rejects send when it is disabled", async () => {
    const { client, handler, deps } = await withClient(createFakeDeps({ config: { enableSend: false } }));
    const { tools } = await client.listTools();
    const send = tools.find((tool) => tool.name === "gmail_send_email");
    expect(send?.description).toMatch(/disabled on the public demo/i);
    const result = await client.callTool({ name: "gmail_send_email", arguments: sampleEmail });
    expect(result.structuredContent).toMatchObject({
      ok: false,
      action: "gmail_send_email",
      error: { code: "SEND_DISABLED" },
    });
    expect(deps.calls.sends).toBe(0);
    await client.close();
    await handler.close();
  });
});
