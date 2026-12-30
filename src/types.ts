export const SERVER_NAME = "google-workspace-mcp";
export const SERVER_VERSION = "0.1.0";

export const TOOL_NAMES = {
  gmailCreateDraft: "gmail_create_draft",
  gmailSendEmail: "gmail_send_email",
  googleDocsAppendContent: "google_docs_append_content",
} as const;

export type ToolName = (typeof TOOL_NAMES)[keyof typeof TOOL_NAMES];

export const ALL_TOOL_NAMES: ToolName[] = [
  TOOL_NAMES.gmailCreateDraft,
  TOOL_NAMES.gmailSendEmail,
  TOOL_NAMES.googleDocsAppendContent,
];

export const ERROR_CODES = [
  "INVALID_INPUT",
  "AUTH_NOT_CONFIGURED",
  "GOOGLE_AUTH_REQUIRED",
  "GOOGLE_TOKEN_REFRESH_FAILED",
  "INSUFFICIENT_SCOPE",
  "GMAIL_DRAFT_CREATE_FAILED",
  "GMAIL_SEND_FAILED",
  "DOC_NOT_FOUND",
  "DOC_PERMISSION_DENIED",
  "DOC_APPEND_FAILED",
  "GOOGLE_RATE_LIMITED",
  "GOOGLE_API_UNAVAILABLE",
  "PAYLOAD_TOO_LARGE",
  "SEND_DISABLED",
  "INTERNAL_ERROR",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export type EmailBodyType = "text" | "html";

export interface EmailInput {
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  body: string;
  bodyType?: EmailBodyType;
}

export interface AppendDocumentInput {
  documentId: string;
  content: string;
  tabId?: string;
  ensureLeadingNewline?: boolean;
}

export interface GoogleCredentials {
  principal: string;
  accessToken: string;
  refreshToken?: string;
  expiryDate?: number;
  scopes: string[];
  tokenType: string;
  email?: string;
}

export interface CreateDraftResult {
  draftId: string;
  threadId?: string;
}

export interface SendEmailResult {
  messageId: string;
  threadId?: string;
}

export interface AppendDocumentResult {
  documentId: string;
  charactersAppended: number;
  revisionId?: string;
}

export interface GmailService {
  createDraft(input: EmailInput, principal?: string): Promise<CreateDraftResult>;
  sendEmail(input: EmailInput, principal?: string): Promise<SendEmailResult>;
}

export interface GoogleDocsService {
  appendContent(
    input: AppendDocumentInput,
    principal?: string,
  ): Promise<AppendDocumentResult>;
}

export interface CredentialProvider {
  getGoogleCredentials(principal?: string): Promise<GoogleCredentials>;
}

export const GMAIL_COMPOSE_SCOPE = "https://www.googleapis.com/auth/gmail.compose";
export const DOCS_SCOPE = "https://www.googleapis.com/auth/documents";
export const OAUTH_SCOPES = [GMAIL_COMPOSE_SCOPE, DOCS_SCOPE] as const;

export interface SuccessEnvelope {
  ok: true;
  action: ToolName;
  [key: string]: unknown;
}

export interface ErrorEnvelope {
  ok: false;
  action: ToolName;
  error: {
    code: ErrorCode;
    message: string;
    retryable: boolean;
  };
}

export type ToolEnvelope = SuccessEnvelope | ErrorEnvelope;
