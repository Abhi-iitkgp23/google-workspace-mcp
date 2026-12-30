import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../../src/config/env.js";

describe("config validation", () => {
  it("loads defaults when OAuth is allowed to be missing", () => {
    const config = loadConfig({
      MCP_ALLOW_MISSING_OAUTH: "true",
      MCP_TRANSPORT: "stdio",
    });
    expect(config.transport).toBe("stdio");
    expect(config.maxEmailBodyBytes).toBe(100_000);
    expect(config.enableSend).toBe(true);
  });

  it("lets a local operator disable send explicitly", () => {
    const config = loadConfig({
      MCP_ALLOW_MISSING_OAUTH: "true",
      MCP_TRANSPORT: "stdio",
      MCP_ENABLE_SEND: "false",
    });
    expect(config.enableSend).toBe(false);
  });

  it("fails when required OAuth configuration is missing", () => {
    expect(() =>
      loadConfig({
        MCP_ALLOW_MISSING_OAUTH: "false",
        MCP_TRANSPORT: "stdio",
      }),
    ).toThrow(ConfigError);
  });

  it("uses Railway PORT and public domain for remote HTTP", () => {
    const config = loadConfig({
      MCP_ALLOW_MISSING_OAUTH: "true",
      MCP_TRANSPORT: "http",
      RAILWAY_ENVIRONMENT: "production",
      RAILWAY_PUBLIC_DOMAIN: "google-workspace-mcp.up.railway.app",
      PORT: "8080",
      MCP_AUTH_TOKEN: "demo-token",
    });
    expect(config.httpHost).toBe("0.0.0.0");
    expect(config.httpPort).toBe(8080);
    expect(config.publicBaseUrl).toBe("https://google-workspace-mcp.up.railway.app");
  });

  it("requires MCP_AUTH_TOKEN for remote HTTP", () => {
    expect(() =>
      loadConfig({
        MCP_ALLOW_MISSING_OAUTH: "true",
        MCP_TRANSPORT: "http",
        MCP_HOST: "0.0.0.0",
        MCP_PUBLIC_BASE_URL: "https://example.up.railway.app",
      }),
    ).toThrow(/MCP_AUTH_TOKEN/);
  });

  it("uses Vercel URL and requires remote MCP auth", () => {
    const config = loadConfig({
      MCP_ALLOW_MISSING_OAUTH: "false",
      MCP_TRANSPORT: "http",
      VERCEL: "1",
      VERCEL_URL: "google-workspace-mcp.vercel.app",
      GOOGLE_CLIENT_ID: "client",
      GOOGLE_CLIENT_SECRET: "secret",
      GOOGLE_REDIRECT_URI: "http://127.0.0.1:8765/oauth/callback",
      GOOGLE_REFRESH_TOKEN: "refresh-token",
      MCP_AUTH_TOKEN: "demo-token",
    });
    expect(config.httpHost).toBe("0.0.0.0");
    expect(config.publicBaseUrl).toBe("https://google-workspace-mcp.vercel.app");
    expect(config.mcpAuthToken).toBe("demo-token");
    expect(config.enableSend).toBe(false);
  });

  it("allows send on Vercel only when MCP_ENABLE_SEND is explicit", () => {
    const config = loadConfig({
      MCP_ALLOW_MISSING_OAUTH: "false",
      MCP_TRANSPORT: "http",
      VERCEL: "1",
      VERCEL_URL: "google-workspace-mcp.vercel.app",
      GOOGLE_CLIENT_ID: "client",
      GOOGLE_CLIENT_SECRET: "secret",
      GOOGLE_REDIRECT_URI: "http://127.0.0.1:8765/oauth/callback",
      GOOGLE_REFRESH_TOKEN: "refresh-token",
      MCP_AUTH_TOKEN: "demo-token",
      MCP_ENABLE_SEND: "true",
    });
    expect(config.enableSend).toBe(true);
  });

  it("requires MCP_AUTH_TOKEN and GOOGLE_REFRESH_TOKEN on Vercel", () => {
    expect(() =>
      loadConfig({
        MCP_ALLOW_MISSING_OAUTH: "false",
        MCP_TRANSPORT: "http",
        VERCEL: "1",
        VERCEL_URL: "google-workspace-mcp.vercel.app",
        GOOGLE_CLIENT_ID: "client",
        GOOGLE_CLIENT_SECRET: "secret",
        GOOGLE_REDIRECT_URI: "http://127.0.0.1:8765/oauth/callback",
        GOOGLE_REFRESH_TOKEN: "refresh-token",
      }),
    ).toThrow(/Missing required configuration: MCP_AUTH_TOKEN\./);

    expect(() =>
      loadConfig({
        MCP_ALLOW_MISSING_OAUTH: "false",
        MCP_TRANSPORT: "http",
        VERCEL: "1",
        VERCEL_URL: "google-workspace-mcp.vercel.app",
        GOOGLE_CLIENT_ID: "client",
        GOOGLE_CLIENT_SECRET: "secret",
        GOOGLE_REDIRECT_URI: "http://127.0.0.1:8765/oauth/callback",
        MCP_AUTH_TOKEN: "demo-token",
      }),
    ).toThrow(/Missing required configuration: GOOGLE_REFRESH_TOKEN\./);
  });

  it("rejects MCP_ALLOW_MISSING_OAUTH on Vercel", () => {
    expect(() =>
      loadConfig({
        MCP_ALLOW_MISSING_OAUTH: "true",
        MCP_TRANSPORT: "http",
        VERCEL: "1",
        MCP_AUTH_TOKEN: "demo-token",
        GOOGLE_REFRESH_TOKEN: "refresh-token",
      }),
    ).toThrow(/MCP_ALLOW_MISSING_OAUTH/);
  });

  it("allows env refresh tokens without a local encryption key", () => {
    const config = loadConfig({
      MCP_ALLOW_MISSING_OAUTH: "false",
      MCP_TRANSPORT: "http",
      GOOGLE_CLIENT_ID: "client",
      GOOGLE_CLIENT_SECRET: "secret",
      GOOGLE_REDIRECT_URI: "http://127.0.0.1:8765/oauth/callback",
      GOOGLE_REFRESH_TOKEN: "refresh-token",
      MCP_HOST: "0.0.0.0",
      MCP_PUBLIC_BASE_URL: "https://example.up.railway.app",
      MCP_AUTH_TOKEN: "demo-token",
    });
    expect(config.googleRefreshToken).toBe("refresh-token");
    expect(config.tokenEncryptionKey).toBeUndefined();
  });
});
