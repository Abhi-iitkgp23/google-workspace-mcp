import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname } from "node:path";
import type { GoogleCredentialSet } from "../types/contracts.js";
import { AppError } from "../observability/errors.js";

export interface TokenStore {
  get(userId: string): Promise<GoogleCredentialSet | undefined>;
  put(credentials: GoogleCredentialSet): Promise<void>;
  delete(userId: string): Promise<void>;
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
    async get(userId) {
      const encrypted = readAll().records[userId];
      if (!encrypted) return undefined;
      return JSON.parse(decrypt(encrypted, key)) as GoogleCredentialSet;
    },
    async put(credentials) {
      const file = readAll();
      file.records[credentials.userId] = encrypt(JSON.stringify(credentials), key);
      writeAll(file);
    },
    async delete(userId) {
      const file = readAll();
      delete file.records[userId];
      writeAll(file);
    },
  };
}

export function createMemoryTokenStore(
  seed: GoogleCredentialSet[] = [],
): TokenStore {
  const records = new Map(seed.map((item) => [item.userId, { ...item }]));
  return {
    async get(userId) {
      const value = records.get(userId);
      return value ? { ...value, scopes: [...value.scopes] } : undefined;
    },
    async put(credentials) {
      records.set(credentials.userId, { ...credentials, scopes: [...credentials.scopes] });
    },
    async delete(userId) {
      records.delete(userId);
    },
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
  return scryptSync(secret, "google-workspace-actions-token-store", 32);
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

export async function requireCredentials(
  store: TokenStore,
  userId: string,
): Promise<GoogleCredentialSet> {
  const credentials = await store.get(userId);
  if (!credentials) {
    throw new AppError(
      "AUTH_REQUIRED",
      "No Google account is connected for this user. Run the Google consent flow first.",
    );
  }
  return credentials;
}
