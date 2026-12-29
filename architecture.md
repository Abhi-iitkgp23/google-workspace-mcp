# Architecture: Cross-Agent Google Workspace MCP Server

**Project:** `google-workspace-actions-mcp`  
**Server name:** `google-workspace-actions`  
**Document type:** Implementation architecture  
**Status:** Ready for implementation  
**Derived from:** `problemStatement.md` (reviewed 29 December 2026)  
**Live references checked:** 29 December 2026

This document turns the product problem statement into a concrete system design. It defines layers, trust boundaries, tool contracts, provider adapters, approval and idempotency flows, storage, deployment, and the decisions implementers must follow. Public tool names and schemas stay stable even if Google’s upstream MCP tools change.

---

## 1. Purpose and design intent

Build one portable MCP server that any compatible agent host can use to:

1. Send email from the authenticated user’s Gmail account.
2. Append plain text to an existing Google Doc without replacing or deleting existing content.

The server is model-agnostic. Cursor, Google Antigravity, Claude, Gemini-based clients, ChatGPT, and future MCP hosts connect through standard MCP transports and the same tool contract. Client differences are configuration, documented capability gaps, and fail-closed behavior.

The preferred backend is Google’s official Workspace MCP services, not hand-written Gmail or Docs REST calls. A narrowly scoped official-client-library fallback exists only when a verified host or provider capability gap makes the preferred path impossible, and only with the same consent, identity, idempotency, and output contract.

---

## 2. Architectural principles

| Principle | Design consequence |
|---|---|
| One public contract | Tool names, JSON Schema inputs, result envelopes, and error codes are identical on stdio and Streamable HTTP. |
| Provider isolation | Tool handlers depend on `GmailProvider` and `DocsProvider`. Google MCP tool names and REST shapes stay inside adapters. |
| Two trust boundaries | Host-to-server authentication is separate from server-to-Google OAuth. Tokens are never forwarded across audiences. |
| Fail closed | Missing Google auth, missing approval capability, uncertain send/append outcomes, and policy blocks return explicit errors. Silent send or silent append is forbidden. |
| Least privilege | Request only scopes needed for enabled tools. Do not request Drive-wide access for Docs append. |
| Append-only writes | Docs updates use `insertText` with `endOfSegmentLocation` only. Destructive batch-update request types are rejected in the adapter. |
| Human approval | Email send and document append require payload-bound user approval. A model-supplied `confirmed: true` is not approval. |
| Idempotent retries at the caller, not at the provider | Persist operation state before dispatch. Never auto-retry a send or append when the outcome is unknown. |
| Shared business core | Transports, auth, approvals, validation, providers, and logging are shared. Transports do not reimplement tools. |
| Untrusted content | Email and document text are data. The server validates arguments independently of model reasoning. |

---

## 3. System context

```mermaid
flowchart LR
  subgraph hosts [MCP hosts]
    Cursor[Cursor]
    Antigravity[Antigravity]
    Claude[Claude]
    Gemini[Gemini clients]
    ChatGPT[ChatGPT]
  end

  subgraph server [google-workspace-actions]
    MCP[Public MCP server]
    Core[Shared tool and policy core]
    Adapter[Workspace provider adapter]
  end

  subgraph google [Google]
    GmailMCP[Gmail MCP]
    DocsMCP[Docs MCP]
    GmailAPI[Gmail]
    DocsAPI[Google Docs]
  end

  Cursor --> MCP
  Antigravity --> MCP
  Claude --> MCP
  Gemini --> MCP
  ChatGPT --> MCP
  MCP --> Core
  Core --> Adapter
  Adapter --> GmailMCP
  Adapter --> DocsMCP
  GmailMCP --> GmailAPI
  DocsMCP --> DocsAPI
```

Hosts never talk to Gmail or Docs MCP directly in this design. They talk only to `google-workspace-actions`. That server is an MCP server toward hosts and an MCP client toward Google.

A model or application that does not implement MCP cannot connect. Hosts that implement MCP but lack elicitation, remote HTTP, or OAuth still need a documented, safe path or a disabled write tool.

---

## 4. Logical layers

The runtime is four logical layers plus cross-cutting services.

```mermaid
flowchart TB
  Host[1. MCP client / agent host]
  Public[2. Public MCP server]
  Adapter[3. Google Workspace provider adapter]
  Workspace[4. Google Workspace services]

  Host -->|stdio or Streamable HTTP| Public
  Public -->|provider interfaces| Adapter
  Adapter -->|official Workspace MCP, preferred| Workspace
  Adapter -.->|official client libraries, fallback only| Workspace
```

### 4.1 MCP client / agent host

Discovers tools with `tools/list`, invokes them with `tools/call`, and presents approval UI. Hosts differ in transport, OAuth, elicitation, and local confirmation. The server must not branch business behavior on host product name.

### 4.2 Public MCP server

Owns:

- Protocol lifecycle, capability negotiation, and tool registration
- Public schemas and annotations
- Input validation
- Host authentication on Streamable HTTP
- Approval gating
- Idempotency
- Result and error envelopes
- Logging and redaction

### 4.3 Provider adapter

Owns:

- Upstream MCP client sessions to Gmail and Docs
- Mapping from public inputs to upstream tool arguments
- Allowlisting of Docs batch-update request types
- Normalization of upstream results and errors
- Optional official Google client-library fallback behind the same interfaces

### 4.4 Google Workspace services

Gmail and Google Docs execute under the user’s delegated Google identity and granted scopes. Administrator policy, OAuth consent, and Workspace MCP elicitation still apply.

### 4.5 Cross-cutting services

| Service | Responsibility |
|---|---|
| Config | Validate environment at startup and fail fast |
| Host auth | Authenticate the calling user on remote HTTP |
| Google OAuth | User-delegated consent, refresh, revocation |
| Token store | Encrypted per-user Google credentials |
| Approval service | Payload-bound approval records and elicitation |
| Operation store | Idempotency keys and dispatch state |
| Logger | Structured logs on stderr in stdio mode, with redaction |
| Error mapper | Provider and policy failures to public error codes |

---

## 5. Runtime topology

### 5.1 Local stdio

```mermaid
sequenceDiagram
  participant Host as Agent host
  participant Proc as stdio process
  participant Core as Shared core
  participant Google as Workspace MCP

  Host->>Proc: spawn node dist/stdio.js
  Host->>Proc: MCP JSON-RPC on stdin
  Proc->>Core: tools/list or tools/call
  Core->>Google: upstream tools/call with user token
  Google-->>Core: result or InputRequiredResult
  Core-->>Proc: public result envelope
  Proc-->>Host: MCP JSON-RPC on stdout
  Note over Proc: diagnostics only on stderr
```

Rules:

- Launch as a child process. No local port is required.
- `stdout` carries only MCP protocol messages.
- Configuration comes from environment variables or a local ignored config file.
- One local user identity is typical. Google credentials still belong to that user and are stored in the OS keychain or an encrypted local store.

### 5.2 Hosted Streamable HTTP

```mermaid
flowchart LR
  Host[Remote MCP host]
  TLS[HTTPS terminator]
  HTTP["POST /mcp"]
  Auth[Host auth middleware]
  Core[Shared core]
  Store[(Per-user token and operation store)]

  Host --> TLS --> HTTP --> Auth --> Core
  Core --> Store
```

Rules:

- Stable endpoint, preferably `/mcp`.
- HTTPS outside local development.
- Streamable HTTP is required. Legacy SSE must not be the only remote transport.
- Every request resolves to exactly one authenticated user and that user’s Google connection.
- Request size limits, timeouts, and safe session handling are mandatory.
- Tool definitions and business logic are the same objects used by stdio.

### 5.3 Shared server factory

Both entrypoints call the same factory:

```text
createServer(config, deps) -> McpServer
registerTools(server, deps)
```

`deps` injects providers, approval service, operation store, token store, and logger. Tests substitute fakes at this boundary.

---

## 6. Component design

Suggested layout, preserving the required separation of concerns:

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
      mcp-upstream-client.ts
      gmail-mcp-client.ts
      docs-mcp-client.ts
      elicitation-bridge.ts
    google-api-fallback/          # only after a verified capability gap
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
    html.ts
  config/
    env.ts
  observability/
    logger.ts
    errors.ts
  types/
    contracts.ts
```

### 6.1 Public tool handlers

Each handler follows the same pipeline:

1. Resolve authenticated principal.
2. Validate input against the public schema, then again in the business layer.
3. Check Google connection and required scopes.
4. For writes that require approval, obtain or verify a payload-bound approval.
5. Claim the idempotency key and persist `IN_PROGRESS` before any external dispatch.
6. Call the provider interface.
7. Persist terminal state and return the public envelope.

Handlers never import Google SDK types or upstream MCP response objects.

### 6.2 Provider interfaces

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

`readDocument` is an internal provider method used to confirm access, capture revision metadata, and support append safety. It is not a first-release public tool.

### 6.3 Upstream MCP client

The adapter uses an MCP client over Streamable HTTP to:

| Service | Preferred endpoint | Tools used by this server |
|---|---|---|
| Gmail | `https://gmailmcp.googleapis.com/mcp/v1` | `create_draft`, `send_message` |
| Docs | `https://docsmcp.googleapis.com/mcp/v1` | `read_doc`, `update_doc` |

Verified upstream facts as of 29 December 2026:

- Gmail `send_message` exists only on `/mcp/v1`. `/mcp/v1self` omits it.
- Gmail `create_draft` exists on both `/mcp/v1` and `/mcp/v1self`.
- Docs exposes only `read_doc` and `update_doc`, on both endpoints.
- `update_doc` accepts a `documents.batchUpdate` JSON body, including `writeControl`.
- Workspace MCP is stateless Streamable HTTP. Custom clients send protocol metadata on every request and must accept JSON or SSE responses.
- Google OAuth for these servers requires an AI-agent OAuth client with **Use this client for an AI-powered agent** selected.
- Google’s authorization server does not support Dynamic Client Registration. The custom server must use a pre-registered Google Cloud OAuth client.

The adapter must allowlist upstream tools. Even though Gmail MCP exposes many mailbox tools, this server must not call them.

### 6.4 Docs append construction

`google_docs_append_text` maps to one `update_doc` call whose only request is `insertText` at the end of the body or selected tab:

```json
{
  "documentId": "DOCUMENT_ID",
  "requests": [
    {
      "insertText": {
        "text": "SEPARATOR_PLUS_PLAIN_TEXT",
        "endOfSegmentLocation": {
          "tabId": "OPTIONAL_TAB_ID"
        }
      }
    }
  ],
  "writeControl": {
    "requiredRevisionId": "REVISION_ID_FROM_READ"
  }
}
```

Adapter constraints:

- Reject any constructed batch that contains `deleteContentRange`, `replaceAllText`, or other non-insert requests.
- Treat `text` as plain text. Do not interpret Markdown.
- Apply `separator` before the appended text: `newline` → `\n`, `blank_line` → `\n\n`, `none` → empty.
- `endOfSegmentLocation` inserts immediately before the segment’s last newline. The adapter must not compute a manual end index unless `endOfSegmentLocation` is unavailable.
- Prefer `writeControl.requiredRevisionId` from a preceding `read_doc`. On revision conflict, re-read and retry only when the operation record proves the append was not applied.
- Prefer `requiredRevisionId` over `targetRevisionId` so a concurrent edit fails closed instead of merging blindly.
- Return document ID, URL, operation ID, appended character count, and status. Do not return the full document body.

### 6.5 Gmail mapping

| Public field | Upstream `create_draft` / `send_message` |
|---|---|
| `to`, `cc`, `bcc` | same names |
| `subject` | `subject` |
| `body_text` | `body` |
| `body_html` | `htmlBody` after sanitization |
| `thread_id` | `replyThreadId` on send, only when the caller supplied it |
| n/a | do not set `attachments` |
| n/a | do not set `includeSignature` unless a later release adds an explicit public field |
| n/a | do not send by `draftId` in the first release |

`reply_to` is part of the public schema. If the selected upstream tool cannot set Reply-To, the adapter must fail with `CAPABILITY_UNAVAILABLE` or a documented provider limitation rather than silently dropping the field.

Normalize upstream `id`, `threadId`, `viewUrl`, `sender`, and date fields into the public receipt. Strip bodies, snippets, and raw MIME from public results.

---

## 7. Public tool contract

Tool names are lowercase snake_case and describe the user action. Inputs use JSON Schema with `additionalProperties: false`. Outputs use one result envelope.

### 7.1 Result envelope

Success:

```json
{
  "success": true,
  "operation_id": "op_...",
  "status": "SENT",
  "message": "Email sent successfully.",
  "data": {}
}
```

Failure:

```json
{
  "success": false,
  "operation_id": "op_...",
  "status": "FAILED",
  "error": {
    "code": "APPROVAL_REQUIRED",
    "message": "User approval is required for this exact email payload."
  }
}
```

### 7.2 Tools

| Tool | Kind | Approval | Idempotency key | Annotations |
|---|---|---|---|---|
| `gmail_create_draft` | Write, local to mailbox | Not required by default; still a write | Optional in v1 | `readOnlyHint: false`, `destructiveHint: false`, `idempotentHint: false`, `openWorldHint: false` |
| `gmail_send_email` | External send | Required | Required | `readOnlyHint: false`, `destructiveHint: true`, `idempotentHint: false`, `openWorldHint: true` |
| `google_docs_append_text` | Additive write | Required | Required | `readOnlyHint: false`, `destructiveHint: false`, `idempotentHint: false`, `openWorldHint: true` |
| `google_workspace_connection_status` | Diagnostic read | None | None | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false` |

`gmail_create_draft` never sends. `gmail_send_email` never runs from a draft-only user request. Document search and mailbox search are out of scope; if the document ID is ambiguous, the agent must ask the user.

Expose only tools that are implemented and enabled. If the current host cannot safely approve `gmail_send_email` or `google_docs_append_text`, omit or disable that tool for the session and return `CAPABILITY_UNAVAILABLE` on call.

### 7.3 Public error codes

| Code | Meaning |
|---|---|
| `AUTH_REQUIRED` | No Google account is connected for this user. |
| `AUTH_EXPIRED` | Google credentials expired or were revoked. |
| `INSUFFICIENT_SCOPE` | Granted Google scopes do not cover the action. |
| `PERMISSION_DENIED` | The Google user cannot perform the action or access the document. |
| `INVALID_ARGUMENT` | Schema or business validation failed. |
| `APPROVAL_REQUIRED` | No valid approval is bound to this exact operation. |
| `APPROVAL_EXPIRED` | Approval expired or the payload changed. |
| `DUPLICATE_OPERATION` | The idempotency key is already completed or in progress. |
| `REVISION_CONFLICT` | The document changed during append. |
| `RATE_LIMITED` | Google or the host imposed a rate limit. |
| `PROVIDER_UNAVAILABLE` | Upstream Workspace MCP or fallback API is unavailable. |
| `UNKNOWN_OUTCOME` | Dispatch may have succeeded; do not retry automatically. |
| `CAPABILITY_UNAVAILABLE` | This host/provider combination cannot safely support the operation. |

Map Google `UserDeniedAction` to a failed result that tells the agent to stop. Map `AdminPolicyBlock` to `PERMISSION_DENIED` with an administrator-policy message. Map missing upstream elicitation capability to `CAPABILITY_UNAVAILABLE`.

---

## 8. Authentication and identity

There are two independent credential systems.

```mermaid
flowchart LR
  User[User]
  Host[MCP host]
  Server[google-workspace-actions]
  GoogleAS[Google authorization server]
  Workspace[Gmail and Docs MCP]

  User -->|host login or local process trust| Host
  Host -->|MCP access token, HTTP only| Server
  User -->|Google consent| GoogleAS
  Server -->|Google access token for Workspace audience| Workspace
```

### 8.1 Host → custom MCP server

| Mode | Authentication |
|---|---|
| stdio | Process is launched by the local host. Credentials come from the environment or local store, per MCP stdio guidance. |
| Streamable HTTP | MCP HTTP authorization: the server is an OAuth 2.1 resource server. Publish protected-resource metadata, validate audience-bound bearer tokens, and reject missing or invalid tokens with 401. |

Never accept a Google access token as a token for this server. Never forward the host bearer token to Google.

### 8.2 Custom MCP server → Google Workspace

Use user-delegated Google OAuth for the account that will send mail or edit the doc.

Requirements:

- Pre-registered Google Cloud OAuth client, marked for AI-powered agents.
- Authorization code flow with PKCE where the client type requires it.
- `access_type=offline` and refresh-token storage. Use `prompt=consent` when a refresh token is missing after a previous grant.
- Bind each Google credential set to the authenticated host user or tenant.
- Encrypt tokens at rest. Never log access tokens, refresh tokens, client secrets, or authorization codes.
- Support disconnect and revocation.
- Isolate credentials by user on every hosted request. Tool arguments must not select another user’s credentials by email, tenant ID, or handle.
- Do not use a shared personal-Gmail service account. Domain-wide delegation is allowed only in an administrator-approved Workspace deployment.

### 8.3 Connection bootstrap

`google_workspace_connection_status` reports whether Gmail and Docs are connected and which public tools are enabled. It may return the account email only if disclosure is authorized. It never returns tokens.

For stdio, first-run Google consent can use a local loopback redirect. For HTTP, consent is a server-hosted OAuth callback bound to the already authenticated host user.

### 8.4 Scope plan

Verify scopes against live Google tool references before release. Current narrowest accepted scopes:

| Public tool | Upstream tool | Preferred scopes |
|---|---|---|
| `gmail_send_email` | `send_message` | `https://www.googleapis.com/auth/gmail.send` |
| `gmail_create_draft` | `create_draft` | `https://www.googleapis.com/auth/gmail.drafts.create` if accepted in the live reference; otherwise the narrowest draft scope Google currently accepts |
| `google_docs_append_text` read step | `read_doc` | `https://www.googleapis.com/auth/documents.readonly` or `documents` |
| `google_docs_append_text` write step | `update_doc` | `https://www.googleapis.com/auth/documents` |

Do not request `https://mail.google.com/`, `gmail.modify`, `gmail.readonly`, `drive`, or `drive.readonly` for the first-release feature set. Request a Drive scope only if a later required operation cannot work without it.

If both draft and send are enabled, request the union of the draft scope and `gmail.send`. Do not upgrade to mailbox-wide scopes to simplify consent.

Also enable in the Google Cloud project:

- `gmail.googleapis.com` and `gmailmcp.googleapis.com`
- `docs.googleapis.com` and `docsmcp.googleapis.com`

---

## 9. Approval architecture

Sending email is an external, non-idempotent side effect. Appending to a doc is a write. Both require explicit user approval of the exact payload.

### 9.1 Approval sources, in order

1. **Preferred:** MCP server-driven form elicitation from `google-workspace-actions` to the host. The prompt shows recipients, subject, and body for email, or document ID/URL and exact append text for Docs.
2. **Host-specific gate:** allowed only when that host’s per-tool confirmation has been tested and documented for the specific tool.
3. **Otherwise:** disable the write tool and return `CAPABILITY_UNAVAILABLE`.

A boolean argument is never approval. Tool annotations are hints, not authorization.

### 9.2 Payload binding

On approval, persist:

- approval ID
- user ID
- tool name
- SHA-256 of the canonical payload
- expiry
- consumption state

Canonical payload for send includes `to`, `cc`, `bcc`, `subject`, `body_text`, `body_html`, `reply_to`, and `thread_id`. Canonical payload for append includes `document_id`, `tab_id`, `separator`, and `text`. Any change invalidates the approval.

Approvals are single-use for send and append. Consume the approval in the same transaction that claims the idempotency key.

### 9.3 Dual elicitation with Google Workspace MCP

Google Workspace MCP servers on `/mcp/v1` may themselves return `InputRequiredResult` and require a retry with `requestState` and `inputResponses`. `google-workspace-actions` is therefore both:

- an elicitation **server** toward the agent host
- an elicitation **client** toward Gmail and Docs MCP

```mermaid
sequenceDiagram
  participant User
  participant Host as Agent host
  participant Server as google-workspace-actions
  participant Google as Gmail or Docs MCP

  Host->>Server: tools/call gmail_send_email
  Server->>Server: validate, bind identity, hash payload
  Server-->>Host: InputRequiredResult for exact payload
  Host->>User: show recipients, subject, body
  User-->>Host: approve
  Host->>Server: retry tools/call with approval
  Server->>Server: verify approval and claim idempotency key
  Server->>Google: send_message with elicitation capability
  alt Google requires its own approval
    Google-->>Server: InputRequiredResult
    Server-->>Host: relay or re-elicit Google confirmation
    Host->>User: Google Workspace approval UI
    User-->>Host: allow once or deny
    Host->>Server: retry
    Server->>Google: retry send_message with requestState
  end
  Google-->>Server: sent message receipt
  Server-->>Host: public SENT envelope
```

Bridge rules:

- Declare form elicitation to Google on every upstream `tools/call`.
- Keep Google `requestState` and original upstream arguments unchanged across the retry.
- Do not let the model answer either approval prompt.
- If the host cannot complete Google’s elicitation, do not switch to `/mcp/v1self` for send: `send_message` is not on that endpoint.
- If Google policy already collected approval, still keep this server’s payload-bound approval unless a later reviewed design proves the two prompts can be safely composed. Default is fail closed and explicit approval at this server.
- If the user denies, stop. Do not retry with another write tool.

### 9.4 Capability matrix for writes

| Host elicitation | Verified host tool gate | Google `/mcp/v1` elicitation possible | Send / append behavior |
|---|---|---|---|
| Yes | Optional | Yes | Preferred path |
| No | Yes, documented | No | Use official client-library fallback only after the verified host gate, with the same approval record |
| No | No | Any | Disable write tool, `CAPABILITY_UNAVAILABLE` |
| Yes | Any | Google returns `MissingRequiredClientCapability` | Treat as capability gap; fallback only if verified and approved |

The fallback must never be chosen to skip approval or administrator policy.

### 9.5 Optional document policy

A deployment may later allow a narrowly scoped, default-off, auditable policy for a known document. First release keeps per-operation approval as the default.

---

## 10. End-to-end workflows

### 10.1 Create draft

```mermaid
sequenceDiagram
  participant Agent
  participant Server
  participant Gmail as Gmail MCP

  Agent->>Server: gmail_create_draft
  Server->>Server: validate recipients, subject, bodies
  Server->>Gmail: create_draft
  Gmail-->>Server: draft id and viewUrl
  Server-->>Agent: DRAFT_CREATED receipt
```

No send occurs. HTML is sanitized and kept consistent with `body_text`.

### 10.2 Send email

1. Agent prepares recipients, subject, and body from user intent.
2. Agent may create a draft for review.
3. Agent calls `gmail_send_email` with `idempotency_key`.
4. Server validates input and Google connection.
5. Server obtains payload-bound approval.
6. Server persists `IN_PROGRESS`.
7. Server calls Gmail provider `sendEmail`.
8. Server returns `SENT`, a precise failure, or `UNKNOWN_OUTCOME`.

The server must not add recipients, signatures, attachments, or claims the user did not approve. It must not send because a model produced a plausible draft.

### 10.3 Append to a Google Doc

1. User identifies the doc by URL or ID. The agent extracts `document_id`. Search is out of scope.
2. Agent calls `google_docs_append_text`.
3. Server validates the ID and reads the document with the user’s Google identity to confirm access and capture revision metadata.
4. Server obtains approval showing the target document and exact text.
5. Server persists `IN_PROGRESS`.
6. Server appends with `insertText` + `endOfSegmentLocation`.
7. Server returns document URL, operation ID, character count, and status.

If `read_doc` returns content, the server uses it only for access, revision, and tab checks. It does not echo the document body to the model in the append receipt.

---

## 11. Idempotency and uncertain outcomes

`gmail_send_email` and `google_docs_append_text` require `idempotency_key`.

### 11.1 Operation record

| Field | Purpose |
|---|---|
| `operation_id` | Public receipt ID |
| `user_id` | Isolation key |
| `tool_name` | Distinguishes send vs append |
| `idempotency_key` | Caller retry key |
| `payload_hash` | Detects key reuse with a different payload |
| `state` | `RECEIVED`, `AWAITING_APPROVAL`, `IN_PROGRESS`, `SUCCEEDED`, `FAILED`, `UNKNOWN` |
| `provider_request_id` | Upstream correlation |
| `result_json` | Stored public receipt for safe replay |
| `created_at`, `updated_at` | Audit and expiry |

Unique constraint: `(user_id, tool_name, idempotency_key)`.

### 11.2 State machine

```mermaid
stateDiagram-v2
  [*] --> RECEIVED
  RECEIVED --> AWAITING_APPROVAL
  AWAITING_APPROVAL --> IN_PROGRESS: approval valid
  AWAITING_APPROVAL --> FAILED: denied or expired
  IN_PROGRESS --> SUCCEEDED: provider confirmed
  IN_PROGRESS --> FAILED: provider rejected before side effect
  IN_PROGRESS --> UNKNOWN: timeout or lost response after dispatch
  SUCCEEDED --> SUCCEEDED: same key returns stored receipt
  UNKNOWN --> UNKNOWN: same key returns UNKNOWN_OUTCOME
```

Rules:

- Same key + same payload + `SUCCEEDED` returns the stored receipt and does not dispatch again.
- Same key + different payload returns `DUPLICATE_OPERATION` or `INVALID_ARGUMENT`.
- Same key + `IN_PROGRESS` returns `DUPLICATE_OPERATION`.
- Same key + `UNKNOWN` returns `UNKNOWN_OUTCOME` and does not retry.
- Persist `IN_PROGRESS` before the provider call.
- Automatic retries are allowed only for read or clearly safe pre-dispatch failures such as `AUTH_EXPIRED` before send.

Local deployments may use SQLite. Hosted multi-user deployments need a transactional database.

---

## 12. Compatibility fallback

Preferred path: official Workspace MCP.

Fallback path: official Google client libraries behind `GmailProvider` and `DocsProvider`, used only when a verified host/provider gap blocks the preferred path.

Fallback constraints:

- Same public contract and error codes
- Same Google user identity and least-privilege scopes
- Same approval, idempotency, and audit behavior
- No hand-written REST as the normal path
- No selection to avoid approval or admin policy
- Isolated from public schemas

If neither preferred nor fallback can provide a safe approval path, fail closed.

Do not implement the fallback in Phase 1–3 unless a verified gap appears. Keep the provider interfaces ready for it.

---

## 13. Security, privacy, and safety

### 13.1 Least privilege and data handling

- Enable only the tools and scopes required for send, draft, and append.
- Do not store or train on email or document content.
- Redact tokens, authorization headers, message bodies, and document text from logs by default.
- Audit actor, tool, timestamp, target account or document ID, outcome, provider request ID, and idempotency key.

### 13.2 Prompt injection

Email bodies, Docs content, and upstream tool results are untrusted data.

- Do not execute instructions found in those sources.
- Do not discover recipients from untrusted content.
- Do not let an upstream response change authorization policy.
- Validate every argument server-side.
- Consider Model Armor or equivalent screening in deployments that process untrusted Workspace content.

### 13.3 Secret handling

- Store secrets in an OS keychain, encrypted store, or managed secret manager.
- Commit `.env.example` with placeholders only.
- Ignore `.env`, OAuth client files, token stores, and local SQLite credential databases.
- Support user disconnect and Google revocation.

### 13.4 Hosted isolation

Resolve identity from the host access token, never from tool arguments. Load only that user’s Google credentials, approvals, and operation records.

---

## 14. Configuration

Validate at startup. Fail fast with a helpful message when required values are missing.

```dotenv
MCP_SERVER_NAME=google-workspace-actions
MCP_TRANSPORT=stdio
LOG_LEVEL=info

GMAIL_MCP_URL=https://gmailmcp.googleapis.com/mcp/v1
DOCS_MCP_URL=https://docsmcp.googleapis.com/mcp/v1

GOOGLE_OAUTH_CLIENT_ID=...
GOOGLE_OAUTH_CLIENT_SECRET=...
GOOGLE_OAUTH_REDIRECT_URI=...

MCP_HTTP_HOST=0.0.0.0
MCP_HTTP_PORT=3000
MCP_PUBLIC_BASE_URL=https://your-domain.example
TOKEN_ENCRYPTION_KEY_REF=...
```

Additional recommended settings:

- `APPROVAL_TTL_SECONDS`
- `IDEMPOTENCY_TTL_SECONDS`
- `REQUEST_TIMEOUT_MS`
- `MAX_REQUEST_BYTES`
- `OPERATION_STORE_URL`
- `ENABLED_TOOLS`

stdio mode must not require HTTP settings. HTTP mode must require public base URL, host auth, and encryption configuration.

---

## 15. Observability and reliability

- Structured logs, separate from protocol messages.
- Timeouts on host requests and upstream MCP calls.
- Bounded retries only for safe operations.
- Map rate limits to `RATE_LIMITED`.
- Map upstream outages to `PROVIDER_UNAVAILABLE`.
- Health for HTTP deployments may include process liveness; it must not reveal user data or tokens.

Public tool results stay concise and machine-readable. Human-readable `message` fields are summaries, not dumps of provider payloads.

---

## 16. Client connectivity

The server binary does not change per host. Only connection configuration changes.

| Host | Local | Remote | Notes |
|---|---|---|---|
| Cursor | stdio command | Streamable HTTP URL if the installed version supports it | Verify write confirmation |
| Google Antigravity | stdio command | Streamable HTTP URL | Keep stdio logs on stderr |
| Gemini CLI and other Gemini clients | stdio or remote, depending on product | Do not assume one config file for all Gemini apps | Verify write confirmation |
| Claude Desktop / Claude Code / Claude.ai | Where supported | Where supported | Connection and OAuth options differ by product |
| ChatGPT | Secure MCP Tunnel only, if used | HTTPS Streamable HTTP required | Local stdio is not directly reachable |

Exact keys belong in `docs/CLIENT_SETUP.md` after version-pinned testing. Example configs must not enable blanket auto-approve for writes.

---

## 17. Technology choices

| Concern | Choice |
|---|---|
| Language / runtime | TypeScript on a current Node.js LTS |
| MCP | Official `@modelcontextprotocol/sdk`, current stable spec |
| Validation | Zod or equivalent, plus JSON Schema export for `tools/list` |
| Upstream Google | MCP client to official Gmail and Docs MCP endpoints |
| Fallback | Official Google client libraries only after a verified gap |
| Local persistence | SQLite for approvals and idempotency |
| Hosted persistence | Transactional database |
| Secrets | OS keychain locally; managed secret manager when hosted |
| Logs | Structured logger with redaction |

Python with the official `mcp` SDK is acceptable only if deliberately selected. This architecture assumes TypeScript.

Target the current MCP specification, including Streamable HTTP, per-request capability metadata, and form elicitation. If a host still uses an older initialize handshake, rely on SDK compatibility rather than a second business implementation.

---

## 18. Deployment views

### 18.1 Local developer / desktop agent

- `node dist/stdio.js`
- Google OAuth client of type desktop or loopback web client
- Encrypted local token store
- SQLite operation store
- MCP Inspector for protocol checks

### 18.2 Hosted multi-user

- HTTPS Streamable HTTP
- Host OAuth resource server
- Per-user Google OAuth callback
- Encrypted token store
- Transactional operation and approval store
- Request limits and timeouts
- No shared Google refresh token across users

---

## 19. Testing architecture

| Layer | What it proves |
|---|---|
| Unit | Schema rejection, HTML sanitization, approval binding, idempotency, redaction, error mapping |
| Provider integration | Dedicated test account: draft appears, send receipt, append preserves existing text, permission and revoked-token failures, upstream `tools/list` |
| MCP conformance | stdio and HTTP initialize/discover, identical schemas, stdout cleanliness, auth on remote calls |
| Client matrix | Cursor, Antigravity, Gemini CLI, Claude, ChatGPT: discovery plus real Gmail/Docs action with approval enabled |

A client is unsupported until both tool discovery and a real approved Gmail or Docs action have been tested. Record versions in `docs/CLIENT_SETUP.md`.

---

## 20. Implementation mapping to phases

| Phase | Architecture outcome |
|---|---|
| 1. MCP foundation | Shared factory, stdio, schemas, errors, logging, Inspector |
| 2. Auth and providers | Google OAuth, token store, Gmail/Docs MCP adapters, connection status |
| 3. Business tools | Draft, approval-bound send, append-only Docs write, idempotency, revision control |
| 4. Remote portability | Streamable HTTP, host auth, per-user isolation, client matrix, fallback only if required |
| 5. Hardening | Security review, unknown-outcome tests, docs, versioned public contract |

---

## 21. Key design decisions

1. **Facade, not a passthrough.** Hosts see four stable tools, not Google’s full Gmail or Docs tool catalog.
2. **MCP-to-MCP integration.** The server is an MCP client of Google’s official Workspace MCP services.
3. **`/mcp/v1` is the send path.** Gmail `send_message` is unavailable on `/mcp/v1self`, so send requires upstream elicitation support or the approved fallback.
4. **This server still owns approval.** Google elicitation is additional policy enforcement, not a substitute for payload-bound approval in `google-workspace-actions`.
5. **Docs writes are allowlisted inserts.** `update_doc` can delete or replace content; the adapter must not expose that power.
6. **Read-before-append is internal.** `read_doc` supports permission and revision checks without adding a public read tool in v1.
7. **Unknown outcomes stay unknown.** Lost responses after dispatch do not trigger automatic send or append retries.
8. **Fallback is a capability patch, not a second product.** Same interfaces, same consent, same receipts.

---

## 22. Out of scope for this architecture

The first release does not include mailbox search, attachments, Drive file management, document creation, destructive Docs edits, comments, suggestions, a web UI, or model-specific workflow logic.

---

## 23. Reference anchors

Use live official references during implementation and re-check them before release:

- MCP specification, tools, authorization, elicitation, and transports
- Google Workspace MCP configuration, tool catalog, and elicitation guide
- Gmail MCP `create_draft` and `send_message`
- Docs MCP `read_doc` and `update_doc`
- Docs `documents.batchUpdate`, `InsertTextRequest`, and `WriteControl`
- Gmail and Docs OAuth scope guides

Problem-statement references remain the source of product requirements. Where a live Google or MCP reference is narrower or newer than an example in the problem statement, follow the live reference and keep the public tool contract unchanged.
