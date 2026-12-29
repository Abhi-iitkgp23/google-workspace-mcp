import type { McpServer, RequestStateCodec } from "@modelcontextprotocol/server";
import { TOOL_NAMES } from "../types/contracts.js";
import { appendTextSchema } from "../validation/document.js";
import {
  connectionStatusSchema,
  createDraftSchema,
  sendEmailSchema,
} from "../validation/email.js";
import { handleConnectionStatus } from "../tools/connection-status.js";
import { handleCreateDraft } from "../tools/gmail-create-draft.js";
import { handleAppendText, handleSendEmail, type WriteFlowState } from "../tools/write-flow.js";
import type { ServerDeps } from "./deps.js";

export function registerTools(
  server: McpServer,
  deps: ServerDeps,
  codec: RequestStateCodec<WriteFlowState>,
): void {
  const enabled = new Set(deps.config.enabledTools);

  if (enabled.has(TOOL_NAMES.gmailCreateDraft)) {
    server.registerTool(
      TOOL_NAMES.gmailCreateDraft,
      {
        title: "Create Gmail draft",
        description:
          "Create a Gmail draft in the authenticated user's account. This never sends the message.",
        inputSchema: createDraftSchema,
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      async (args) => handleCreateDraft(args, deps),
    );
  }

  if (enabled.has(TOOL_NAMES.gmailSendEmail)) {
    server.registerTool(
      TOOL_NAMES.gmailSendEmail,
      {
        title: "Send Gmail email",
        description:
          "Send an email from the authenticated user's Gmail account after payload-bound user approval.",
        inputSchema: sendEmailSchema,
        annotations: {
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: false,
          openWorldHint: true,
        },
      },
      async (args, ctx) => handleSendEmail(args, ctx, deps, codec, server),
    );
  }

  if (enabled.has(TOOL_NAMES.googleDocsAppendText)) {
    server.registerTool(
      TOOL_NAMES.googleDocsAppendText,
      {
        title: "Append text to a Google Doc",
        description:
          "Append plain text to the end of an existing Google Doc without replacing or deleting existing content. Requires approval.",
        inputSchema: appendTextSchema,
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: true,
        },
      },
      async (args, ctx) => handleAppendText(args, ctx, deps, codec, server),
    );
  }

  if (enabled.has(TOOL_NAMES.connectionStatus)) {
    server.registerTool(
      TOOL_NAMES.connectionStatus,
      {
        title: "Google Workspace connection status",
        description:
          "Report whether Gmail and Docs are connected and which public tools are enabled. Never returns tokens.",
        inputSchema: connectionStatusSchema,
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      async (args) => handleConnectionStatus(args, deps),
    );
  }
}
