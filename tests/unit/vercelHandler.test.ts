import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  handleHealthRequest,
  handleVercelMcpRequest,
  resetVercelRuntimeCache,
} from "../../src/mcp/transports/vercelHandler.js";

const ORIGINAL_ENV = { ...process.env };

function setVercelEnv(overrides: Record<string, string | undefined> = {}): void {
  process.env.VERCEL = "1";
  process.env.VERCEL_URL = "google-workspace-mcp.vercel.app";
  process.env.GOOGLE_CLIENT_ID = "client";
  process.env.GOOGLE_CLIENT_SECRET = "secret";
  process.env.GOOGLE_REDIRECT_URI = "http://127.0.0.1:8765/oauth/callback";
  process.env.GOOGLE_REFRESH_TOKEN = "refresh-token";
  process.env.MCP_AUTH_TOKEN = "demo-token";
  process.env.MCP_ALLOW_MISSING_OAUTH = "false";
  process.env.LOCAL_USER_ID = "local-user";
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

describe("Vercel function handlers", () => {
  beforeEach(() => {
    resetVercelRuntimeCache();
    setVercelEnv();
  });

  afterEach(() => {
    resetVercelRuntimeCache();
    for (const key of Object.keys(process.env)) {
      if (!(key in ORIGINAL_ENV)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, ORIGINAL_ENV);
  });

  it("returns a public health payload with no secrets", async () => {
    const response = handleHealthRequest(new Request("https://example.vercel.app/api/health"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: "ok" });
  });

  it("rejects unauthenticated MCP requests", async () => {
    const missing = await handleVercelMcpRequest(
      new Request("https://example.vercel.app/api/mcp", { method: "POST" }),
    );
    const wrong = await handleVercelMcpRequest(
      new Request("https://example.vercel.app/api/mcp", {
        method: "POST",
        headers: { Authorization: "Bearer nope" },
      }),
    );
    expect(missing.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(missing.headers.get("WWW-Authenticate")).toMatch(/Bearer/);
  });

  it("fails closed when MCP_AUTH_TOKEN or GOOGLE_REFRESH_TOKEN is missing", async () => {
    setVercelEnv({ MCP_AUTH_TOKEN: undefined });
    const missingAuth = await handleVercelMcpRequest(
      new Request("https://example.vercel.app/api/mcp", {
        method: "POST",
        headers: { Authorization: "Bearer demo-token" },
      }),
    );
    expect(missingAuth.status).toBe(500);

    setVercelEnv({ GOOGLE_REFRESH_TOKEN: undefined, TOKEN_ENCRYPTION_KEY: undefined });
    const missingRefresh = await handleVercelMcpRequest(
      new Request("https://example.vercel.app/api/mcp", {
        method: "POST",
        headers: { Authorization: "Bearer demo-token" },
      }),
    );
    expect(missingRefresh.status).toBe(500);
  });

  it("lists the three tools for an authenticated client", async () => {
    const client = new Client(
      { name: "test-host", version: "1.0.0" },
      { capabilities: {}, versionNegotiation: { mode: "auto" } },
    );
    const transport = new StreamableHTTPClientTransport(new URL("https://example.vercel.app/api/mcp"), {
      fetch: (url, init) => {
        const headers = new Headers(init?.headers);
        headers.set("Authorization", "Bearer demo-token");
        return handleVercelMcpRequest(new Request(url, { ...init, headers }));
      },
    });
    await client.connect(transport);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "gmail_create_draft",
      "gmail_send_email",
      "google_docs_append_content",
    ]);
    const send = tools.find((tool) => tool.name === "gmail_send_email");
    expect(send?.description).toMatch(/disabled on the public demo/i);
    await client.close();
  });

  it("keeps send disabled on the Vercel adapter even if VERCEL is unset", async () => {
    setVercelEnv({ VERCEL: undefined, VERCEL_URL: undefined, MCP_ENABLE_SEND: undefined });
    const client = new Client(
      { name: "test-host", version: "1.0.0" },
      { capabilities: {}, versionNegotiation: { mode: "auto" } },
    );
    const transport = new StreamableHTTPClientTransport(new URL("https://example.vercel.app/api/mcp"), {
      fetch: (url, init) => {
        const headers = new Headers(init?.headers);
        headers.set("Authorization", "Bearer demo-token");
        return handleVercelMcpRequest(new Request(url, { ...init, headers }));
      },
    });
    await client.connect(transport);
    const { tools } = await client.listTools();
    const send = tools.find((tool) => tool.name === "gmail_send_email");
    expect(send?.description).toMatch(/disabled on the public demo/i);
    const result = await client.callTool({
      name: "gmail_send_email",
      arguments: {
        to: ["nobody@example.com"],
        subject: "blocked",
        body: "should not send",
      },
    });
    expect(result.structuredContent).toMatchObject({
      ok: false,
      action: "gmail_send_email",
      error: { code: "SEND_DISABLED" },
    });
    await client.close();
  });
});
