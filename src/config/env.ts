import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { LogLevel } from "../logging/logger.js";

export type TransportMode = "stdio" | "http";

export interface AppConfig {
  serverName: string;
  transport: TransportMode;
  logLevel: LogLevel;
  googleClientId?: string;
  googleClientSecret?: string;
  googleRedirectUri?: string;
  googleRefreshToken?: string;
  googleAccessToken?: string;
  googleTokenStorePath: string;
  tokenEncryptionKey?: string;
  localUserId: string;
  maxEmailBodyBytes: number;
  maxDocAppendBytes: number;
  requestTimeoutMs: number;
  httpHost: string;
  httpPort: number;
  publicBaseUrl?: string;
  mcpAuthToken?: string;
  allowMissingOAuth: boolean;
  enableSend: boolean;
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

export function isLoopbackHost(host: string): boolean {
  return host === "127.0.0.1" || host === "localhost";
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  overrides: Partial<AppConfig> = {},
): AppConfig {
  const transport = parseTransport(env.MCP_TRANSPORT ?? "stdio");
  const railway = isRailwayEnv(env);
  const vercel = isVercelEnv(env);
  const remoteHost = railway || vercel;
  const config: AppConfig = {
    serverName: env.MCP_SERVER_NAME?.trim() || "google-workspace-mcp",
    transport,
    logLevel: parseLogLevel(env.LOG_LEVEL ?? "info"),
    googleTokenStorePath: env.GOOGLE_TOKEN_STORE_PATH?.trim() || ".data/tokens.enc.json",
    localUserId: env.LOCAL_USER_ID?.trim() || "local-user",
    maxEmailBodyBytes: parsePositiveInt(env.MAX_EMAIL_BODY_BYTES, 100_000, "MAX_EMAIL_BODY_BYTES"),
    maxDocAppendBytes: parsePositiveInt(env.MAX_DOC_APPEND_BYTES, 100_000, "MAX_DOC_APPEND_BYTES"),
    requestTimeoutMs: parsePositiveInt(env.REQUEST_TIMEOUT_MS, 30_000, "REQUEST_TIMEOUT_MS"),
    httpHost:
      env.MCP_HOST?.trim() ||
      env.MCP_HTTP_HOST?.trim() ||
      (remoteHost ? "0.0.0.0" : "127.0.0.1"),
    httpPort: parsePositiveInt(env.PORT ?? env.MCP_PORT ?? env.MCP_HTTP_PORT, 3000, "PORT"),
    allowMissingOAuth: parseBoolean(env.MCP_ALLOW_MISSING_OAUTH, false),
    enableSend: parseBoolean(env.MCP_ENABLE_SEND, !vercel),
    ...optional("googleClientId", env.GOOGLE_CLIENT_ID ?? env.GOOGLE_OAUTH_CLIENT_ID),
    ...optional("googleClientSecret", env.GOOGLE_CLIENT_SECRET ?? env.GOOGLE_OAUTH_CLIENT_SECRET),
    ...optional("googleRedirectUri", env.GOOGLE_REDIRECT_URI ?? env.GOOGLE_OAUTH_REDIRECT_URI),
    ...optional("googleRefreshToken", env.GOOGLE_REFRESH_TOKEN),
    ...optional("googleAccessToken", env.GOOGLE_ACCESS_TOKEN),
    ...optional("tokenEncryptionKey", env.TOKEN_ENCRYPTION_KEY),
    ...optional("mcpAuthToken", env.MCP_AUTH_TOKEN),
    ...optional(
      "publicBaseUrl",
      env.MCP_PUBLIC_BASE_URL ?? railwayPublicBaseUrl(env) ?? vercelPublicBaseUrl(env),
    ),
    ...overrides,
  };

  validateConfig(config, env);
  return config;
}

export function validateConfig(config: AppConfig, env: NodeJS.ProcessEnv = process.env): void {
  const missing: string[] = [];
  const usesEnvRefreshToken = Boolean(config.googleRefreshToken);
  const vercel = isVercelEnv(env);
  const railway = isRailwayEnv(env);

  if (vercel && config.allowMissingOAuth) {
    throw new ConfigError("MCP_ALLOW_MISSING_OAUTH must be false on Vercel.");
  }

  if (!config.allowMissingOAuth) {
    if (!config.googleClientId) missing.push("GOOGLE_CLIENT_ID");
    if (!config.googleClientSecret) missing.push("GOOGLE_CLIENT_SECRET");
    if (!config.googleRedirectUri) missing.push("GOOGLE_REDIRECT_URI");
    if (!vercel && !usesEnvRefreshToken && !config.tokenEncryptionKey) {
      missing.push("TOKEN_ENCRYPTION_KEY");
    }
  }

  if (vercel) {
    if (!config.mcpAuthToken) missing.push("MCP_AUTH_TOKEN");
    if (!config.googleRefreshToken) missing.push("GOOGLE_REFRESH_TOKEN");
  }

  if (config.transport === "http") {
    const loopback = isLoopbackHost(config.httpHost) && !vercel && !railway;
    if (!loopback) {
      if (!config.mcpAuthToken) {
        missing.push("MCP_AUTH_TOKEN");
      }
      if (!config.publicBaseUrl && !railway && !vercel) {
        missing.push("MCP_PUBLIC_BASE_URL");
      } else if (config.publicBaseUrl && !config.publicBaseUrl.startsWith("https://")) {
        throw new ConfigError("MCP_PUBLIC_BASE_URL must use HTTPS for remote deployments.");
      }
    }
  }

  if (missing.length > 0) {
    throw new ConfigError(
      `Missing required configuration: ${[...new Set(missing)].join(", ")}. See .env.example.`,
    );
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
  throw new ConfigError("LOG_LEVEL must be debug, info, warn, or error.");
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

function isRailwayEnv(env: NodeJS.ProcessEnv): boolean {
  return Boolean(env.RAILWAY_ENVIRONMENT || env.RAILWAY_PUBLIC_DOMAIN || env.RAILWAY_PROJECT_ID);
}

export function isVercelEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.VERCEL === "1" || Boolean(env.VERCEL_URL?.trim());
}

function railwayPublicBaseUrl(env: NodeJS.ProcessEnv): string | undefined {
  const domain = env.RAILWAY_PUBLIC_DOMAIN?.trim();
  return domain ? `https://${domain}` : undefined;
}

function vercelPublicBaseUrl(env: NodeJS.ProcessEnv): string | undefined {
  const host = env.VERCEL_URL?.trim();
  if (!host) return undefined;
  return host.startsWith("https://") || host.startsWith("http://") ? host : `https://${host}`;
}
