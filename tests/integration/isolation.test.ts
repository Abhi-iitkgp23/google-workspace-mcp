import { describe, expect, it } from "vitest";
import { createMemoryTokenStore } from "../../src/auth/token-store.js";
import { createMemoryOperationStore } from "../../src/idempotency/operation-store.js";
import { connectedCredentials } from "../helpers.js";

describe("per-user isolation", () => {
  it("does not return another user's Google credentials or operations", async () => {
    const tokens = createMemoryTokenStore([
      connectedCredentials("user-a"),
      { ...connectedCredentials("user-b"), accessToken: "ya29.user-b", email: "b@example.com" },
    ]);
    expect((await tokens.get("user-a"))?.email).toBe("tester@example.com");
    expect((await tokens.get("user-b"))?.accessToken).toBe("ya29.user-b");

    const store = createMemoryOperationStore();
    store.claimInProgress({
      userId: "user-a",
      toolName: "gmail_send_email",
      idempotencyKey: "shared-key",
      payloadHash: "hash-a",
      operationId: "op_a",
    });
    expect(store.get("user-b", "gmail_send_email", "shared-key")).toBeUndefined();
  });
});
