import type { ResultEnvelope } from "../types/contracts.js";
import { toToolResult } from "../observability/errors.js";

export function toolResult(envelope: ResultEnvelope) {
  return toToolResult(envelope);
}
