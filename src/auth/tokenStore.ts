import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { GoogleCredentials } from "../types.js";

export interface TokenStore {
  get(principal: string): Promise<GoogleCredentials | undefined>;
  put(credentials: GoogleCredentials): Promise<void>;
  delete(principal: string): Promise<void>;
}

interface EncryptedFile {
  version: 1;
  records: Record<string, string>;
}

export function createEncryptedFileTokenStore(options: {
  path: string;
  encryptionKey: string;
}): TokenStore {
  const key = deriveKey(options.encryptionKey);

  const readAll = (): EncryptedFile => {
    if (!existsSync(options.path)) {
      return { version: 1, records: {} };
    }
    return JSON.parse(readFileSync(options.path, "utf8")) as EncryptedFile;
  };

  const writeAll = (file: EncryptedFile) => {
    mkdirSync(dirname(options.path), { recursive: true });
    writeFileSync(options.path, JSON.stringify(file), { mode: 0o600 });
  };

  return {
    async get(principal) {
      const encrypted = readAll().records[principal];
      if (!encrypted) return undefined;
      return normalizeCredentials(JSON.parse(decrypt(encrypted, key)), principal);
    },
    async put(credentials) {
      if (!credentials.principal) {
        throw new Error("Cannot store Google credentials without a principal.");
      }
      const file = readAll();
      file.records[credentials.principal] = encrypt(JSON.stringify(credentials), key);
      writeAll(file);
    },
    async delete(principal) {
      const file = readAll();
      delete file.records[principal];
      writeAll(file);
    },
  };
}

export function createMemoryTokenStore(seed: GoogleCredentials[] = []): TokenStore {
  const records = new Map(seed.map((item) => [item.principal, { ...item }]));
  return {
    async get(principal) {
      const value = records.get(principal);
      return value ? normalizeCredentials(value, principal) : undefined;
    },
    async put(credentials) {
      records.set(credentials.principal, { ...credentials, scopes: [...credentials.scopes] });
    },
    async delete(principal) {
      records.delete(principal);
    },
  };
}

export class RefreshTokenRotationError extends Error {
  constructor() {
    super(
      "Google issued a new refresh token that cannot be persisted from environment storage. Re-export GOOGLE_REFRESH_TOKEN.",
    );
    this.name = "RefreshTokenRotationError";
  }
}

export function createEnvTokenStore(options: {
  principal: string;
  refreshToken: string;
  accessToken?: string;
  scopes: string[];
}): TokenStore {
  const memory = createMemoryTokenStore([
    {
      principal: options.principal,
      accessToken: options.accessToken ?? "",
      refreshToken: options.refreshToken,
      scopes: [...options.scopes],
      tokenType: "Bearer",
    },
  ]);
  return {
    get: (principal) => memory.get(principal),
    async put(credentials) {
      if (credentials.refreshToken && credentials.refreshToken !== options.refreshToken) {
        throw new RefreshTokenRotationError();
      }
      await memory.put({
        ...credentials,
        refreshToken: options.refreshToken,
      });
    },
    delete: (principal) => memory.delete(principal),
  };
}

export function deriveKey(secret: string): Buffer {
  if (/^[0-9a-fA-F]{64}$/.test(secret)) {
    return Buffer.from(secret, "hex");
  }
  const asBase64 = Buffer.from(secret, "base64");
  if (asBase64.length === 32) {
    return asBase64;
  }
  return scryptSync(secret, "google-workspace-mcp-token-store", 32);
}

function normalizeCredentials(value: unknown, principal: string): GoogleCredentials {
  const record = value as GoogleCredentials & { userId?: string };
  return {
    ...record,
    principal: record.principal || record.userId || principal,
    scopes: [...(record.scopes ?? [])],
  };
}

function encrypt(plaintext: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64");
}

function decrypt(payload: string, key: Buffer): string {
  const buffer = Buffer.from(payload, "base64");
  const iv = buffer.subarray(0, 12);
  const tag = buffer.subarray(12, 28);
  const encrypted = buffer.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}
