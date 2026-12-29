# Implementation Plan: Cross-Agent Google Workspace MCP Server

**Project:** `google-workspace-actions-mcp`  
**Server name:** `google-workspace-actions`  
**Document type:** Implementation plan  
**Status:** Ready to execute  
**Derived from:** `problemStatement.md` and `architecture.md` (reviewed 29 December 2026)

This plan turns the product requirements and architecture into sequenced engineering work. Public tool names, schemas, result envelopes, and error codes stay stable even if Google’s upstream MCP tools change. Implementers should follow `architecture.md` for design decisions and `problemStatement.md` for product acceptance.

---

## 1. Objective

Deliver one portable TypeScript MCP server that any compatible agent host can use to:

1. Create a Gmail draft in the authenticated user’s account.
2. Send an email from that account only after payload-bound user approval.
3. Append plain text to an existing Google Doc without replacing or deleting existing content, also after approval.

The same binary and tool contract must work over stdio and Streamable HTTP. Client differences are configuration, documented capability gaps, and fail-closed behavior.

**Primary backend:** official Google Workspace MCP services (`gmailmcp.googleapis.com` and `docsmcp.googleapis.com`).  
**Fallback:** official Google client libraries only after a verified host or provider capability gap, and only with the same consent, identity, idempotency, and output contract.

---

## 2. Locked decisions

These decisions are already made. Do not reopen them during implementation unless a live Google or MCP reference forces a narrower constraint.

| Decision | Implementation rule |
|---|---|
| Language | TypeScript on a current Node.js LTS. Python is out of scope unless the team deliberately switches. |
| MCP SDK | Official `@modelcontextprotocol/sdk`, current stable specification. |
| Public facade | Four stable tools. Do not expose Google’s full Gmail or Docs tool catalog. |
| Integration | This server is an MCP client of Google Workspace MCP. Hand-written Gmail/Docs REST is not the normal path. |
| Send path | Gmail `send_message` exists only on `/mcp/v1`. Do not use `/mcp/v1self` for send. |
| Approval | This server still owns payload-bound approval. Google elicitation is additional policy, not a substitute. A caller-supplied `confirmed: true` is never approval. |
| Docs writes | Adapter allowlists `insertText` with `endOfSegmentLocation` only. Reject `deleteContentRange`, `replaceAllText`, and other non-insert requests. |
| Internal read | `read_doc` is used for access, revision, and tab checks. It is not a first-release public tool. |
| Unknown outcomes | Persist `IN_PROGRESS` before dispatch. Lost responses after send or append return `UNKNOWN_OUTCOME`. Do not auto-retry. |
| Fallback | Do not implement `google-api-fallback/` in Phases 1–3 unless a verified gap appears. Keep provider interfaces ready. |
| Host branching | Never branch business behavior on host product name. |
| Trust boundaries | Host-to-server auth is separate from server-to-Google OAuth. Never forward tokens across audiences. |

---

## 3. Target repository layout

Create this structure. Minor path adjustments are allowed if the separation of concerns is preserved.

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
package.json
problemStatement.md
architecture.md
implementation-plan.md
```

Shared factory:

```text
createServer(config, deps) -> McpServer
registerTools(server, deps)
```

`deps` injects providers, approval service, operation store, token store, and logger. Tests substitute fakes at this boundary. Both stdio and Streamable HTTP entrypoints must call the same factory.

---

## 4. Prerequisites before coding

Complete these before Phase 2. Phase 1 can start in parallel with Google Cloud setup.

### 4.1 Local toolchain

- Current Node.js LTS and a package manager (`npm`, `pnpm`, or `yarn`).
- TypeScript, test runner, and linter.
- MCP Inspector for stdio protocol checks.
- A dedicated test Google account and a test Google Doc. Do not use a production mailbox or document for automated write tests.

### 4.2 Google Cloud project

1. Create or select a Google Cloud project.
2. Enable:
   - `gmail.googleapis.com` and `gmailmcp.googleapis.com`
   - `docs.googleapis.com` and `docsmcp.googleapis.com`
3. Configure an OAuth consent screen for the test users.
4. Create a pre-registered OAuth client marked for AI-powered agents (**Use this client for an AI-powered agent**). Google’s authorization server does not support Dynamic Client Registration.
5. For local stdio, use a desktop or loopback web client with a local redirect URI.
6. For hosted HTTP, add the server-hosted callback URI bound to `MCP_PUBLIC_BASE_URL`.

### 4.3 Scope verification

Re-check live Google Workspace MCP tool references before requesting scopes. Current narrowest plan:

| Public tool | Upstream tool | Preferred scopes |
|---|---|---|
| `gmail_send_email` | `send_message` | `https://www.googleapis.com/auth/gmail.send` |
| `gmail_create_draft` | `create_draft` | `https://www.googleapis.com/auth/gmail.drafts.create` if accepted; otherwise the narrowest draft scope Google currently accepts |
| `google_docs_append_text` read | `read_doc` | `https://www.googleapis.com/auth/documents.readonly` or `documents` |
| `google_docs_append_text` write | `update_doc` | `https://www.googleapis.com/auth/documents` |

If both draft and send are enabled, request the union of the draft scope and `gmail.send`. Do not request `https://mail.google.com/`, `gmail.modify`, `gmail.readonly`, `drive`, or `drive.readonly` for the first-release feature set.

### 4.4 Live references to re-check at the start of each phase

- MCP specification, tools, authorization, elicitation, and transports
- Google Workspace MCP configuration, tool catalog, and elicitation guide
- Gmail MCP `create_draft` and `send_message`
- Docs MCP `read_doc` and `update_doc`
- Docs `documents.batchUpdate`, `InsertTextRequest`, and `WriteControl`
- Gmail and Docs OAuth scope guides

Where a live reference is narrower or newer than an example in the problem statement, follow the live reference and keep the public tool contract unchanged.

---

## 5. Phase overview

| Phase | Outcome | Depends on |
|---|---|---|
| 1. MCP foundation | Shared factory, stdio, schemas, errors, logging, Inspector | Toolchain |
| 2. Auth and providers | Google OAuth, token store, Gmail/Docs MCP adapters, connection status | Phase 1, Google Cloud project |
| 3. Business tools | Draft, approval-bound send, append-only Docs write, idempotency, revision control | Phase 2 |
| 4. Remote portability | Streamable HTTP, host auth, per-user isolation, client matrix | Phase 3 |
| 5. Hardening and release | Security review, unknown-outcome tests, docs, versioned public contract | Phase 4 |

Do not start Phase 3 write tools until Phase 2 can authenticate a test user and discover upstream Gmail and Docs tools. Do not mark a client supported in Phase 4 until both tool discovery and a real approved Gmail or Docs action have been tested.

---

## 6. Phase 1 — MCP foundation

**Goal:** A stdio MCP server that registers the public tool surface with validated schemas, normalized errors, and structured logging, even if handlers still return stubbed or `CAPABILITY_UNAVAILABLE` results.

### 6.1 Scaffold

- [ ] Initialize `package.json` with TypeScript, Node LTS engines, and scripts: `build`, `start:stdio`, `test`, `lint`.
- [ ] Add `@modelcontextprotocol/sdk`, Zod (or equivalent), a structured logger, and a test runner.
- [ ] Add `.gitignore` covering `node_modules/`, `dist/`, `.env`, OAuth client files, token stores, and local SQLite databases.
- [ ] Add `.env.example` with placeholders only.
- [ ] Add `src/config/env.ts` that validates required settings at startup and fails fast with a helpful message.
- [ ] stdio mode must not require HTTP settings.

### 6.2 Shared core

- [ ] Implement `src/types/contracts.ts` with public tool names, input types, result envelope, and error codes.
- [ ] Implement `src/observability/errors.ts` mapping policy and validation failures to:
  - `AUTH_REQUIRED`
  - `AUTH_EXPIRED`
  - `INSUFFICIENT_SCOPE`
  - `PERMISSION_DENIED`
  - `INVALID_ARGUMENT`
  - `APPROVAL_REQUIRED`
  - `APPROVAL_EXPIRED`
  - `DUPLICATE_OPERATION`
  - `REVISION_CONFLICT`
  - `RATE_LIMITED`
  - `PROVIDER_UNAVAILABLE`
  - `UNKNOWN_OUTCOME`
  - `CAPABILITY_UNAVAILABLE`
- [ ] Implement `src/observability/logger.ts`. In stdio mode, write diagnostics only to `stderr`. Redact tokens, authorization headers, message bodies, and document text by default.
- [ ] Implement `src/server/create-server.ts` with server name `google-workspace-actions` and a semantic version.
- [ ] Implement `src/server/register-tools.ts`. Expose only tools that are implemented and enabled.
- [ ] Implement `src/server/transports/stdio.ts`. `stdout` carries only MCP protocol messages.

### 6.3 Public schemas and annotations

Register JSON Schema inputs with `additionalProperties: false` exactly as specified in `problemStatement.md` sections 7.1–7.4 and `architecture.md` section 7.

| Tool | Annotations |
|---|---|
| `gmail_create_draft` | `readOnlyHint: false`, `destructiveHint: false`, `idempotentHint: false`, `openWorldHint: false` |
| `gmail_send_email` | `readOnlyHint: false`, `destructiveHint: true`, `idempotentHint: false`, `openWorldHint: true` |
| `google_docs_append_text` | `readOnlyHint: false`, `destructiveHint: false`, `idempotentHint: false`, `openWorldHint: true` |
| `google_workspace_connection_status` | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false` |

Until Phase 3, handlers may reject calls with a clear not-yet-implemented or `CAPABILITY_UNAVAILABLE` result. They must still validate inputs.

### 6.4 Validation stubs

- [ ] `src/validation/email.ts`: malformed addresses, empty recipient lists, blank subjects, oversized bodies, unknown fields.
- [ ] `src/validation/document.ts`: missing or empty `document_id`, empty or oversized `text`, invalid `separator`, invalid `idempotency_key` length.
- [ ] `src/validation/html.ts`: sanitize `body_html` and keep it consistent with `body_text`. Treat both bodies as content, not Markdown.

Repeat critical validation in the business layer, not only at the schema boundary.

### 6.5 Phase 1 tests and exit criteria

- [ ] Unit tests reject invalid inputs for every tool.
- [ ] MCP Inspector initializes over stdio and lists the enabled tools with valid JSON Schema.
- [ ] `stdout` stays free of diagnostic output.
- [ ] Startup fails with a helpful message when required config is missing.

**Phase 1 is done when** a developer can build the server, launch it over stdio, discover tools in MCP Inspector, and see schema validation and redacted logs.

---

## 7. Phase 2 — Google Workspace authentication and providers

**Goal:** The server can authenticate a test Google user, store credentials securely, connect to official Gmail and Docs MCP endpoints, and report connection status.

### 7.1 Configuration

Add and validate:

```dotenv
MCP_SERVER_NAME=google-workspace-actions
MCP_TRANSPORT=stdio
LOG_LEVEL=info

GMAIL_MCP_URL=https://gmailmcp.googleapis.com/mcp/v1
DOCS_MCP_URL=https://docsmcp.googleapis.com/mcp/v1

GOOGLE_OAUTH_CLIENT_ID=...
GOOGLE_OAUTH_CLIENT_SECRET=...
GOOGLE_OAUTH_REDIRECT_URI=...
```

Also support `APPROVAL_TTL_SECONDS`, `IDEMPOTENCY_TTL_SECONDS`, `REQUEST_TIMEOUT_MS`, `MAX_REQUEST_BYTES`, `OPERATION_STORE_URL`, and `ENABLED_TOOLS`.

### 7.2 Google OAuth and token store

- [ ] Implement `src/auth/google-oauth.ts`:
  - Authorization code flow with PKCE where the client type requires it.
  - `access_type=offline` and refresh-token storage.
  - `prompt=consent` when a refresh token is missing after a previous grant.
  - Local loopback redirect for stdio first-run consent.
- [ ] Implement `src/auth/token-store.ts`:
  - Encrypt tokens at rest. Locally, prefer the OS keychain or an encrypted local store.
  - Bind each Google credential set to the local user identity.
  - Support disconnect and revocation.
  - Never log access tokens, refresh tokens, client secrets, or authorization codes.
- [ ] Never accept a Google access token as a token for this MCP server.
- [ ] Never use a shared personal-Gmail service account.

### 7.3 Upstream MCP client

- [ ] Implement `src/providers/google-workspace-mcp/mcp-upstream-client.ts`:
  - MCP client over Streamable HTTP to the official endpoints.
  - Send protocol metadata on every request. Workspace MCP is stateless.
  - Accept JSON or SSE responses.
  - Declare form elicitation capability on every upstream `tools/call`.
- [ ] Allowlist upstream tools. Even though Gmail MCP exposes many mailbox tools, call only `create_draft` and `send_message`.
- [ ] Implement `gmail-mcp-client.ts` and `docs-mcp-client.ts`.
- [ ] Implement `elicitation-bridge.ts` to keep Google `requestState` and original upstream arguments unchanged across retries.
- [ ] Discover upstream tools and record current schemas in provider contract tests.

Verified upstream facts as of 29 December 2026:

- Gmail `send_message` exists only on `/mcp/v1`.
- Gmail `create_draft` exists on both `/mcp/v1` and `/mcp/v1self`.
- Docs exposes only `read_doc` and `update_doc`.
- `update_doc` accepts a `documents.batchUpdate` JSON body, including `writeControl`.

### 7.4 Provider interfaces

Implement interfaces in `src/providers/gmail-provider.ts` and `src/providers/docs-provider.ts`:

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

Tool handlers must depend on these interfaces, not on Google SDK objects or raw HTTP response structures.

Map provider and Google errors:

- `UserDeniedAction` → failed result that tells the agent to stop
- `AdminPolicyBlock` → `PERMISSION_DENIED` with an administrator-policy message
- Missing upstream elicitation capability → `CAPABILITY_UNAVAILABLE`
- Rate limits → `RATE_LIMITED`
- Upstream outages → `PROVIDER_UNAVAILABLE`
- Expired or revoked credentials → `AUTH_EXPIRED`

### 7.5 Connection status tool

- [ ] Implement `google_workspace_connection_status`.
- [ ] Report whether Gmail and Docs are connected and which public tools are enabled.
- [ ] Return the account email only if disclosure is authorized.
- [ ] Never return tokens, refresh tokens, OAuth secrets, or sensitive account data.

### 7.6 Phase 2 tests and exit criteria

- [ ] A test user can complete Google consent and reconnect after disconnect.
- [ ] Connection status reflects connected and disconnected states.
- [ ] Upstream `tools/list` succeeds against Gmail and Docs MCP with the test account.
- [ ] Expired or revoked credentials map to `AUTH_EXPIRED`.
- [ ] Logs contain no tokens.

**Phase 2 is done when** the stdio server can authenticate the test user, report connection status, and call upstream tool discovery through the provider adapters.

---

## 8. Phase 3 — Business tools

**Goal:** Draft, approval-bound send, and append-only Docs write work through the shared handler pipeline, with idempotency and concurrent-update protection.

### 8.1 Shared handler pipeline

Every tool handler follows this order:

1. Resolve authenticated principal.
2. Validate input against the public schema, then again in the business layer.
3. Check Google connection and required scopes.
4. For writes that require approval, obtain or verify a payload-bound approval.
5. Claim the idempotency key and persist `IN_PROGRESS` before any external dispatch.
6. Call the provider interface.
7. Persist terminal state and return the public envelope.

Handlers never import Google SDK types or upstream MCP response objects.

Success envelope:

```json
{
  "success": true,
  "operation_id": "op_...",
  "status": "SENT",
  "message": "Email sent successfully.",
  "data": {}
}
```

Failure envelope:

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

### 8.2 Persistence for approvals and idempotency

Local deployments may use SQLite. Implement:

- [ ] `src/approvals/approval-service.ts`
- [ ] `src/idempotency/operation-store.ts`

Approval record fields:

- approval ID
- user ID
- tool name
- SHA-256 of the canonical payload
- expiry
- consumption state

Canonical send payload: `to`, `cc`, `bcc`, `subject`, `body_text`, `body_html`, `reply_to`, `thread_id`.  
Canonical append payload: `document_id`, `tab_id`, `separator`, `text`.  
Any change invalidates the approval. Approvals are single-use. Consume the approval in the same transaction that claims the idempotency key.

Operation record fields:

- `operation_id`, `user_id`, `tool_name`, `idempotency_key`, `payload_hash`
- `state`: `RECEIVED`, `AWAITING_APPROVAL`, `IN_PROGRESS`, `SUCCEEDED`, `FAILED`, `UNKNOWN`
- `provider_request_id`, `result_json`, `created_at`, `updated_at`

Unique constraint: `(user_id, tool_name, idempotency_key)`.

Idempotency rules:

- Same key + same payload + `SUCCEEDED` returns the stored receipt and does not dispatch again.
- Same key + different payload returns `DUPLICATE_OPERATION` or `INVALID_ARGUMENT`.
- Same key + `IN_PROGRESS` returns `DUPLICATE_OPERATION`.
- Same key + `UNKNOWN` returns `UNKNOWN_OUTCOME` and does not retry.
- Automatic retries are allowed only for reads or clearly safe pre-dispatch failures such as `AUTH_EXPIRED` before send.

### 8.3 Approval flow

Approval sources, in order:

1. MCP server-driven form elicitation from this server to the host. The prompt shows recipients, subject, and body for email, or document ID/URL and exact append text for Docs.
2. A host-specific per-tool confirmation gate, allowed only after that host has been tested and documented for the specific tool.
3. Otherwise disable the write tool and return `CAPABILITY_UNAVAILABLE`.

This server is both an elicitation server toward the host and an elicitation client toward Gmail and Docs MCP.

Bridge rules:

- If Google returns `InputRequiredResult`, relay or re-elicit Google confirmation. Do not let the model answer either prompt.
- If the host cannot complete Google’s elicitation, do not switch to `/mcp/v1self` for send.
- If Google policy already collected approval, still keep this server’s payload-bound approval unless a later reviewed design proves the two prompts can be safely composed.
- If the user denies, stop. Do not retry with another write tool.
- If the current host cannot safely approve `gmail_send_email` or `google_docs_append_text`, omit or disable that tool for the session.

First release keeps per-operation approval as the default. A narrowly scoped document policy remains default-off and out of the first implementation unless explicitly requested later.

### 8.4 `gmail_create_draft`

- [ ] Validate recipients, subject, and bodies.
- [ ] Sanitize HTML if supplied.
- [ ] Call Gmail provider `createDraft`. Never send.
- [ ] Map public fields to upstream `create_draft`: `to`/`cc`/`bcc`, `subject`, `body_text` → `body`, `body_html` → `htmlBody`.
- [ ] Do not set `attachments` or `includeSignature`.
- [ ] If `reply_to` cannot be set by the upstream tool, fail with `CAPABILITY_UNAVAILABLE` or a documented provider limitation. Do not silently drop the field.
- [ ] Return draft identifier and Gmail URL when available. Strip bodies, snippets, and raw MIME from public results.
- [ ] Status: `DRAFT_CREATED`.

### 8.5 `gmail_send_email`

- [ ] Require `idempotency_key`.
- [ ] Obtain payload-bound approval showing the exact recipient list, subject, and body.
- [ ] Persist `IN_PROGRESS` before dispatch.
- [ ] Call Gmail provider `sendEmail` / upstream `send_message`.
- [ ] Use `thread_id` → `replyThreadId` only when the caller supplied it.
- [ ] Do not send by `draftId` in the first release.
- [ ] Do not add recipients, signatures, attachments, or claims the user did not approve.
- [ ] Return message ID, thread ID when available, sender account, timestamp, and Gmail URL when available.
- [ ] If the provider outcome is uncertain, return `UNKNOWN_OUTCOME` and do not retry.

### 8.6 `google_docs_append_text`

- [ ] Require an existing `document_id`. Do not create a document.
- [ ] Read the document with the user’s Google identity to confirm access and capture revision metadata. Do not echo the document body in the append receipt.
- [ ] Obtain approval showing the target document and exact text.
- [ ] Apply separator: `newline` → `\n`, `blank_line` → `\n\n` (default), `none` → empty.
- [ ] Treat `text` as plain text. Do not interpret Markdown.
- [ ] Construct one `update_doc` call whose only request is `insertText` at `endOfSegmentLocation`, optionally with `tabId`.
- [ ] Prefer `writeControl.requiredRevisionId` from the preceding `read_doc`. Prefer `requiredRevisionId` over `targetRevisionId`.
- [ ] On revision conflict, re-read and retry only when the operation record proves the append was not applied. Otherwise return `REVISION_CONFLICT`.
- [ ] Reject any constructed batch that contains non-insert requests.
- [ ] Do not compute a manual end index unless `endOfSegmentLocation` is unavailable.
- [ ] Return document ID, URL, operation ID, appended character count, and completion status.

Example upstream body:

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

### 8.7 Phase 3 tests and exit criteria

Unit:

- [ ] No provider action occurs without valid approval for send and append.
- [ ] Approvals become invalid when recipients, subject, body, document ID, or appended text changes.
- [ ] Repeated idempotency keys do not cause duplicate external actions.
- [ ] HTML sanitization works if HTML is supported.
- [ ] Secrets and message/document content are redacted from logs.
- [ ] Provider errors map to public MCP error codes.

Provider integration, using the dedicated test account and test document:

- [ ] Create a Gmail draft and verify it appears in Drafts and is not sent.
- [ ] Send an email to a controlled test mailbox only after approval; verify message ID and delivery metadata.
- [ ] Append text to the test Google Doc; verify pre-existing text remains unchanged and new text appears at the end.
- [ ] Document permission failures surface as `PERMISSION_DENIED`.
- [ ] Concurrent revision changes are detected or safely handled.

**Phase 3 is done when** a local stdio session can create a draft, send an approved email, and append approved text to the test document, with idempotent retries returning stored receipts.

---

## 9. Phase 4 — Remote deployment and portability

**Goal:** The same tools and business logic are available over Streamable HTTP, with host authentication, per-user isolation, and a verified client matrix.

### 9.1 Streamable HTTP transport

- [ ] Implement `src/server/transports/streamable-http.ts`.
- [ ] Expose a stable endpoint, preferably `/mcp`.
- [ ] Require HTTPS outside local development.
- [ ] Do not make legacy SSE the only remote transport.
- [ ] Apply request size limits, timeouts, and safe session handling.
- [ ] Reuse the same `createServer` / `registerTools` objects as stdio.
- [ ] HTTP mode must require `MCP_PUBLIC_BASE_URL`, host auth, and encryption configuration:

```dotenv
MCP_HTTP_HOST=0.0.0.0
MCP_HTTP_PORT=3000
MCP_PUBLIC_BASE_URL=https://your-domain.example
TOKEN_ENCRYPTION_KEY_REF=...
```

### 9.2 Host authentication and isolation

- [ ] Implement `src/auth/host-auth.ts`.
- [ ] Treat the HTTP server as an OAuth 2.1 resource server: publish protected-resource metadata, validate audience-bound bearer tokens, and reject missing or invalid tokens with 401.
- [ ] Resolve identity from the host access token, never from tool arguments.
- [ ] Bind Google OAuth callback to the already authenticated host user.
- [ ] Isolate credentials, approvals, and operation records by user on every request.
- [ ] A request must never select another user’s credentials by email, tenant ID, or credential handle.
- [ ] Use a transactional database for hosted approvals and idempotency.
- [ ] Health checks may include process liveness. They must not reveal user data or tokens.

### 9.3 Client compatibility matrix

Test current supported versions. A row is unsupported until both tool discovery and a real approved Gmail or Docs action have been tested.

| Client/host | stdio | Streamable HTTP | Approval behavior |
|---|---:|---:|---|
| Cursor | Required | Required | Verify write confirmation |
| Google Antigravity | Required | Required | Verify elicitation/confirmation |
| Gemini CLI | Required | Required | Verify write confirmation |
| Claude Desktop / Claude Code | Required where supported | Required where supported | Verify permissions/confirmation |
| ChatGPT | Via Secure MCP Tunnel only, if used | Required | Verify custom MCP write approval |

Record exact application versions and configuration steps in `docs/CLIENT_SETUP.md`. Example configs must not enable blanket auto-approve for writes. In stdio mode, keep all logs on `stderr`.

Capability matrix for writes:

| Host elicitation | Verified host tool gate | Google `/mcp/v1` elicitation possible | Send / append behavior |
|---|---|---|---|
| Yes | Optional | Yes | Preferred path |
| No | Yes, documented | No | Official client-library fallback only after the verified host gate, with the same approval record |
| No | No | Any | Disable write tool, `CAPABILITY_UNAVAILABLE` |
| Yes | Any | Google returns `MissingRequiredClientCapability` | Treat as capability gap; fallback only if verified and approved |

### 9.4 Fallback decision gate

Implement `src/providers/google-api-fallback/` only if a documented client or provider capability gap blocks the preferred path.

If implemented, the fallback must:

- Use official Google client libraries, not hand-written REST as the normal path
- Preserve the same public contract, error codes, Google identity, and least-privilege scopes
- Preserve the same approval, idempotency, and audit behavior
- Never be selected to skip approval or administrator policy
- Stay isolated from public schemas

If neither preferred nor fallback can provide a safe approval path, fail closed.

### 9.5 Phase 4 tests and exit criteria

- [ ] Initialize successfully over Streamable HTTP.
- [ ] Return the same tool names and schemas as stdio.
- [ ] Unauthenticated remote calls are rejected.
- [ ] Two hosted users cannot read or use each other’s Google credentials, approvals, or operation records.
- [ ] At least two MCP hosts can discover tools and complete one approved Gmail or Docs action.
- [ ] Compatibility results, including unsupported combinations, are recorded.

**Phase 4 is done when** a hosted HTTPS instance exposes the same tools, enforces host auth and per-user isolation, and the client matrix has verified results for the required hosts.

---

## 10. Phase 5 — Hardening and release

**Goal:** The server is safe to release, documented, and versioned.

### 10.1 Hardening tests

- [ ] Approval denial, expiry, and payload change
- [ ] Credential revocation and reconnect
- [ ] Duplicate idempotency keys
- [ ] Rate limits mapped to `RATE_LIMITED`
- [ ] Upstream outages mapped to `PROVIDER_UNAVAILABLE`
- [ ] Lost provider response after dispatch mapped to `UNKNOWN_OUTCOME` with no automatic retry
- [ ] Host without elicitation or a verified gate cannot send or append
- [ ] Prompt-injection style arguments are validated server-side and do not change recipients or authorization policy
- [ ] Secret files are absent from git history and sample configs

### 10.2 Security and privacy review

Confirm:

- Least-privilege scopes only
- No mailbox-wide or Drive-wide scopes for the first-release feature set
- Tokens encrypted at rest and redacted from logs
- Email bodies and document text treated as untrusted data
- No automatic recipient discovery from untrusted content
- Audit logs include actor, tool, timestamp, target account or document ID, outcome, provider request ID, and idempotency key
- Full email body or appended document text is not logged unless a separate explicit audit policy requires it
- Users can revoke Google access and disconnect

Consider Model Armor or equivalent screening only as a deployment option for untrusted Workspace content. It is not required to ship the first release.

### 10.3 Documentation

- [ ] `README.md`: local setup, build, stdio run, HTTP run, test commands
- [ ] `docs/CLIENT_SETUP.md`: verified Cursor, Antigravity, Gemini, Claude, and ChatGPT connection instructions
- [ ] `docs/AUTHENTICATION.md`: Google OAuth, host auth, token storage, revocation
- [ ] `docs/SECURITY.md`: approval model, least privilege, redaction, isolation, fail-closed behavior
- [ ] Short demo: one approved email send and one approved append to the test Google Doc

### 10.4 Release

- [ ] Re-check live MCP and Google Workspace references.
- [ ] Tag and version the release.
- [ ] Freeze public tool names and schemas for backward compatibility.

**Phase 5 is done when** all acceptance criteria in section 12 are true.

---

## 11. Cross-cutting workstreams

These run alongside the phases rather than as a separate phase.

### 11.1 Testing layers

| Layer | What it proves | When |
|---|---|---|
| Unit | Schema rejection, HTML sanitization, approval binding, idempotency, redaction, error mapping | Phases 1–3 |
| Provider integration | Draft appears, send receipt, append preserves existing text, permission and revoked-token failures, upstream `tools/list` | Phases 2–3 |
| MCP conformance | stdio and HTTP initialize/discover, identical schemas, stdout cleanliness, auth on remote calls | Phases 1 and 4 |
| Client matrix | Discovery plus real Gmail/Docs action with approval enabled | Phase 4 |

### 11.2 Observability

- Structured logs, separate from protocol messages
- Timeouts on host requests and upstream MCP calls
- Bounded retries only for safe operations
- Concise public `message` fields; do not dump provider payloads

### 11.3 Configuration discipline

- Environment-based configuration, validated at startup
- No real credentials in source, docs, or sample client configuration
- `.env.example` with placeholders
- Secret files in `.gitignore`

---

## 12. Acceptance criteria

The project is complete when all of the following are true:

1. A developer can start the server locally using stdio and connect it to Cursor and Antigravity without changing source code.
2. A hosted instance can expose the same MCP tools through Streamable HTTP over HTTPS.
3. The server can authenticate a Google user and bind each operation to that user’s Workspace identity.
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

---

## 13. Deliverables

- Working TypeScript MCP server source code
- stdio and Streamable HTTP transport implementations sharing the same tool handlers
- Gmail and Docs provider adapters using official Google Workspace MCP services as the primary backend
- Secure Google OAuth and credential storage
- Approval and idempotency components
- `.env.example` and `.gitignore`
- Unit, integration, MCP conformance, and client compatibility tests
- `README.md` with local setup and run instructions
- `docs/CLIENT_SETUP.md`, `docs/AUTHENTICATION.md`, and `docs/SECURITY.md`
- A short demo showing one email send and one append to an existing test Google Doc

---

## 14. Suggested execution order

Use this order inside each phase so later work has a stable foundation.

1. Scaffold, config validation, logger, error codes, result envelope
2. Shared server factory and stdio transport
3. Public schemas, annotations, and input validation
4. Google OAuth, token store, and connection status
5. Upstream MCP client, allowlists, and provider adapters
6. Approval service and operation store
7. `gmail_create_draft`
8. `gmail_send_email` with elicitation bridge
9. `google_docs_append_text` with read-before-append and revision control
10. Streamable HTTP, host auth, and per-user stores
11. Client matrix and fallback decision
12. Hardening, docs, demo, and versioned release

---

## 15. Risks to watch during implementation

| Risk | What to do |
|---|---|
| A client lacks elicitation or a verified write gate | Disable the write tool and return `CAPABILITY_UNAVAILABLE`. Do not send or append silently. |
| Google changes an upstream MCP tool schema | Keep upstream shapes inside adapters. Update contract tests. Keep the public tool contract unchanged. |
| Email is sent to the wrong recipient | Exact-payload approval, recipient validation, draft-first option. |
| Send or append response is lost after Google accepted the action | Persist `IN_PROGRESS` before dispatch. Return `UNKNOWN_OUTCOME`. Do not auto-retry. |
| Concurrent editing changes the document | Use `requiredRevisionId`. Re-read on conflict. Retry only if the append is proven not to have been applied. |
| OAuth token leakage | Encrypted storage, redaction, least privilege, revocation. |
| Prompt injection in email or document content | Treat retrieved content as data. Validate arguments server-side. |
| User or tenant credential mix-up | Resolve identity from the host token. Isolate stores by user. Add isolation tests. |
| Temptation to use `/mcp/v1self` or REST to skip elicitation | Forbidden. Send requires `/mcp/v1` or a verified fallback that still requires approval. |

---

## 16. Out of scope for this plan

Do not implement these in the first release:

- Gmail read, search, summarize, label, delete, archive, or mailbox management
- Non-Google or arbitrary SMTP sending
- Drive file management
- Creating, renaming, moving, sharing, or deleting Google Docs
- Replacing, rewriting, clearing, or deleting existing document content
- Complex layout, tables, images, comments, or suggestions
- Email attachments
- Web UI or agent-specific frontend
- Model-specific workflow logic
- Storing or training on email or document content
- Public document or mailbox search tools

If the agent cannot unambiguously identify the target document, it must ask the user. Document search remains out of scope.

---

## 17. Definition of done

A user can connect the same server to two or more MCP-compatible agent clients, authenticate their Google account, and ask either client to send an approved email or append approved text to an existing Google Doc. The server performs the action through the user’s Google Workspace identity, returns a verifiable result, does not duplicate operations on retries, and does not expose credentials or existing document or email content unnecessarily.

The server’s behavior and tool contract remain the same regardless of which model powers the agent.
