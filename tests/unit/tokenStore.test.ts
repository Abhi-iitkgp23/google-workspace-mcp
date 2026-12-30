import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  RefreshTokenRotationError,
  createEncryptedFileTokenStore,
  createEnvTokenStore,
  createMemoryTokenStore,
} from "../../src/auth/tokenStore.js";
import { connectedCredentials } from "../helpers.js";

describe("token store", () => {
  it("round-trips encrypted credentials", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mcp-tokens-"));
    const store = createEncryptedFileTokenStore({
      path: join(dir, "tokens.enc.json"),
      encryptionKey: "a".repeat(64),
    });
    await store.put(connectedCredentials("user-1"));
    await expect(store.get("user-1")).resolves.toMatchObject({
      principal: "user-1",
      accessToken: "ya29.test-token",
    });
  });

  it("fills principal from the lookup key for legacy records", async () => {
    const legacy = { ...connectedCredentials("user-1"), principal: "" };
    const store = createMemoryTokenStore();
    await store.put({ ...legacy, principal: "user-1" });
    const loaded = await store.get("user-1");
    expect(loaded?.principal).toBe("user-1");
  });

  it("loads Railway credentials from a refresh token", async () => {
    const store = createEnvTokenStore({
      principal: "local-user",
      refreshToken: "refresh-token",
      scopes: connectedCredentials().scopes,
    });
    await expect(store.get("local-user")).resolves.toMatchObject({
      principal: "local-user",
      refreshToken: "refresh-token",
    });
    await store.put({
      ...connectedCredentials("local-user"),
      accessToken: "ya29.refreshed",
    });
    await expect(store.get("local-user")).resolves.toMatchObject({
      accessToken: "ya29.refreshed",
    });
  });

  it("rejects a rotated refresh token from environment storage", async () => {
    const store = createEnvTokenStore({
      principal: "local-user",
      refreshToken: "refresh-token",
      scopes: connectedCredentials().scopes,
    });
    await expect(
      store.put({
        ...connectedCredentials("local-user"),
        refreshToken: "rotated-refresh-token",
      }),
    ).rejects.toBeInstanceOf(RefreshTokenRotationError);
    await expect(store.get("local-user")).resolves.toMatchObject({
      refreshToken: "refresh-token",
    });
  });
});
