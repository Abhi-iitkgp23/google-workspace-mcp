import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { AppError } from "../observability/errors.js";

export type OperationState =
  | "RECEIVED"
  | "AWAITING_APPROVAL"
  | "IN_PROGRESS"
  | "SUCCEEDED"
  | "FAILED"
  | "UNKNOWN";

export interface OperationRecord {
  operationId: string;
  userId: string;
  toolName: string;
  idempotencyKey: string;
  payloadHash: string;
  state: OperationState;
  providerRequestId?: string;
  resultJson?: string;
  createdAt: number;
  updatedAt: number;
}

export interface OperationStore {
  get(userId: string, toolName: string, idempotencyKey: string): OperationRecord | undefined;
  getById(operationId: string): OperationRecord | undefined;
  insert(record: OperationRecord): void;
  update(record: OperationRecord): void;
  claimInProgress(input: {
    userId: string;
    toolName: string;
    idempotencyKey: string;
    payloadHash: string;
    operationId: string;
  }): OperationRecord;
}

export function createSqliteOperationStore(databasePath: string): OperationStore {
  mkdirSync(dirname(databasePath), { recursive: true });
  const db = new DatabaseSync(databasePath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS operations (
      operation_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      payload_hash TEXT NOT NULL,
      state TEXT NOT NULL,
      provider_request_id TEXT,
      result_json TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE (user_id, tool_name, idempotency_key)
    );
  `);

  const selectByKey = db.prepare(
    `SELECT * FROM operations WHERE user_id = ? AND tool_name = ? AND idempotency_key = ?`,
  );
  const selectById = db.prepare(`SELECT * FROM operations WHERE operation_id = ?`);
  const insertStmt = db.prepare(`
    INSERT INTO operations (
      operation_id, user_id, tool_name, idempotency_key, payload_hash, state,
      provider_request_id, result_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const updateStmt = db.prepare(`
    UPDATE operations SET
      state = ?, provider_request_id = ?, result_json = ?, updated_at = ?
    WHERE operation_id = ?
  `);

  return {
    get(userId, toolName, idempotencyKey) {
      return mapRow(selectByKey.get(userId, toolName, idempotencyKey));
    },
    getById(operationId) {
      return mapRow(selectById.get(operationId));
    },
    insert(record) {
      insertStmt.run(
        record.operationId,
        record.userId,
        record.toolName,
        record.idempotencyKey,
        record.payloadHash,
        record.state,
        record.providerRequestId ?? null,
        record.resultJson ?? null,
        record.createdAt,
        record.updatedAt,
      );
    },
    update(record) {
      updateStmt.run(
        record.state,
        record.providerRequestId ?? null,
        record.resultJson ?? null,
        record.updatedAt,
        record.operationId,
      );
    },
    claimInProgress(input) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const existing = mapRow(
          selectByKey.get(input.userId, input.toolName, input.idempotencyKey),
        );
        const now = Date.now();
        if (!existing) {
          const record: OperationRecord = {
            operationId: input.operationId,
            userId: input.userId,
            toolName: input.toolName,
            idempotencyKey: input.idempotencyKey,
            payloadHash: input.payloadHash,
            state: "IN_PROGRESS",
            createdAt: now,
            updatedAt: now,
          };
          insertStmt.run(
            record.operationId,
            record.userId,
            record.toolName,
            record.idempotencyKey,
            record.payloadHash,
            record.state,
            null,
            null,
            record.createdAt,
            record.updatedAt,
          );
          db.exec("COMMIT");
          return record;
        }
        assertReplayable(existing, input.payloadHash);
        if (existing.state === "SUCCEEDED" || existing.state === "UNKNOWN") {
          db.exec("COMMIT");
          return existing;
        }
        if (existing.state === "IN_PROGRESS") {
          db.exec("COMMIT");
          throw new AppError(
            "DUPLICATE_OPERATION",
            "This idempotency key is already in progress.",
          );
        }
        existing.state = "IN_PROGRESS";
        existing.updatedAt = now;
        updateStmt.run(
          existing.state,
          existing.providerRequestId ?? null,
          existing.resultJson ?? null,
          existing.updatedAt,
          existing.operationId,
        );
        db.exec("COMMIT");
        return existing;
      } catch (error) {
        try {
          db.exec("ROLLBACK");
        } catch {
          // Transaction may already be closed.
        }
        throw error;
      }
    },
  };
}

export function createMemoryOperationStore(): OperationStore {
  const byKey = new Map<string, OperationRecord>();
  const byId = new Map<string, OperationRecord>();
  const keyOf = (userId: string, toolName: string, idempotencyKey: string) =>
    `${userId}\0${toolName}\0${idempotencyKey}`;

  return {
    get(userId, toolName, idempotencyKey) {
      return clone(byKey.get(keyOf(userId, toolName, idempotencyKey)));
    },
    getById(operationId) {
      return clone(byId.get(operationId));
    },
    insert(record) {
      const stored = clone(record)!;
      byKey.set(keyOf(record.userId, record.toolName, record.idempotencyKey), stored);
      byId.set(record.operationId, stored);
    },
    update(record) {
      const stored = clone(record)!;
      byKey.set(keyOf(record.userId, record.toolName, record.idempotencyKey), stored);
      byId.set(record.operationId, stored);
    },
    claimInProgress(input) {
      const existing = this.get(input.userId, input.toolName, input.idempotencyKey);
      const now = Date.now();
      if (!existing) {
        const record: OperationRecord = {
          ...input,
          state: "IN_PROGRESS",
          createdAt: now,
          updatedAt: now,
        };
        this.insert(record);
        return record;
      }
      assertReplayable(existing, input.payloadHash);
      if (existing.state === "SUCCEEDED" || existing.state === "UNKNOWN") {
        return existing;
      }
      if (existing.state === "IN_PROGRESS") {
        throw new AppError("DUPLICATE_OPERATION", "This idempotency key is already in progress.");
      }
      existing.state = "IN_PROGRESS";
      existing.updatedAt = now;
      this.update(existing);
      return existing;
    },
  };
}

export function replayOrThrow(record: OperationRecord, payloadHash: string): OperationRecord {
  assertReplayable(record, payloadHash);
  if (record.state === "IN_PROGRESS") {
    throw new AppError("DUPLICATE_OPERATION", "This idempotency key is already in progress.");
  }
  if (record.state === "UNKNOWN") {
    throw new AppError(
      "UNKNOWN_OUTCOME",
      "The previous attempt has an unknown outcome. Do not retry automatically.",
    );
  }
  return record;
}

function assertReplayable(record: OperationRecord, payloadHash: string): void {
  if (record.payloadHash !== payloadHash) {
    throw new AppError(
      "DUPLICATE_OPERATION",
      "This idempotency key was already used with a different payload.",
    );
  }
}

function mapRow(row: unknown): OperationRecord | undefined {
  if (!row || typeof row !== "object") return undefined;
  const value = row as Record<string, unknown>;
  return {
    operationId: String(value.operation_id),
    userId: String(value.user_id),
    toolName: String(value.tool_name),
    idempotencyKey: String(value.idempotency_key),
    payloadHash: String(value.payload_hash),
    state: value.state as OperationState,
    providerRequestId: value.provider_request_id ? String(value.provider_request_id) : undefined,
    resultJson: value.result_json ? String(value.result_json) : undefined,
    createdAt: Number(value.created_at),
    updatedAt: Number(value.updated_at),
  };
}

function clone(record: OperationRecord | undefined): OperationRecord | undefined {
  return record ? { ...record } : undefined;
}

export function sqlitePathFromUrl(url: string): string {
  return url.startsWith("sqlite:") ? url.slice("sqlite:".length) : url;
}
