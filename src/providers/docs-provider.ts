import type { ProviderCallContext, ProviderOutcome } from "./gmail-provider.js";

export interface ReadDocumentInput {
  documentId: string;
  tabId?: string;
}

export interface ReadDocumentResult {
  documentId: string;
  title?: string;
  revisionId?: string;
  tabIds: string[];
}

export interface AppendTextProviderInput {
  documentId: string;
  text: string;
  tabId?: string;
  requiredRevisionId?: string;
}

export interface AppendTextResult {
  documentId: string;
  revisionId?: string;
}

export interface DocsProvider {
  readDocument(
    input: ReadDocumentInput,
    context: ProviderCallContext,
  ): Promise<ProviderOutcome<ReadDocumentResult>>;
  appendText(
    input: AppendTextProviderInput,
    context: ProviderCallContext,
  ): Promise<ProviderOutcome<AppendTextResult>>;
}
