import { McpServer } from "@modelcontextprotocol/server";
import { SERVER_VERSION, TOOL_NAMES } from "../types.js";
import { appendDocumentSchema } from "../validation/document.js";
import { emailInputSchema } from "../validation/email.js";
import type { ServerDeps } from "./deps.js";
import { handleCreateDraft } from "./tools/gmailCreateDraft.js";
import { handleSendEmail } from "./tools/gmailSendEmail.js";
import { handleAppendContent } from "./tools/googleDocsAppendContent.js";

export function createServer(deps: ServerDeps): McpServer {
  const server = new McpServer(
    {
      name: deps.config.serverName,
      version: SERVER_VERSION,
    },
    {
      capabilities: { tools: {} },
    },
  );
  registerTools(server, deps);
  return server;
}

export function registerTools(server: McpServer, deps: ServerDeps): void {
  server.registerTool(
    TOOL_NAMES.gmailCreateDraft,
    {
      title: "Create Gmail draft",
      description:
        "Create a Gmail draft for the authenticated Google account. This does not send the email.",
      inputSchema: emailInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (args) => handleCreateDraft(args, deps),
  );

  server.registerTool(
    TOOL_NAMES.gmailSendEmail,
    {
      title: "Send Gmail email",
      description: sendEmailDescription(deps.config.enableSend),
      inputSchema: emailInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (args) => handleSendEmail(args, deps),
  );

  server.registerTool(
    TOOL_NAMES.googleDocsAppendContent,
    {
      title: "Append content to a Google Doc",
      description:
        "Append content to the end of an existing Google Doc that the authenticated Google account is allowed to edit. Existing document content is not replaced. If tabId is omitted, content is appended to the first/default tab.",
      inputSchema: appendDocumentSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (args) => handleAppendContent(args, deps),
  );
}

export function sendEmailDescription(enableSend: boolean): string {
  const base =
    "Send an email through the authenticated Google account. This causes an external side effect and sends immediately. The MCP host should confirm high-impact sends with the user before invoking this tool.";
  if (enableSend) {
    return base;
  }
  return `${base} Send is disabled on the public demo.`;
}
