import {
  CLIENT_CAPABILITIES_META_KEY,
  acceptedContent,
  inputRequired,
  inputResponse,
  type InputRequiredResult,
  type McpServer,
} from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import type { ApprovalService } from "../approvals/approval-service.js";
import { AppError } from "../observability/errors.js";

export const approvalSchema = z.object({
  confirm: z.boolean().meta({ title: "Approve this exact action" }),
});

export const googleApprovalSchema = z.object({
  approval_choice: z.string().meta({ title: "Google Workspace approval choice" }),
});

export function hostSupportsFormElicitation(
  ctx: {
    mcpReq?: { envelope?: Record<string, unknown> };
  },
  server?: McpServer,
): boolean {
  const envelopeCaps = ctx.mcpReq?.envelope?.[CLIENT_CAPABILITIES_META_KEY] as
    | { elicitation?: unknown }
    | undefined;
  if (envelopeCaps?.elicitation !== undefined) {
    return true;
  }
  const legacy = server?.server.getClientCapabilities()?.elicitation;
  return legacy !== undefined;
}

export function readApprovalDecision(ctx: {
  mcpReq: { inputResponses?: Record<string, unknown> };
}): "missing" | "accepted" | "denied" {
  const view = inputResponse(ctx.mcpReq.inputResponses, "approval");
  if (view.kind === "elicit" && view.action !== "accept") {
    return "denied";
  }
  const accepted = acceptedContent(ctx.mcpReq.inputResponses, "approval", approvalSchema);
  if (accepted?.confirm === true) {
    return "accepted";
  }
  if (accepted?.confirm === false) {
    return "denied";
  }
  return "missing";
}

export function requestApproval(message: string): InputRequiredResult {
  return inputRequired({
    inputRequests: {
      approval: inputRequired.elicit({
        message,
        requestedSchema: approvalSchema,
      }),
    },
  });
}

export function requestGoogleApproval(message: string): InputRequiredResult {
  return inputRequired({
    inputRequests: {
      approval_choice: inputRequired.elicit({
        message,
        requestedSchema: {
          type: "object",
          properties: {
            approval_choice: {
              type: "string",
              title: "Google Workspace approval",
              enum: ["ALLOW_ONCE", "DENY_ONCE"],
            },
          },
          required: ["approval_choice"],
        },
      }),
    },
  });
}

export function readGoogleApproval(ctx: {
  mcpReq: { inputResponses?: Record<string, unknown> };
}): string | undefined {
  const view = inputResponse(ctx.mcpReq.inputResponses, "approval_choice");
  if (view.kind === "elicit" && view.action !== "accept") {
    throw new AppError(
      "PERMISSION_DENIED",
      "The user denied the Google Workspace confirmation. Stop and do not retry with another write tool.",
    );
  }
  const accepted = acceptedContent(
    ctx.mcpReq.inputResponses,
    "approval_choice",
    googleApprovalSchema,
  );
  return accepted?.approval_choice;
}

export function persistApproval(
  service: ApprovalService,
  input: { userId: string; toolName: string; payloadHash: string; ttlSeconds: number },
) {
  return service.create(input);
}
