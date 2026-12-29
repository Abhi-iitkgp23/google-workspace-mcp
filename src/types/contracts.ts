export const SERVER_NAME = "google-workspace-actions";
export const SERVER_VERSION = "0.1.0";

export const TOOL_NAMES = {
  gmailCreateDraft: "gmail_create_draft",
  gmailSendEmail: "gmail_send_email",
  googleDocsAppendText: "google_docs_append_text",
  connectionStatus: "google_workspace_connection_status",
} as const;

export type ToolName = (typeof TOOL_NAMES)[keyof typeof TOOL_NAMES];

export const ALL_TOOL_NAMES: ToolName[] = [
  TOOL_NAMES.gmailCreateDraft,
  TOOL_NAMES.gmailSendEmail,
  TOOL_NAMES.googleDocsAppendText,
  TOOL_NAMES.connectionStatus,
];

export const ERROR_CODES = [
  "AUTH_REQUIRED",
  "AUTH_EXPIRED",
  "INSUFFICIENT_SCOPE",
  "PERMISSION_DENIED",
  "INVALID_ARGUMENT",
  "APPROVAL_REQUIRED",
  "APPROVAL_EXPIRED",
  "DUPLICATE_OPERATION",
  "REVISION_CONFLICT",
  "RATE_LIMITED",
  "PROVIDER_UNAVAILABLE",
  "UNKNOWN_OUTCOME",
  "CAPABILITY_UNAVAILABLE",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export type OperationStatus =
  | "DRAFT_CREATED"
  | "SENT"
  | "APPENDED"
  | "CONNECTED"
  | "DISCONNECTED"
  | "FAILED"
  | "UNKNOWN";

export interface PublicError {
  code: ErrorCode;
  message: string;
}

export interface SuccessEnvelope<T = Record<string, unknown>> {
  success: true;
  operation_id: string;
  status: OperationStatus;
  message: string;
  data: T;
}

export interface FailureEnvelope {
  success: false;
  operation_id: string;
  status: "FAILED" | "UNKNOWN";
  error: PublicError;
}

export type ResultEnvelope<T = Record<string, unknown>> =
  | SuccessEnvelope<T>
  | FailureEnvelope;

export interface EmailFields {
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  body_text: string;
  body_html?: string;
  reply_to?: string;
}

export type CreateDraftInput = EmailFields;

export interface SendEmailInput extends EmailFields {
  thread_id?: string;
  idempotency_key: string;
}

export type AppendSeparator = "newline" | "blank_line" | "none";

export interface AppendTextInput {
  document_id: string;
  text: string;
  tab_id?: string;
  separator?: AppendSeparator;
  idempotency_key: string;
}

export interface Principal {
  userId: string;
  discloseEmail: boolean;
}

export interface GoogleCredentialSet {
  userId: string;
  accessToken: string;
  refreshToken?: string;
  expiryDate?: number;
  scopes: string[];
  tokenType: string;
  email?: string;
}

export const GMAIL_DRAFT_SCOPE =
  "https://www.googleapis.com/auth/gmail.drafts.create";
export const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
export const DOCS_READ_SCOPE =
  "https://www.googleapis.com/auth/documents.readonly";
export const DOCS_WRITE_SCOPE = "https://www.googleapis.com/auth/documents";
export const EMAIL_SCOPE = "email";

export const GMAIL_UPSTREAM_TOOLS = ["create_draft", "send_message"] as const;
export const DOCS_UPSTREAM_TOOLS = ["read_doc", "update_doc"] as const;
