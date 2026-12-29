import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { ALL_TOOL_NAMES, type ToolName } from "../types/contracts.js";
import type { LogLevel } from "../observability/logger.js";

export type TransportMode = "stdio" | "http";

export interface AppConfig {
  serverName: string;
  transport: TransportMode;
  logLevel: LogLevel;
  enabledTools: ToolName[];
  gmailMcpUrl: string;
  docsMcpUrl: string;
  googleOAuthClientId?: string;
  googleOAuthClientSecret?: string;
  googleOAuthRedirectUri?: string;
  approvalTtlSeconds: number;
  idempotencyTtlSeconds: number;
  requestTimeoutMs: number;
  maxRequestBytes: number;
  operationStoreUrl: string;
  tokenStorePath: string;
  tokenEncryptionKey?: string;
  requestStateKey: string;
  localUserId: string;
  discloseAccountEmail: boolean;
  verifiedHostWriteGate: boolean;
  allowMissingOAuth: boolean;
  httpHost: string;
  httpPort: number;
  publicBaseUrl?: string;
  httpRequireHttps: boolean;
  hostAuthIssuer?: string;
  hostAuthAudience?: string;
  hostAuthJwksUrl?: string;
  hostAuthRequiredScopes: string[];
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export function loadLocalEnv(cwd = process.cwd()): void {
  const envPath = resolve(cwd, ".env");
  if (!existsSync(envPath)) {
    return;
  }
  process.loadEnvFile(envPath);
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  overrides: Partial<AppConfig> = {},
): AppConfig {
  const transport = parseTransport(env.MCP_TRANSPORT ?? "stdio");
  const enabledTools = parseEnabledTools(env.ENABLED_TOOLS);
  const allowMissingOAuth = parseBoolean(env.MCP_ALLOW_MISSING_OAUTH, false);

  const config: AppConfig = {
    serverName: env.MCP_SERVER_NAME?.trim() || "google-workspace-actions",
    transport,
    logLevel: parseLogLevel(env.LOG_LEVEL ?? "info"),
    enabledTools,
    gmailMcpUrl: env.GMAIL_MCP_URL?.trim() || "https://gmailmcp.googleapis.com/mcp/v1",
    docsMcpUrl: env.DOCS_MCP_URL?.trim() || "https://docsmcp.googleapis.com/mcp/v1",
    approvalTtlSeconds: parsePositiveInt(env.APPROVAL_TTL_SECONDS, 600, "APPROVAL_TTL_SECONDS"),
    idempotencyTtlSeconds: parsePositiveInt(
      env.IDEMPOTENCY_TTL_SECONDS,
      86_400,
      "IDEMPOTENCY_TTL_SECONDS",
    ),
    requestTimeoutMs: parsePositiveInt(env.REQUEST_TIMEOUT_MS, 30_000, "REQUEST_TIMEOUT_MS"),
    maxRequestBytes: parsePositiveInt(env.MAX_REQUEST_BYTES, 1_048_576, "MAX_REQUEST_BYTES"),
    operationStoreUrl: env.OPERATION_STORE_URL?.trim() || "sqlite:.data/operations.sqlite",
    tokenStorePath: env.TOKEN_STORE_PATH?.trim() || ".data/tokens.enc.json",
    requestStateKey:
      env.REQUEST_STATE_KEY?.trim() ||
      env.TOKEN_ENCRYPTION_KEY?.trim() ||
      "dev-only-request-state-key-change-me!!",
    localUserId: env.LOCAL_USER_ID?.trim() || "local-user",
    discloseAccountEmail: parseBoolean(env.DISCLOSE_ACCOUNT_EMAIL, false),
    verifiedHostWriteGate: parseBoolean(env.VERIFIED_HOST_WRITE_GATE, false),
    allowMissingOAuth,
    httpHost: env.MCP_HTTP_HOST?.trim() || "127.0.0.1",
    httpPort: parsePositiveInt(env.MCP_HTTP_PORT, 3000, "MCP_HTTP_PORT"),
    httpRequireHttps: parseBoolean(env.MCP_HTTP_REQUIRE_HTTPS, transport === "http"),
    hostAuthRequiredScopes: (env.HOST_AUTH_REQUIRED_SCOPES ?? "mcp")
      .split(",")
      .map((scope) => scope.trim())
      .filter(Boolean),
    ...optional("googleOAuthClientId", env.GOOGLE_OAUTH_CLIENT_ID),
    ...optional("googleOAuthClientSecret", env.GOOGLE_OAUTH_CLIENT_SECRET),
    ...optional("googleOAuthRedirectUri", env.GOOGLE_OAUTH_REDIRECT_URI),
    ...optional("tokenEncryptionKey", env.TOKEN_ENCRYPTION_KEY),
    ...optional("publicBaseUrl", env.MCP_PUBLIC_BASE_URL),
    ...optional("hostAuthIssuer", env.HOST_AUTH_ISSUER),
    ...optional("hostAuthAudience", env.HOST_AUTH_AUDIENCE),
    ...optional("hostAuthJwksUrl", env.HOST_AUTH_JWKS_URL),
    ...overrides,
  };

  validateConfig(config);
  return config;
}

export function validateConfig(config: AppConfig): void {
  const missing: string[] = [];

  if (!config.gmailMcpUrl.startsWith("https://") && !isLocalUrl(config.gmailMcpUrl)) {
    throw new ConfigError("GMAIL_MCP_URL must be an HTTPS URL.");
  }
  if (!config.docsMcpUrl.startsWith("https://") && !isLocalUrl(config.docsMcpUrl)) {
    throw new ConfigError("DOCS_MCP_URL must be an HTTPS URL.");
  }
  if (config.gmailMcpUrl.includes("/mcp/v1self")) {
    throw new ConfigError("GMAIL_MCP_URL must use /mcp/v1. Send is unavailable on /mcp/v1self.");
  }

  if (!config.allowMissingOAuth) {
    if (!config.googleOAuthClientId) missing.push("GOOGLE_OAUTH_CLIENT_ID");
    if (!config.googleOAuthClientSecret) missing.push("GOOGLE_OAUTH_CLIENT_SECRET");
    if (!config.googleOAuthRedirectUri) missing.push("GOOGLE_OAUTH_REDIRECT_URI");
    if (!config.tokenEncryptionKey) missing.push("TOKEN_ENCRYPTION_KEY");
  }

  if (config.transport === "http") {
    if (!config.publicBaseUrl) missing.push("MCP_PUBLIC_BASE_URL");
    if (!config.hostAuthIssuer) missing.push("HOST_AUTH_ISSUER");
    if (!config.hostAuthAudience) missing.push("HOST_AUTH_AUDIENCE");
    if (!config.hostAuthJwksUrl) missing.push("HOST_AUTH_JWKS_URL");
    if (!config.tokenEncryptionKey) missing.push("TOKEN_ENCRYPTION_KEY");
    if (config.httpRequireHttps && config.publicBaseUrl && !config.publicBaseUrl.startsWith("https://")) {
      throw new ConfigError("MCP_PUBLIC_BASE_URL must use HTTPS outside local development.");
    }
  }

  if (missing.length > 0) {
    throw new ConfigError(
      `Missing required configuration: ${missing.join(", ")}. See .env.example.`,
    );
  }

  if (config.requestStateKey.length < 32) {
    throw new ConfigError("REQUEST_STATE_KEY must be at least 32 characters.");
  }
}

function parseTransport(value: string): TransportMode {
  if (value === "stdio" || value === "http") {
    return value;
  }
  throw new ConfigError(`MCP_TRANSPORT must be "stdio" or "http", received "${value}".`);
}

function parseLogLevel(value: string): LogLevel {
  if (value === "debug" || value === "info" || value === "warn" || value === "error") {
    return value;
  }
  throw new ConfigError(`LOG_LEVEL must be debug, info, warn, or error.`);
}

function parseEnabledTools(value: string | undefined): ToolName[] {
  if (!value || value.trim() === "") {
    return [...ALL_TOOL_NAMES];
  }
  const requested = value.split(",").map((item) => item.trim()).filter(Boolean);
  const unknown = requested.filter((item) => !ALL_TOOL_NAMES.includes(item as ToolName));
  if (unknown.length > 0) {
    throw new ConfigError(`ENABLED_TOOLS contains unknown tools: ${unknown.join(", ")}`);
  }
  return requested as ToolName[];
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === "") return fallback;
  if (["1", "true", "yes"].includes(value.toLowerCase())) return true;
  if (["0", "false", "no"].includes(value.toLowerCase())) return false;
  throw new ConfigError(`Expected a boolean value, received "${value}".`);
}

function parsePositiveInt(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new ConfigError(`${name} must be a positive integer.`);
  }
  return parsed;
}

function optional<K extends string>(key: K, value: string | undefined): Partial<Record<K, string>> {
  const trimmed = value?.trim();
  return trimmed ? ({ [key]: trimmed } as Partial<Record<K, string>>) : {};
}

function isLocalUrl(value: string): boolean {
  return value.startsWith("http://127.0.0.1") || value.startsWith("http://localhost");
}
