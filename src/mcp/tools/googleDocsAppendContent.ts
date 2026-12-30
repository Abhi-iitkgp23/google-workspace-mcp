import { TOOL_NAMES } from "../../types.js";
import { validateAppendDocumentInput } from "../../validation/document.js";
import type { ServerDeps } from "../deps.js";
import { executeTool } from "./execute.js";

export async function handleAppendContent(raw: unknown, deps: ServerDeps) {
  return executeTool(
    TOOL_NAMES.googleDocsAppendContent,
    deps,
    async () => {
      const input = validateAppendDocumentInput(raw, deps.config);
      await deps.credentials.getGoogleCredentials(deps.principal);
      const result = await deps.docs.appendContent(input, deps.principal);
      return {
        documentId: result.documentId,
        charactersAppended: result.charactersAppended,
        ...(result.revisionId ? { revisionId: result.revisionId } : {}),
        status: "appended",
      };
    },
    "docs.documents.batchUpdate",
  );
}
