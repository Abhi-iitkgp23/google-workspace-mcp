import type { CreateDraftInput, SendEmailInput } from "../types/contracts.js";

export interface CreateDraftResult {
  draftId: string;
  threadId?: string;
  url?: string;
  sender?: string;
}

export interface SendEmailResult {
  messageId: string;
  threadId?: string;
  sender?: string;
  timestamp?: string;
  url?: string;
}

export interface UpstreamInputRequired {
  kind: "input_required";
  requestState: string;
  inputRequests: Record<string, unknown>;
  message?: string;
}

export type ProviderOutcome<T> = { kind: "complete"; value: T } | UpstreamInputRequired;

export interface ProviderCallContext {
  userId: string;
  accessToken: string;
  timeoutMs: number;
  requestState?: string;
  inputResponses?: Record<string, unknown>;
}

export interface GmailProvider {
  createDraft(
    input: CreateDraftInput,
    context: ProviderCallContext,
  ): Promise<ProviderOutcome<CreateDraftResult>>;
  sendEmail(
    input: SendEmailInput,
    context: ProviderCallContext,
  ): Promise<ProviderOutcome<SendEmailResult>>;
}
