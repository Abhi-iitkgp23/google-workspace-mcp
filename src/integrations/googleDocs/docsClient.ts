import type { docs_v1 } from "googleapis";
import { AppError } from "../../errors/appError.js";
import { mapGoogleError } from "../../errors/googleErrorMapper.js";
import type {
  AppendDocumentInput,
  AppendDocumentResult,
  GoogleDocsService,
} from "../../types.js";

export interface DocsApi {
  batchUpdate(input: {
    documentId: string;
    requestBody: docs_v1.Schema$BatchUpdateDocumentRequest;
  }): Promise<docs_v1.Schema$BatchUpdateDocumentResponse>;
}

export function buildAppendRequest(input: AppendDocumentInput): {
  text: string;
  requestBody: docs_v1.Schema$BatchUpdateDocumentRequest;
} {
  const text = resolveAppendText(input);
  return {
    text,
    requestBody: {
      requests: [
        {
          insertText: {
            text,
            endOfSegmentLocation: input.tabId ? { tabId: input.tabId } : {},
          },
        },
      ],
    },
  };
}

export function resolveAppendText(input: AppendDocumentInput): string {
  if (input.ensureLeadingNewline && !input.content.startsWith("\n")) {
    return `\n${input.content}`;
  }
  return input.content;
}

export function countCharacters(value: string): number {
  return [...value].length;
}

export function createGoogleDocsService(options: {
  getDocsApi: (principal?: string) => Promise<DocsApi>;
}): GoogleDocsService {
  return {
    async appendContent(input, principal) {
      const built = buildAppendRequest(input);
      try {
        const api = await options.getDocsApi(principal);
        const response = await api.batchUpdate({
          documentId: input.documentId,
          requestBody: built.requestBody,
        });
        const revisionId = response.writeControl?.requiredRevisionId ?? undefined;
        return {
          documentId: response.documentId ?? input.documentId,
          charactersAppended: countCharacters(built.text),
          ...(revisionId ? { revisionId } : {}),
        } satisfies AppendDocumentResult;
      } catch (error) {
        throw mapGoogleError(error, "docs_append");
      }
    },
  };
}

export function createGoogleDocsApi(docs: docs_v1.Docs): DocsApi {
  return {
    async batchUpdate({ documentId, requestBody }) {
      const response = await docs.documents.batchUpdate({
        documentId,
        requestBody,
      });
      return response.data;
    },
  };
}

export function requireDocumentId(documentId: string): string {
  const trimmed = documentId.trim();
  if (!trimmed) {
    throw new AppError("INVALID_INPUT", "documentId must not be empty.");
  }
  return trimmed;
}
