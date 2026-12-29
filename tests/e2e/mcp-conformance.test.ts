import { createMcpHandler } from "@modelcontextprotocol/server";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { describe, expect, it } from "vitest";
import { createRequestStateCodecForConfig, createServer } from "../../src/server/create-server.js";
import { createFakeDeps, sampleAppend, sampleDraft, sampleSend } from "../helpers.js";

async function withClient(
  deps = createFakeDeps(),
  options?: { elicit?: boolean; approve?: boolean },
) {
  const codec = createRequestStateCodecForConfig(deps.config.requestStateKey);
  const handler = createMcpHandler(() => createServer(deps, codec));
  const client = new Client(
    { name: "test-host", version: "1.0.0" },
    {
      capabilities: options?.elicit === false ? {} : { elicitation: { form: {} } },
      versionNegotiation: { mode: "auto" },
    },
  );
  if (options?.elicit !== false) {
    client.setRequestHandler("elicitation/create", async (request) => {
      if (options?.approve === false) {
        return { action: "decline" };
      }
      const schema = request.params.requestedSchema as {
        properties?: Record<string, unknown>;
      };
      if (schema.properties?.approval_choice) {
        return { action: "accept", content: { approval_choice: "ALLOW_ONCE" } };
      }
      return { action: "accept", content: { confirm: true } };
    });
  }
  const transport = new StreamableHTTPClientTransport(new URL("http://test.local/mcp"), {
    fetch: (url, init) => handler.fetch(new Request(url, init)),
  });
  await client.connect(transport);
  return { client, handler, deps };
}

describe("MCP conformance", () => {
  it("lists the four public tools with schemas and annotations", async () => {
    const { client, handler } = await withClient();
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "gmail_create_draft",
      "gmail_send_email",
      "google_docs_append_text",
      "google_workspace_connection_status",
    ]);
    const send = tools.find((tool) => tool.name === "gmail_send_email");
    expect(send?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    });
    expect(send?.inputSchema).toMatchObject({ additionalProperties: false });
    await client.close();
    await handler.close();
  });

  it("creates a draft over MCP", async () => {
    const { client, handler, deps } = await withClient();
    const result = await client.callTool({ name: "gmail_create_draft", arguments: sampleDraft });
    expect(result.structuredContent).toMatchObject({ success: true, status: "DRAFT_CREATED" });
    expect(deps.calls.sends).toBe(0);
    await client.close();
    await handler.close();
  });

  it("sends only after approval and replays the stored receipt", async () => {
    const { client, handler, deps } = await withClient();
    const first = await client.callTool({ name: "gmail_send_email", arguments: sampleSend });
    expect(first.structuredContent).toMatchObject({ success: true, status: "SENT" });
    expect(deps.calls.sends).toBe(1);
    const second = await client.callTool({ name: "gmail_send_email", arguments: sampleSend });
    expect(second.structuredContent).toMatchObject({ success: true, status: "SENT" });
    expect(deps.calls.sends).toBe(1);
    await client.close();
    await handler.close();
  });

  it("does not send when approval is declined", async () => {
    const { client, handler, deps } = await withClient(createFakeDeps(), { approve: false });
    const result = await client.callTool({ name: "gmail_send_email", arguments: sampleSend });
    expect(result.structuredContent).toMatchObject({
      success: false,
      error: { code: "PERMISSION_DENIED" },
    });
    expect(deps.calls.sends).toBe(0);
    await client.close();
    await handler.close();
  });

  it("fails closed when the host cannot elicit approval", async () => {
    const { client, handler, deps } = await withClient(createFakeDeps(), { elicit: false });
    const result = await client.callTool({ name: "gmail_send_email", arguments: sampleSend });
    expect(result.structuredContent).toMatchObject({
      success: false,
      error: { code: "CAPABILITY_UNAVAILABLE" },
    });
    expect(deps.calls.sends).toBe(0);
    await client.close();
    await handler.close();
  });

  it("appends only after approval", async () => {
    const { client, handler, deps } = await withClient();
    const result = await client.callTool({
      name: "google_docs_append_text",
      arguments: sampleAppend,
    });
    expect(result.structuredContent).toMatchObject({ success: true, status: "APPENDED" });
    expect(deps.calls.reads).toBe(1);
    expect(deps.calls.appends).toBe(1);
    await client.close();
    await handler.close();
  });
});
