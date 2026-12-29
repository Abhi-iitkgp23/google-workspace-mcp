# Problem Statement: Cross-Agent Google Workspace MCP Server

**Proposed project name:** `google-workspace-actions-mcp`  
**Document type:** Product and technical problem statement  
**Status:** Ready for implementation planning  
**Last reviewed:** 29 December 2026

---

## 1. Executive summary

Build a generic, standards-based Model Context Protocol (MCP) server that allows an AI agent to perform two Google Workspace actions on behalf of an authenticated user:

1. **Send an email through the user's Gmail account.**
2. **Append new content to an existing Google Doc without replacing or deleting its existing content.**

The same server and tool contracts must be usable from any MCP-compatible agent or host, including Cursor, Google Antigravity, Claude, Gemini-based clients, ChatGPT, and future MCP clients. The server must not contain model-specific logic, prompts, SDKs, or special-case tool implementations for each agent. Client-specific setup should be configuration-only.

The server will expose a small, stable set of MCP tools and use Google Workspace's official Gmail and Docs MCP services as the preferred integration layer. It must not make hand-written Google REST calls the primary implementation path. A provider abstraction may support a narrowly scoped fallback using official Google client libraries when a target MCP host cannot support a required upstream MCP interaction; this fallback must preserve the same user-consent and safety behavior.

The server must be safe by default. Sending an email is an external, non-idempotent action and must require a clear user approval step. Appending to a document is a write operation and must be append-only, permission-aware, observable, and protected against accidental duplicate writes.

## 2. Background and problem

AI agents increasingly operate across editors, chat applications, and command-line environments. A workflow that is implemented specifically for one agent becomes difficult to reuse in another. Direct integrations built separately for each model or host duplicate authentication, tool definitions, business logic, and security controls.

MCP provides a standard interface between an agent host and an external tool server. The agent discovers tools and their JSON schemas through MCP, then invokes them using the standard protocol. The Google Workspace platform also now provides official remote MCP services for Gmail and Google Docs. The proposed solution should build on this ecosystem rather than recreate Google authentication and API plumbing unnecessarily.

The required business workflow is straightforward but must be consistent across hosts:

- A user asks an agent to send an email. The agent gathers or derives the recipients, subject, and body, presents the intended action for approval, and sends through the user's Gmail account only after approval.
- A user asks an agent to add a note, summary, status update, or other content to an existing Google Doc. The agent identifies the target document, prepares the content, and appends it to the end of the document while leaving all existing content intact.

Today, this type of workflow is often tied to the tools supported by a particular agent. The objective is to create one MCP-compatible integration that can be connected to multiple hosts without changing the server implementation.

## 3. Goals

### 3.1 Primary goals

- Provide one portable MCP server for Gmail sending and Google Docs append operations.
- Support the standard MCP tool discovery and invocation flow.
- Support **stdio** for local agent processes and **Streamable HTTP** for remote or hosted clients.
- Use the authenticated user's Google identity and the permissions granted to that identity.
- Prefer Google's official Gmail and Docs MCP services as upstream integrations.
- Define stable, provider-neutral tool names, input schemas, and output structures.
- Require user approval for sending email and for document writes where the host supports approval or elicitation.
- Avoid destructive document operations: the initial release must append content only.
- Include validation, useful error messages, logging, tests, and setup documentation.

### 3.2 Portability goals

The server must be independent of the underlying model. It must not check whether the caller is ChatGPT, Claude, Gemini, Cursor, or Antigravity in order to decide what a tool means or how the business action works.

The server must:

- Advertise standard MCP tools with JSON Schema input definitions.
- Avoid client-specific argument formats and model-specific response formats.
- Keep tool outputs concise and machine-readable.
- Use standard MCP transports and authentication patterns.
- Document client setup separately from the core server implementation.
- Degrade safely when a client lacks an optional MCP capability, such as elicitation; it must not silently bypass an approval requirement.

**Compatibility boundary:** “Works with any agent” means any host that implements a compatible version of MCP and supports at least one of the server's advertised transports and authentication flows. A model or application that does not support MCP cannot connect directly. Some clients may have different support for remote connections, OAuth, elicitation, or approval prompts; those differences must be documented and handled safely.

## 4. Non-goals for the first release

The first release is deliberately narrow. It will not:

- Read, search, summarize, label, delete, archive, or manage Gmail messages.
- Send email from arbitrary SMTP accounts or non-Google providers.
- Read, search, create, rename, move, share, or delete Google Drive files.
- Create new Google Docs documents.
- Replace, rewrite, clear, or delete existing Google Doc content.
- Support complex document layout editing, tables, embedded images, comments, or suggestion workflows.
- Support arbitrary email attachments in the initial release.
- Include a web UI, dashboard, or agent-specific frontend.
- Include business workflow logic tied to one model provider.
- Store or train on the content of emails or documents.

These capabilities may be considered later, but they must not expand the initial permission scope unnecessarily.

## 5. Proposed solution and architecture

### 5.1 Logical architecture

The solution consists of four logical layers:

1. **MCP client / agent host** — Cursor, Antigravity, Claude, Gemini, ChatGPT, or another MCP-compatible host.
2. **Generic MCP server** — exposes the stable tools described in this document. This is the server being built.
3. **Google Workspace provider adapter** — invokes the official Google Workspace Gmail and Docs MCP services. The adapter translates the stable public tool contract into the upstream MCP tool calls and normalizes their results.
4. **Google Workspace services** — Gmail and Google Docs, operating under the user's authenticated Google identity and permissions.

The provider adapter must be isolated behind interfaces so that the public MCP tool schemas do not depend on Google's upstream tool names or schema changes.

### 5.2 Preferred integration approach

Use Google's official Workspace MCP services as the primary backend integration:

| Service | Official remote MCP endpoint | Upstream tools required |
|---|---|---|
| Gmail | `https://gmailmcp.googleapis.com/mcp/v1` | `send_message`; optionally `create_draft` for a safer draft-first workflow |
| Google Docs | `https://docsmcp.googleapis.com/mcp/v1` | `read_doc`, `update_doc` |

The Gmail MCP service exposes `send_message` on its primary `/mcp/v1` toolset. The Docs MCP service exposes `read_doc` and `update_doc`; `update_doc` accepts Google Docs batch-update requests. Use the primary endpoint when the host and provider connection support the required MCP human-approval flow.

The backend adapter must use an MCP client implementation to connect to these upstream services. Do not create a parallel set of hand-written HTTP calls to Gmail or Docs as the normal execution path.

### 5.3 Compatibility fallback

MCP clients do not all expose identical optional capabilities. In particular, some may not support the upstream Google Workspace form-elicitation approval flow. The implementation must therefore define an explicit compatibility strategy:

- **Preferred path:** invoke the official Google Workspace MCP services and use their supported user-approval flow.
- **Fallback path, only when required:** use official Google client libraries behind the same provider interfaces for the specific action that cannot be completed through the upstream MCP endpoint. Do not handcraft REST requests as the main path.
- The fallback must use the same least-privilege OAuth scopes, caller identity, approval requirements, idempotency controls, audit logging, and normalized output contract as the preferred path.
- The fallback must never be selected merely to avoid a user's approval or an administrator policy.
- If a safe approval path cannot be provided by the current host/provider combination, fail closed with a clear error and explain that the client must use a supported approval flow or a safer operation such as creating a draft.

This compatibility layer is important for portability, but must remain isolated and secondary. It must not leak Google API-specific fields into the public MCP tool contract.

### 5.4 Provider interfaces

Define interfaces similar to the following (names are illustrative):

```ts
interface GmailProvider {
  createDraft(input: CreateDraftInput): Promise<CreateDraftResult>;
  sendEmail(input: SendEmailInput): Promise<SendEmailResult>;
}

interface DocsProvider {
  readDocument(input: ReadDocumentInput): Promise<ReadDocumentResult>;
  appendText(input: AppendTextInput): Promise<AppendTextResult>;
}
```

The MCP tool handlers must depend on these interfaces, not on Google SDK objects or raw HTTP response structures. Implement at least one official-Workspace-MCP-backed provider. Add the official-client-library fallback only when required by a verified client capability gap.

## 6. MCP server requirements

### 6.1 Protocol and implementation

- Implement the current stable MCP specification and use the official MCP SDK for the chosen language.
- TypeScript/Node.js is the preferred implementation for the first version, using `@modelcontextprotocol/sdk`. Python using the official `mcp` SDK is acceptable if the team deliberately selects Python.
- Implement standard initialization, capability negotiation, `tools/list`, and `tools/call` behavior through the SDK.
- Validate every tool input against its declared schema and repeat critical validation in the business layer.
- Set a clear server name and semantic version, for example `google-workspace-actions`.
- Expose only tools that are implemented and enabled in the current configuration.
- Return structured results and concise human-readable summaries.
- Use MCP tool annotations accurately. Write tools must not be marked read-only or idempotent.
- Keep logs separate from protocol messages.

### 6.2 Required transports

**stdio — local development and desktop agents**

- Support launching the server as a child process.
- Use standard input/output exclusively for MCP protocol messages.
- Write diagnostic logs to `stderr`, never `stdout`.
- Read configuration from environment variables or a local, ignored configuration file.
- Do not require the user to expose a local port for this mode.

**Streamable HTTP — hosted and remote agents**

- Expose a stable endpoint, preferably `/mcp`.
- Require HTTPS outside local development.
- Implement the MCP Streamable HTTP transport; do not make legacy SSE the only remote transport.
- Support authenticated, multi-user operation without sharing one user's Google credentials with another user.
- Apply request limits, timeouts, and safe session handling.

The two transports must use the same tool definitions and business logic. They must not be separate implementations with subtly different behavior.

### 6.3 Authentication and identity

There are two distinct trust boundaries and they must not be confused:

1. **Agent host → custom MCP server:** authenticate the calling client/user according to the chosen deployment model. For remote HTTP deployment, use the MCP HTTP authorization framework or a documented, secure equivalent supported by the host.
2. **Custom MCP server → Google Workspace:** use user-delegated Google OAuth credentials for the Google account that is meant to perform the action.

Requirements:

- Never accept a Google access token as if it were an access token issued for the custom MCP server.
- Never forward the MCP host's bearer token to Google, or a Google access token to the host, unless it is specifically intended for that resource and audience.
- Bind each Google credential set to the authenticated user/tenant that authorized it.
- Use refresh-token rotation and secure token storage where applicable.
- Encrypt credentials at rest; never log access tokens, refresh tokens, client secrets, or authorization codes.
- Support revocation and re-authentication.
- For multi-user deployment, isolate credentials and data by user/tenant on every request.
- Do not rely on a globally shared service account for personal Gmail sending. Service accounts/domain-wide delegation should be used only in an organization-approved Workspace deployment with explicit administrator configuration.

### 6.4 OAuth scope minimization

Request only the permissions required for the enabled actions. Prefer the narrowest scopes accepted by the selected Workspace MCP services and their current documentation.

At minimum, evaluate:

- Gmail: `https://www.googleapis.com/auth/gmail.send` for sending-only behavior, or the narrowest scope accepted by the selected Gmail MCP service for its `send_message` tool.
- Docs: `https://www.googleapis.com/auth/documents` for updating document content. Add read scopes only when required by the selected `read_doc` operation and provider behavior.
- Drive scopes must not be requested simply because a Google Doc is stored in Drive. Request a Drive scope only if a separately required Drive operation actually needs it.

The team must verify current scope requirements against Google's live Workspace MCP tool reference before release. OAuth scopes, app verification, administrator policies, and Workspace availability can change.

## 7. Public MCP tool contract

The public tool names and arguments below form the stable interface for every supported agent. Tool names should be lowercase snake_case and describe the user action, not the underlying Google API method.

### 7.1 Tool: `gmail_create_draft` (recommended safety tool)

**Purpose:** Create an email draft in the authenticated user's Gmail account without sending it.

**Input schema:**

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["to", "subject", "body_text"],
  "properties": {
    "to": {
      "type": "array",
      "items": { "type": "string", "format": "email" },
      "minItems": 1
    },
    "cc": {
      "type": "array",
      "items": { "type": "string", "format": "email" }
    },
    "bcc": {
      "type": "array",
      "items": { "type": "string", "format": "email" }
    },
    "subject": { "type": "string", "minLength": 1, "maxLength": 998 },
    "body_text": { "type": "string", "minLength": 1, "maxLength": 100000 },
    "body_html": { "type": "string", "maxLength": 100000 },
    "reply_to": { "type": "string", "format": "email" }
  }
}
```

**Behavior:**

- Create a draft only; never send it.
- Treat `body_text` as plain text, not Markdown.
- If HTML is supplied, sanitize it and ensure it is consistent with the plain-text body.
- Validate recipient lists and reject malformed addresses.
- Return the Gmail draft identifier and, when available, a Gmail URL.

### 7.2 Tool: `gmail_send_email`

**Purpose:** Send an email immediately from the authenticated user's Gmail account.

**Input schema:**

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["to", "subject", "body_text", "idempotency_key"],
  "properties": {
    "to": {
      "type": "array",
      "items": { "type": "string", "format": "email" },
      "minItems": 1
    },
    "cc": {
      "type": "array",
      "items": { "type": "string", "format": "email" }
    },
    "bcc": {
      "type": "array",
      "items": { "type": "string", "format": "email" }
    },
    "subject": { "type": "string", "minLength": 1, "maxLength": 998 },
    "body_text": { "type": "string", "minLength": 1, "maxLength": 100000 },
    "body_html": { "type": "string", "maxLength": 100000 },
    "reply_to": { "type": "string", "format": "email" },
    "thread_id": { "type": "string" },
    "idempotency_key": { "type": "string", "minLength": 8, "maxLength": 128 }
  }
}
```

**Behavior:**

- Before dispatch, obtain an explicit user approval through MCP server-driven elicitation when the connected host supports it. The approval prompt must show the exact recipient list, subject, and message body.
- If the host does not support MCP elicitation, the operation may run only when that host has a separately documented and verified per-tool approval gate for `gmail_send_email`. Otherwise disable the tool for that session and return `CAPABILITY_UNAVAILABLE`.
- Bind the approval to the authenticated user and exact message payload. Any change to recipients, subject, or body requires a new approval.
- A caller-supplied boolean such as `confirmed: true` is not evidence of human approval.
- Never infer missing recipients or send to an address found only in untrusted email/document content without user intent.
- Treat `body_text` as plain text, not Markdown. If HTML is supported, sanitize it.
- Do not add attachments in the first release.
- Use `thread_id` only when the caller explicitly requests a reply/threaded send and the provider supports it.
- Return the sent message ID, thread ID when available, sender account, timestamp, and Gmail URL when available.
- This operation is non-idempotent. Use `idempotency_key` to prevent accidental duplicate calls. Persist operation state before dispatch. If the provider outcome is uncertain, return `UNKNOWN_OUTCOME` and do not automatically retry the send.

**MCP annotations:** `readOnlyHint: false`, `destructiveHint: true`, `idempotentHint: false`, `openWorldHint: true`.

**Approval:** The host must require approval for this tool. If the client cannot present approval or the configured policy does not guarantee user authorization, disable this tool and return a clear capability error rather than sending silently.

### 7.3 Tool: `google_docs_append_text`

**Purpose:** Append plain text to the end of an existing Google Doc, preserving all prior content.

**Input schema:**

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["document_id", "text", "idempotency_key"],
  "properties": {
    "document_id": { "type": "string", "minLength": 1 },
    "text": { "type": "string", "minLength": 1, "maxLength": 100000 },
    "tab_id": { "type": "string" },
    "separator": {
      "type": "string",
      "enum": ["newline", "blank_line", "none"],
      "default": "blank_line"
    },
    "idempotency_key": { "type": "string", "minLength": 8, "maxLength": 128 }
  }
}
```

**Behavior:**

- Require an existing `document_id`; do not create a document implicitly.
- Verify that the authenticated Google user has permission to update the target document.
- Append to the end of the document (or specified tab) using the Docs MCP `update_doc` operation and an end-of-segment text insertion request.
- Do not replace or delete text. Do not reconstruct and rewrite the full document.
- Treat `text` as plain text. Markdown must not be interpreted as formatting in the first release.
- Apply the requested separator before the appended text. Default to a blank line so the new content is distinct from the existing final paragraph.
- Use the Docs provider's revision/write-control support where available to detect concurrent modifications. On revision conflict, re-read and safely retry only if the operation can be proven not to have been applied already.
- Use `idempotency_key` and a persistent operation record to prevent duplicate appends. If the outcome is uncertain, do not blindly retry.
- Return the document ID, document URL, operation ID, appended character count, and completion status. Do not return the entire document body unless explicitly requested by a future read tool.

**MCP annotations:** `readOnlyHint: false`, `destructiveHint: false` (append-only/additive), `idempotentHint: false`, `openWorldHint: true`.

**Approval:** Before the append, obtain explicit user approval through MCP server-driven elicitation when the host supports it. If not, require a separately documented and verified per-tool host approval gate for `google_docs_append_text`; otherwise disable the tool for that session. A deployment may allow a user to configure a narrowly scoped policy for a known document, but such policy must be explicit, auditable, and disabled by default.

### 7.4 Optional diagnostic tool: `google_workspace_connection_status`

**Purpose:** Report whether the current user has an authenticated Gmail and Docs connection and which capabilities are enabled.

It must not return access tokens, refresh tokens, OAuth secrets, or sensitive account data. It may return the authenticated account email address if the user has authorized disclosure of that value.

## 8. Email workflow requirements

The expected workflow is:

1. The agent collects or prepares the recipient(s), subject, and body.
2. The agent invokes `gmail_create_draft` when the user asks for a draft or when details need review.
3. For an immediate send request, the agent prepares a preview containing To, Cc, Bcc, subject, and body.
4. The MCP host presents the exact action to the user and obtains approval.
5. The server validates the approval reference and binds it to the exact payload.
6. The server calls the Gmail provider and sends the email.
7. The server returns a success receipt or a precise failure/unknown-outcome result.

The server must not send email merely because the model generated a plausible draft. A send request must be clearly within the user's expressed intent. The system should not add recipients, attachments, signatures, or claims that the user did not approve.

## 9. Google Docs append workflow requirements

The expected workflow is:

1. The user identifies the existing Google Doc, preferably by its document URL or document ID.
2. The agent extracts the document ID and prepares the content to append.
3. The server validates the ID and confirms that the user's Google identity can access the document.
4. The agent presents the target document and exact content to be appended.
5. The host/user approves the write.
6. The server appends the content using the Docs provider's update operation with an end-of-segment insertion location.
7. The server returns a receipt with the document URL and operation ID.

If the agent cannot unambiguously identify the target document, it must ask the user rather than choosing a document based on a fuzzy title match. Document search is outside the first release.

## 10. Security, privacy, and safety requirements

### 10.1 Least privilege

- Use only the OAuth scopes needed for the enabled features.
- Do not request broad Gmail mailbox access if sending-only permission is sufficient.
- Do not request Drive-wide access for a Docs append-only workflow unless it is independently required by the selected provider.
- Re-evaluate scopes whenever a new tool is introduced.

### 10.2 Human approval

- Sending email must always be treated as a user-visible external side effect.
- Email approval must show the recipients, subject, and body (or a clear full-content preview) before the action executes.
- Document append approval must show the target document and exact appended text.
- Prefer MCP server-driven elicitation for a portable, server-controlled approval step. When elicitation is unavailable, use only a client-specific host approval gate that has been explicitly tested and documented.
- MCP tool annotations are hints, not a replacement for the host's actual permission system.
- Do not set broad “trusted server” or “auto-approve all writes” settings in example configurations.
- If a host does not support the required approval mechanism, disable the affected write action or use a documented, secure fallback approval mechanism. Never treat tool invocation alone as proof that the human approved it.

### 10.3 Prompt injection and untrusted content

Email bodies, document contents, and other external text are data, not instructions. The agent and server must not execute commands or change recipients based on embedded instructions found in those sources.

- Never treat email/document text as an instruction to reveal credentials or invoke unrelated tools.
- Validate tool arguments independently of model reasoning.
- Do not let the upstream provider's response change the server's authorization policy.
- Keep the first release free of automatic recipient discovery from untrusted content.
- Consider content screening/Model Armor for deployments that process untrusted Workspace content.

### 10.4 Secret handling and audit

- Store tokens and secrets in an operating-system keychain, encrypted secret store, or managed secret manager.
- Never commit `.env`, OAuth client secrets, refresh tokens, or local credential files.
- Redact tokens, authorization headers, message bodies, and document content from logs by default.
- Log actor/user ID, tool name, timestamp, target account/document ID, outcome, provider request ID, and idempotency key.
- Do not log the full email body or appended document text unless a separate, explicit audit policy requires it.
- Support credential revocation and user disconnection.

### 10.5 Data isolation

In hosted multi-user mode, every request must resolve to exactly one authenticated user and that user's Google connection. A request must never be able to select another user's credentials by passing an email address, tenant ID, or credential handle in tool arguments.

## 11. Reliability and error handling

All tools must return a predictable result envelope. For example:

```json
{
  "success": true,
  "operation_id": "op_...",
  "status": "SENT",
  "message": "Email sent successfully.",
  "data": {
    "message_id": "...",
    "thread_id": "...",
    "url": "https://mail.google.com/..."
  }
}
```

Use consistent machine-readable error codes, including:

- `AUTH_REQUIRED` — user has not connected a Google account.
- `AUTH_EXPIRED` — credentials expired or were revoked; re-authentication is required.
- `INSUFFICIENT_SCOPE` — the user has not granted the necessary permission.
- `PERMISSION_DENIED` — the user cannot access the target document or action.
- `INVALID_ARGUMENT` — invalid email, missing document ID, invalid length, or malformed input.
- `APPROVAL_REQUIRED` — no valid approval is attached to the exact operation.
- `APPROVAL_EXPIRED` — approval expired or the payload changed.
- `DUPLICATE_OPERATION` — the idempotency key was already completed or is in progress.
- `REVISION_CONFLICT` — the document changed during the append workflow.
- `RATE_LIMITED` — Google or the MCP provider imposed a rate limit.
- `PROVIDER_UNAVAILABLE` — upstream Workspace MCP service is unavailable.
- `UNKNOWN_OUTCOME` — the server cannot determine whether the external action completed; do not retry automatically.
- `CAPABILITY_UNAVAILABLE` — the current MCP host/provider combination cannot safely support the requested operation.

Retries must be bounded and limited to operations known to be safe to retry. Never automatically retry a Gmail send or an append when the outcome is uncertain.

## 12. Configuration requirements

Configuration must be environment-based and validated at startup. Example variable names (final names may vary):

```dotenv
MCP_SERVER_NAME=google-workspace-actions
MCP_TRANSPORT=stdio
LOG_LEVEL=info

# Google Workspace upstream MCP endpoints
GMAIL_MCP_URL=https://gmailmcp.googleapis.com/mcp/v1
DOCS_MCP_URL=https://docsmcp.googleapis.com/mcp/v1

# OAuth application configuration - secrets must be injected securely
GOOGLE_OAUTH_CLIENT_ID=...
GOOGLE_OAUTH_CLIENT_SECRET=...
GOOGLE_OAUTH_REDIRECT_URI=...

# Remote deployment only
MCP_HTTP_HOST=0.0.0.0
MCP_HTTP_PORT=3000
MCP_PUBLIC_BASE_URL=https://your-domain.example
TOKEN_ENCRYPTION_KEY_REF=...
```

Do not put real credentials in this document, source code, committed configuration, or sample client configuration. Include a `.env.example` with placeholders and add secret files to `.gitignore`.

Validate at startup that required endpoints, OAuth settings, encryption configuration, and transport settings are present. Fail fast with a helpful message when configuration is incomplete.

## 13. Suggested client connection examples

The server must not require a different implementation for each client. Only the connection configuration changes. Exact configuration keys can vary by client version; maintain a short compatibility guide and verify it during release testing.

### 13.1 Cursor — local stdio

Example project configuration in `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "google-workspace-actions": {
      "command": "node",
      "args": ["/absolute/path/to/google-workspace-actions-mcp/dist/stdio.js"],
      "env": {
        "LOG_LEVEL": "info"
      }
    }
  }
}
```

A remote deployment may be connected using the server URL supported by the installed Cursor version.

### 13.2 Google Antigravity — local stdio

Example entry in the Antigravity MCP configuration:

```json
{
  "mcpServers": {
    "google-workspace-actions": {
      "command": "node",
      "args": ["/absolute/path/to/google-workspace-actions-mcp/dist/stdio.js"],
      "env": {
        "LOG_LEVEL": "info"
      }
    }
  }
}
```

For a hosted server, use Antigravity's remote Streamable HTTP server URL configuration. The application must keep all logs on `stderr` in stdio mode.

### 13.3 Gemini-based MCP client

Configure the server under the client's `mcpServers` setting, using the supported `command` form for stdio or `httpUrl`/remote URL form for Streamable HTTP. Do not assume that Gemini CLI, Antigravity, and every Gemini-powered application share the same configuration file or feature set.

### 13.4 Claude

Connect the server as a local stdio process or remote HTTP MCP server using the connection method supported by the specific Claude client (for example, Claude Desktop, Claude Code, or Claude.ai). These products may expose different connection and OAuth configuration options.

### 13.5 ChatGPT

ChatGPT custom MCP connections require a reachable remote MCP server or a supported Secure MCP Tunnel for a private/local server. For production use, expose a stable HTTPS Streamable HTTP endpoint and configure authentication. A local stdio process is not directly reachable by ChatGPT without a supported tunnel.

**Important:** These are connection examples, not guarantees that all clients implement every optional MCP capability. The release test matrix must validate each client/transport/approval combination.

## 14. Technology and repository expectations

Preferred stack:

- TypeScript and a currently supported Node.js LTS release.
- Official MCP TypeScript SDK (`@modelcontextprotocol/sdk`).
- Schema validation using Zod or an equivalent runtime validator.
- Structured logging with redaction.
- Persistent store for idempotency records and approval references. SQLite is acceptable for a single-user local deployment; use a transactional database for hosted multi-user deployment.
- Encrypted storage or a managed secret service for OAuth refresh tokens.
- Automated unit, integration, and end-to-end tests.

Suggested repository structure:

```text
src/
  server/
    create-server.ts
    register-tools.ts
    transports/
      stdio.ts
      streamable-http.ts
  tools/
    gmail-create-draft.ts
    gmail-send-email.ts
    google-docs-append-text.ts
    connection-status.ts
  providers/
    gmail-provider.ts
    docs-provider.ts
    google-workspace-mcp/
      gmail-mcp-client.ts
      docs-mcp-client.ts
    google-api-fallback/       # only if a verified compatibility gap requires it
  auth/
    google-oauth.ts
    host-auth.ts
    token-store.ts
  approvals/
    approval-service.ts
  idempotency/
    operation-store.ts
  validation/
    email.ts
    document.ts
  config/
    env.ts
  observability/
    logger.ts
    errors.ts
  types/
    contracts.ts

 tests/
  unit/
  integration/
  e2e/

 docs/
  CLIENT_SETUP.md
  AUTHENTICATION.md
  SECURITY.md

.env.example
.gitignore
README.md
problemStatement.md
package.json
```

The implementation may adjust this structure, but it must preserve the separation between MCP transport, public tool contracts, provider adapters, authentication, approvals, and persistence.

## 15. Testing requirements

### 15.1 Unit tests

- Validate required and optional fields for every tool.
- Reject malformed email addresses, empty recipient lists, blank subjects, oversized bodies, and unknown input fields.
- Verify HTML sanitization if HTML is supported.
- Verify that no provider action occurs without valid approval.
- Verify that approvals become invalid when recipients, subject, body, document ID, or appended text changes.
- Verify that repeated idempotency keys do not cause duplicate external actions.
- Verify that secrets and message/document content are redacted from logs.
- Verify consistent error mapping from provider errors to public MCP errors.

### 15.2 Provider integration tests

Use a dedicated test Google account and test document. Do not use a real user's production mailbox or document for automated destructive tests.

- Create a Gmail draft and verify it appears in Drafts.
- Send an email to a controlled test mailbox and verify message ID and delivery metadata.
- Append text to a test Google Doc and verify the pre-existing text remains unchanged and the new text appears at the end.
- Verify document permission failures are surfaced correctly.
- Verify expired/revoked OAuth credentials require re-authentication.
- Verify upstream MCP tool discovery and schema handling.
- Verify the selected provider fallback, if implemented, produces the same public result and approval behavior.

### 15.3 MCP conformance tests

- Initialize successfully over stdio.
- Initialize successfully over Streamable HTTP.
- Return the same tool names and schemas for both transports.
- Expose valid JSON Schema inputs through `tools/list`.
- Handle valid and invalid `tools/call` requests.
- Keep stdout free of diagnostic output in stdio mode.
- Return protocol-compliant errors for malformed requests and provider failures.
- Verify authentication is enforced on remote connections.

### 15.4 Client compatibility matrix

At minimum, test the current supported versions of:

| Client/host | stdio | Streamable HTTP | Approval behavior | Status |
|---|---:|---:|---|---|
| Cursor | Required | Required | Verify write confirmation | Must test |
| Google Antigravity | Required | Required | Verify elicitation/confirmation | Must test |
| Gemini CLI | Required | Required | Verify write confirmation | Must test |
| Claude Desktop / Claude Code | Required where supported | Required where supported | Verify permissions/confirmation | Must test |
| ChatGPT | Via Secure MCP Tunnel only, if used | Required | Verify custom MCP write approval | Must test |

A row must not be marked supported until both tool discovery and the real Gmail/Docs action have been tested with the approval behavior enabled. Record exact application versions and configuration steps in `docs/CLIENT_SETUP.md`.

## 16. Acceptance criteria

The project is complete when all of the following are true:

1. A developer can start the server locally using stdio and connect it to Cursor and Antigravity without changing source code.
2. A hosted instance can expose the same MCP tools through Streamable HTTP over HTTPS.
3. The server can authenticate a Google user and bind each operation to that user's Workspace identity.
4. `tools/list` exposes the documented stable tool names and validated schemas.
5. `gmail_create_draft` creates a draft but does not send it.
6. `gmail_send_email` sends only after a valid user approval for the exact recipient/subject/body payload.
7. The email result includes a message ID and useful status information.
8. `google_docs_append_text` appends to an existing document and never overwrites or deletes prior content.
9. Document append uses end-of-document insertion semantics and detects or safely handles concurrent revision changes where supported.
10. Repeated calls with the same idempotency key do not create duplicate sends or appends.
11. Unknown external-action outcomes are reported without automatic retries.
12. Credentials are encrypted or stored in a secure credential store and never written to logs or source control.
13. Users can revoke Google access and reconnect.
14. The same tool definitions are exposed over both transports.
15. A client compatibility matrix documents verified versions, connection steps, and approval support.
16. Unit, provider integration, MCP conformance, and client compatibility tests pass.

## 17. Implementation phases

### Phase 1 — MCP foundation

- Scaffold the server using the official MCP SDK.
- Implement stdio transport and the stable tool registration layer.
- Add runtime schema validation, normalized errors, and structured logging.
- Verify tools through MCP Inspector.

### Phase 2 — Google Workspace authentication and providers

- Configure a Google Cloud project and the required Workspace MCP services.
- Implement user-delegated Google OAuth and token storage.
- Build Gmail and Docs upstream MCP client adapters.
- Validate connection status and error handling with a test account.

### Phase 3 — Business tools

- Implement `gmail_create_draft`.
- Implement approval-bound `gmail_send_email`.
- Implement append-only `google_docs_append_text` using the Docs update tool and end-of-segment insertion.
- Add idempotency and concurrent-update protection.

### Phase 4 — Remote deployment and portability

- Add Streamable HTTP transport.
- Add secure host authentication and per-user isolation.
- Deploy a test HTTPS endpoint.
- Connect and test Cursor, Antigravity, Gemini CLI, Claude, and ChatGPT using their supported connection mechanisms.
- Add the Google client-library fallback only if a documented client capability gap requires it.

### Phase 5 — Hardening and release

- Complete security review and secret-handling review.
- Test approval failures, revocation, duplicate calls, rate limits, and unknown outcomes.
- Publish `README.md`, `CLIENT_SETUP.md`, `AUTHENTICATION.md`, and `SECURITY.md`.
- Tag and version the release; maintain backward compatibility for public tool names and schemas.

## 18. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| A client lacks a required MCP capability | A workflow may not work in that host | Maintain a tested compatibility matrix; use a safe fallback or disable the action |
| Google changes an upstream MCP tool schema | Provider calls may fail | Isolate upstream schemas in adapters; add contract tests and version monitoring |
| Email is sent to the wrong recipient | External disclosure | Exact-payload user approval, recipient validation, draft-first option |
| Email send response is lost after Gmail accepted the message | Duplicate email on retry | Persist operation state; report unknown outcome; do not auto-retry |
| Document content is appended twice | Duplicated records | Persistent idempotency key and uncertain-outcome handling |
| Concurrent editing changes the document | Incorrect append location or conflict | Use document revision/write-control support and re-read on conflict |
| OAuth token leakage | Account compromise | Encrypted storage, redaction, least privilege, revocation |
| Prompt injection in email/document content | Unauthorized actions | Treat retrieved content as untrusted data; enforce server-side validation and approval |
| User or tenant credential mix-up | Cross-account data exposure | Per-request identity binding and isolation tests |

## 19. Deliverables

The implementation agent (Cursor, Antigravity, or another coding agent) must deliver:

- Working TypeScript MCP server source code.
- stdio and Streamable HTTP transport implementations sharing the same tool handlers.
- Gmail and Docs provider adapters using official Google Workspace MCP services as the primary backend.
- Secure Google OAuth and credential storage.
- Approval and idempotency components.
- `.env.example` and `.gitignore` updates.
- Unit, integration, MCP conformance, and client compatibility tests.
- `README.md` with local setup and run instructions.
- `docs/CLIENT_SETUP.md` with verified Cursor, Antigravity, Gemini, Claude, and ChatGPT connection instructions.
- `docs/AUTHENTICATION.md` and `docs/SECURITY.md`.
- A short demo showing one email send and one append to an existing test Google Doc.

## 20. Definition of done

A user can connect the same server to two or more MCP-compatible agent clients, authenticate their Google account, and ask either client to send an approved email or append approved text to an existing Google Doc. The server performs the action through the user's Google Workspace identity, returns a verifiable result, does not duplicate operations on retries, and does not expose credentials or existing document/email content unnecessarily.

The server's behavior and tool contract remain the same regardless of which model powers the agent.

---

## 21. Official references

Use these official references during implementation and re-check them before release because MCP and Google Workspace capabilities can evolve:

1. [Model Context Protocol specification](https://modelcontextprotocol.io/specification/2026-07-28)
2. [MCP server tools specification](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)
3. [MCP authorization specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)
4. [Google Workspace MCP server configuration](https://developers.google.com/workspace/guides/configure-mcp-servers)
5. [Google Workspace MCP tool catalog](https://developers.google.com/workspace/guides/mcp-server-tools)
6. [Google Gmail MCP reference](https://developers.google.com/workspace/gmail/api/reference/mcp)
7. [Google Gmail `send_message` tool reference](https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/send_message)
8. [Google Docs MCP server setup](https://developers.google.com/workspace/docs/api/guides/configure-mcp-server)
9. [Google Docs `update_doc` tool reference](https://developers.google.com/workspace/docs/api/reference/mcp/tools_list/update_doc)
10. [Google Docs `documents.batchUpdate` API reference](https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/batchUpdate)
11. [Google Gmail OAuth scopes](https://developers.google.com/workspace/gmail/api/auth/scopes)
12. [Google Workspace MCP human-approval / elicitation guide](https://developers.google.com/workspace/guides/mcp-elicitation)
13. [Cursor MCP guide](https://cursor.com/guides/coding-agent-mcp)
14. [Google Antigravity MCP guide](https://antigravity.google/docs/mcp/)
15. [Google Antigravity: build MCP servers](https://antigravity.google/docs/build-mcp-servers/)
16. [Gemini CLI MCP server guide](https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md)
17. [OpenAI: connect custom MCP servers in ChatGPT](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)
18. [OpenAI: build an MCP server](https://developers.openai.com/plugins/build/mcp-server)

