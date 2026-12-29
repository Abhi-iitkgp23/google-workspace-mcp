import { describe, expect, it } from "vitest";
import { createMemoryApprovalService } from "../../src/approvals/approval-service.js";
import { canonicalAppendPayload, canonicalSendPayload, sha256Hex } from "../../src/crypto/canonical.js";
import { createMemoryOperationStore } from "../../src/idempotency/operation-store.js";
import { AppError, mapProviderError } from "../../src/observability/errors.js";
import { createLogger, redact } from "../../src/observability/logger.js";
import { assertAppendOnly, buildAppendBatch } from "../../src/providers/google-workspace-mcp/docs-mcp-client.js";
import { mapSendArgs } from "../../src/providers/google-workspace-mcp/gmail-mcp-client.js";
import { loadConfig, loadLocalEnv } from "../../src/config/env.js";
import { sampleAppend, sampleSend } from "../helpers.js";

describe("approvals and idempotency", () => {
  it("binds approval to the exact payload and consumes it once", () => {
    const approvals = createMemoryApprovalService();
    const hash = sha256Hex(canonicalSendPayload(sampleSend));
    const record = approvals.create({
      userId: "user-1",
      toolName: "gmail_send_email",
      payloadHash: hash,
      ttlSeconds: 60,
    });
    approvals.consume({
      approvalId: record.approvalId,
      userId: "user-1",
      toolName: "gmail_send_email",
      payloadHash: hash,
    });
    expect(() =>
      approvals.consume({
        approvalId: record.approvalId,
        userId: "user-1",
        toolName: "gmail_send_email",
        payloadHash: hash,
      }),
    ).toThrow(AppError);

    const changed = sha256Hex(canonicalSendPayload({ ...sampleSend, subject: "Changed" }));
    const second = approvals.create({
      userId: "user-1",
      toolName: "gmail_send_email",
      payloadHash: hash,
      ttlSeconds: 60,
    });
    expect(() =>
      approvals.consume({
        approvalId: second.approvalId,
        userId: "user-1",
        toolName: "gmail_send_email",
        payloadHash: changed,
      }),
    ).toThrow(/exact payload/);
  });

  it("does not dispatch twice for a succeeded idempotency key", () => {
    const store = createMemoryOperationStore();
    const hash = sha256Hex(canonicalAppendPayload(sampleAppend));
    const first = store.claimInProgress({
      userId: "user-1",
      toolName: "google_docs_append_text",
      idempotencyKey: sampleAppend.idempotency_key,
      payloadHash: hash,
      operationId: "op_1",
    });
    store.update({ ...first, state: "SUCCEEDED", resultJson: "{}", updatedAt: Date.now() });
    const replay = store.claimInProgress({
      userId: "user-1",
      toolName: "google_docs_append_text",
      idempotencyKey: sampleAppend.idempotency_key,
      payloadHash: hash,
      operationId: "op_2",
    });
    expect(replay.state).toBe("SUCCEEDED");
    expect(() =>
      store.claimInProgress({
        userId: "user-1",
        toolName: "google_docs_append_text",
        idempotencyKey: sampleAppend.idempotency_key,
        payloadHash: "different",
        operationId: "op_3",
      }),
    ).toThrow(/different payload/);
  });
});

describe("provider safety", () => {
  it("builds append-only insertText batches and rejects destructive requests", () => {
    const batch = buildAppendBatch({
      documentId: "doc-1",
      text: "\n\nHello",
      requiredRevisionId: "rev-1",
    });
    expect(batch).toMatchObject({
      documentId: "doc-1",
      writeControl: { requiredRevisionId: "rev-1" },
    });
    expect(() =>
      assertAppendOnly({
        documentId: "doc-1",
        requests: [{ deleteContentRange: { range: { startIndex: 1, endIndex: 2 } } }],
      }),
    ).toThrow(/insert text/);
  });

  it("maps public send fields without attachments or signatures", () => {
    expect(mapSendArgs(sampleSend)).toEqual({
      to: sampleSend.to,
      subject: sampleSend.subject,
      body: sampleSend.body_text,
    });
  });

  it("maps provider failures onto public error codes", () => {
    expect(mapProviderError(new Error("UserDeniedAction")).code).toBe("PERMISSION_DENIED");
    expect(mapProviderError(new Error("AdminPolicyBlock")).code).toBe("PERMISSION_DENIED");
    expect(mapProviderError(new Error("MissingRequiredClientCapability")).code).toBe(
      "CAPABILITY_UNAVAILABLE",
    );
    expect(mapProviderError(new Error("429 rate limit")).code).toBe("RATE_LIMITED");
    expect(mapProviderError(new Error("401 invalid_token")).code).toBe("AUTH_EXPIRED");
    expect(
      mapProviderError(
        new Error(
          "Gmail MCP API has not been used in project 318132674499 before or it is disabled.",
        ),
      ).code,
    ).toBe("CAPABILITY_UNAVAILABLE");
  });
});

describe("logging and config", () => {
  it("redacts tokens and message bodies", () => {
    expect(
      redact({
        accessToken: "ya29.secret",
        body_text: "hello",
        authorization: "Bearer abc",
        userId: "user-1",
      }),
    ).toEqual({
      accessToken: "[REDACTED]",
      body_text: "[REDACTED]",
      authorization: "[REDACTED]",
      userId: "user-1",
    });
  });

  it("writes structured logs through the provided sink", () => {
    const lines: string[] = [];
    const logger = createLogger({ level: "info", sink: (line) => lines.push(line) });
    logger.info("hello", { refreshToken: "secret", tool: "gmail_send_email" });
    expect(lines[0]).toContain("[REDACTED]");
    expect(lines[0]).not.toContain("secret");
  });

  it("fails fast when HTTP configuration is incomplete", () => {
    expect(() =>
      loadConfig({
        MCP_TRANSPORT: "http",
        MCP_ALLOW_MISSING_OAUTH: "true",
      }),
    ).toThrow(/MCP_PUBLIC_BASE_URL/);
  });

  it("does not require HTTP settings in stdio mode", () => {
    const config = loadConfig({
      MCP_TRANSPORT: "stdio",
      MCP_ALLOW_MISSING_OAUTH: "true",
    });
    expect(config.transport).toBe("stdio");
  });

  it("loads a missing .env file without throwing", () => {
    expect(() => loadLocalEnv(".data/missing-env-dir")).not.toThrow();
  });
});
