import { AppError } from "../../errors/appError.js";
import { TOOL_NAMES } from "../../types.js";
import { validateEmailInput } from "../../validation/email.js";
import type { ServerDeps } from "../deps.js";
import { executeTool } from "./execute.js";

export const SEND_DISABLED_MESSAGE =
  "Email send is disabled on this server. Use gmail_create_draft, or ask the operator to set MCP_ENABLE_SEND=true.";

export async function handleSendEmail(raw: unknown, deps: ServerDeps) {
  return executeTool(
    TOOL_NAMES.gmailSendEmail,
    deps,
    async () => {
      if (!deps.config.enableSend) {
        throw new AppError("SEND_DISABLED", SEND_DISABLED_MESSAGE);
      }
      const input = validateEmailInput(raw, deps.config);
      await deps.credentials.getGoogleCredentials(deps.principal);
      const result = await deps.gmail.sendEmail(input, deps.principal);
      return {
        messageId: result.messageId,
        ...(result.threadId ? { threadId: result.threadId } : {}),
        status: "sent",
      };
    },
    deps.config.enableSend ? "gmail.users.messages.send" : undefined,
  );
}
