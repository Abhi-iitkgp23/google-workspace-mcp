import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { AppError } from "../observability/errors.js";

export interface ApprovalRecord {
  approvalId: string;
  userId: string;
  toolName: string;
  payloadHash: string;
  expiresAt: number;
  consumed: boolean;
  createdAt: number;
}

export interface ApprovalService {
  create(input: {
    userId: string;
    toolName: string;
    payloadHash: string;
    ttlSeconds: number;
  }): ApprovalRecord;
  get(approvalId: string): ApprovalRecord | undefined;
  consume(input: {
    approvalId: string;
    userId: string;
    toolName: string;
    payloadHash: string;
  }): ApprovalRecord;
}

export function createSqliteApprovalService(databasePath: string): ApprovalService {
  mkdirSync(dirname(databasePath), { recursive: true });
  const db = new DatabaseSync(databasePath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS approvals (
      approval_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      payload_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      consumed INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);
  const insertStmt = db.prepare(`
    INSERT INTO approvals (
      approval_id, user_id, tool_name, payload_hash, expires_at, consumed, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const selectStmt = db.prepare(`SELECT * FROM approvals WHERE approval_id = ?`);
  const consumeStmt = db.prepare(
    `UPDATE approvals SET consumed = 1 WHERE approval_id = ? AND consumed = 0`,
  );

  return {
    create(input) {
      const record: ApprovalRecord = {
        approvalId: `apr_${crypto.randomUUID().replaceAll("-", "")}`,
        userId: input.userId,
        toolName: input.toolName,
        payloadHash: input.payloadHash,
        expiresAt: Date.now() + input.ttlSeconds * 1000,
        consumed: false,
        createdAt: Date.now(),
      };
      insertStmt.run(
        record.approvalId,
        record.userId,
        record.toolName,
        record.payloadHash,
        record.expiresAt,
        0,
        record.createdAt,
      );
      return record;
    },
    get(approvalId) {
      return mapApproval(selectStmt.get(approvalId));
    },
    consume(input) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const record = mapApproval(selectStmt.get(input.approvalId));
        assertConsumable(record, input);
        consumeStmt.run(input.approvalId);
        db.exec("COMMIT");
        return { ...record!, consumed: true };
      } catch (error) {
        try {
          db.exec("ROLLBACK");
        } catch {
          // ignore
        }
        throw error;
      }
    },
  };
}

export function createMemoryApprovalService(): ApprovalService {
  const records = new Map<string, ApprovalRecord>();
  return {
    create(input) {
      const record: ApprovalRecord = {
        approvalId: `apr_${crypto.randomUUID().replaceAll("-", "")}`,
        userId: input.userId,
        toolName: input.toolName,
        payloadHash: input.payloadHash,
        expiresAt: Date.now() + input.ttlSeconds * 1000,
        consumed: false,
        createdAt: Date.now(),
      };
      records.set(record.approvalId, record);
      return { ...record };
    },
    get(approvalId) {
      const record = records.get(approvalId);
      return record ? { ...record } : undefined;
    },
    consume(input) {
      const record = records.get(input.approvalId);
      assertConsumable(record, input);
      record!.consumed = true;
      return { ...record! };
    },
  };
}

function assertConsumable(
  record: ApprovalRecord | undefined,
  input: { userId: string; toolName: string; payloadHash: string },
): asserts record is ApprovalRecord {
  if (!record) {
    throw new AppError("APPROVAL_REQUIRED", "User approval is required for this exact payload.");
  }
  if (record.consumed) {
    throw new AppError("APPROVAL_EXPIRED", "This approval has already been used.");
  }
  if (record.expiresAt < Date.now()) {
    throw new AppError("APPROVAL_EXPIRED", "The approval expired. Request a new approval.");
  }
  if (
    record.userId !== input.userId ||
    record.toolName !== input.toolName ||
    record.payloadHash !== input.payloadHash
  ) {
    throw new AppError(
      "APPROVAL_EXPIRED",
      "The approval is not valid for this exact payload. Request a new approval.",
    );
  }
}

function mapApproval(row: unknown): ApprovalRecord | undefined {
  if (!row || typeof row !== "object") return undefined;
  const value = row as Record<string, unknown>;
  return {
    approvalId: String(value.approval_id),
    userId: String(value.user_id),
    toolName: String(value.tool_name),
    payloadHash: String(value.payload_hash),
    expiresAt: Number(value.expires_at),
    consumed: Number(value.consumed) === 1,
    createdAt: Number(value.created_at),
  };
}
