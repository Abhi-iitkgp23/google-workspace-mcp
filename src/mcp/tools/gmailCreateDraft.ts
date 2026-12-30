import { TOOL_NAMES } from "../../types.js";
import { validateEmailInput } from "../../validation/email.js";
import type { ServerDeps } from "../deps.js";
import { executeTool } from "./execute.js";

export async function handleCreateDraft(raw: unknown, deps: ServerDeps) {
  return executeTool(TOOL_NAMES.gmailCreateDraft, deps, async () => {
    const input = validateEmailInput(raw, deps.config);
    await deps.credentials.getGoogleCredentials(deps.principal);
    const result = await deps.gmail.createDraft(input, deps.principal);
    return {
      draftId: result.draftId,
      ...(result.threadId ? { threadId: result.threadId } : {}),
      to: input.to,
      cc: input.cc ?? [],
      bcc: input.bcc ?? [],
      subject: input.subject,
      status: "draft_created",
    };
  }, "gmail.users.drafts.create");
}
