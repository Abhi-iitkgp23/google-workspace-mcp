# Architecture: Generic Google Workspace MCP Server

**Project:** `google-workspace-mcp`  
**Server name:** `google-workspace-mcp`  
**Document type:** Implementation architecture  
**Status:** Implemented  
**Derived from:** `problemStatement.md` (reviewed 30 December 2026)

This document turns the product problem statement into a concrete system design. Public tool names, schemas, result envelopes, and error codes stay stable. Google API request and response shapes stay behind service adapters.

---

## 1. Purpose and design intent

Build one portable MCP server that any compatible agent host can use to:

1. Create a Gmail draft in the authenticated user's account.
2. Send an email from that account.
3. Append content to an existing Google Doc without replacing existing content.

The server is agent-agnostic. Cursor, Antigravity, Claude, Gemini-based clients, ChatGPT, and future MCP hosts connect through standard MCP transports and the same tool contract.

The backend is the official Gmail API and Google Docs API, accessed through the maintained `googleapis` Node.js client. The server is not an MCP client of Google's hosted Workspace MCP services.

---

## 2. Architectural principles

| Principle | Design consequence |
|---|---|
| MCP is the public contract | Agents discover and call tools. They never receive Google API objects or OAuth tokens. |
| Google APIs are implementation details | Handlers call `GmailService` and `GoogleDocsService`. MIME, Base64URL, and `batchUpdate` stay in adapters. |
| Authentication is not an agent responsibility | `CredentialProvider.getGoogleCredentials(principal)` owns tokens. Tool schemas never include tokens. |
| Draft and send stay separate | `gmail_create_draft` never sends. `gmail_send_email` never silently creates a draft. |
| Append is non-destructive | Docs writes use `insertText` with `endOfSegmentLocation` only. |
| Side effects are explicit | Tool descriptions and MCP annotations mark writes as non-read-only. Send is described as an immediate external action. |
| Fail closed on auth | Missing configuration, missing consent, or failed refresh returns a structured error. |
| No blind write retries | Timeouts after a send, draft create, or append are treated as ambiguous. The server does not replay the write. |
| Least privilege | Gmail uses `gmail.compose`. Docs uses `documents` because V1 edits arbitrary existing docs by ID. |
| Shared business core | stdio, Streamable HTTP, and the Vercel adapter share the same tools, validation, auth, and services. |

---

## 3. System context

```text
AI Agent / MCP Client
        |
        | Model Context Protocol (stdio or Streamable HTTP)
        v
Generic Google Workspace MCP Server
        |
        +-- CredentialProvider / Google OAuth
        |
        +--------------------+
        |                    |
        v                    v
   Gmail API           Google Docs API
```

---

## 4. Logical layers

```text
src/
  index.ts
  config/
  auth/
    googleOAuth
    tokenStore
    credentialProvider
  mcp/
    server
    tools/
    transports/
      stdio
      http
      vercelHandler
  integrations/
    gmail/
      gmailClient
      mimeBuilder
    googleDocs/
      docsClient
  validation/
  errors/
  logging/
  cli/
api/
  health.ts
  mcp.ts
```

Responsibilities:

- **MCP handlers** validate input, resolve credentials, call a service, and map the result to a stable DTO.
- **Services** own Google API calls and map Google failures to application error codes.
- **CredentialProvider** loads, refreshes, and returns credentials for a principal.
- **TokenStore** persists credentials. The file-backed encrypted store is the V1 default and can be replaced.

---

## 5. Public tool contract

### 5.1 `gmail_create_draft`

Creates a Gmail draft and does not send it.

Inputs: `to`, `cc`, `bcc`, `subject`, `body`, `bodyType` (`text` | `html`, default `text`).

Success:

```json
{
  "ok": true,
  "action": "gmail_create_draft",
  "draftId": "r123456",
  "threadId": "18abc...",
  "to": ["user@example.com"],
  "cc": [],
  "bcc": [],
  "subject": "Project status update",
  "status": "draft_created"
}
```

Annotations: `readOnlyHint: false`, `destructiveHint: false`, `idempotentHint: false`, `openWorldHint: true`.

### 5.2 `gmail_send_email`

Sends immediately through Gmail. The description states that this is an external side effect.

Inputs: same email fields as draft creation.

Success:

```json
{
  "ok": true,
  "action": "gmail_send_email",
  "messageId": "18abc...",
  "threadId": "18abc...",
  "status": "sent"
}
```

Annotations: `readOnlyHint: false`, `destructiveHint: true`, `idempotentHint: false`, `openWorldHint: true`.

The MCP host should confirm high-impact sends with the user. The server executes validated inputs and does not invent recipients or content.

`MCP_ENABLE_SEND=false` keeps the tool listed and returns `SEND_DISABLED` without calling Gmail. Local stdio defaults send to enabled. Vercel defaults send to disabled.

### 5.3 `google_docs_append_content`

Appends content to the end of an existing document body.

Inputs: `documentId`, `content`, optional `tabId`, optional `ensureLeadingNewline` (default `false`).

Default newline behavior: append `content` exactly as provided. If `ensureLeadingNewline` is `true` and `content` does not already start with a newline, the service prepends `\n`.

Tab behavior: omit `tabId` to target the first/default tab. Supply `tabId` to target that tab. An unknown tab ID is a Google API error mapped to `DOC_APPEND_FAILED` or `INVALID_INPUT`.

Success:

```json
{
  "ok": true,
  "action": "google_docs_append_content",
  "documentId": "1AbCdEf...",
  "charactersAppended": 142,
  "revisionId": "optional-if-returned",
  "status": "appended"
}
```

`charactersAppended` counts Unicode code points in the text actually sent to Google, including a prepended newline when that option is used.

Annotations: `readOnlyHint: false`, `destructiveHint: false`, `idempotentHint: false`, `openWorldHint: true`.

---

## 6. Authentication

Local V1 uses one connected Google account identified by `LOCAL_USER_ID`. Handlers still resolve credentials through `CredentialProvider.getGoogleCredentials(principal)` so a later multi-user deployment can map MCP caller identity to a Google account.

OAuth flow:

1. Operator runs `npm run auth:google`.
2. Loopback authorization-code + PKCE consent stores encrypted tokens.
3. Tool calls load credentials, refresh when expiry is within 60 seconds, and persist the new access token.
4. `npm run disconnect:google` revokes and deletes stored credentials.

Scopes:

- `https://www.googleapis.com/auth/gmail.compose` — drafts and send.
- `https://www.googleapis.com/auth/documents` — edit arbitrary existing Docs by ID.

`drive.file` is narrower, but it only covers files created by the app or opened through a Google Picker. V1 accepts a document ID from the agent and has no picker, so `documents` is required. Full Drive access is not requested.

---

## 7. Gmail integration

1. Validate recipients and payload size.
2. Build an RFC 2822 MIME message with Nodemailer `MailComposer`.
3. Keep the `Bcc` header in the raw message so Gmail can deliver blind copies.
4. Encode the raw message as URL-safe Base64.
5. Call `users.drafts.create` or `users.messages.send` with `userId: "me"`.

HTML bodies set `bodyType: "html"`. Text bodies set `bodyType: "text"`. Unicode subjects and bodies are passed through the MIME library.

---

## 8. Google Docs integration

Construct:

```json
{
  "requests": [
    {
      "insertText": {
        "text": "content to append",
        "endOfSegmentLocation": {}
      }
    }
  ]
}
```

If `tabId` is present, set `endOfSegmentLocation.tabId`. Do not compute document indexes in the agent or handler. Do not issue delete, replace, or full-document rewrite requests.

---

## 9. Errors

All tool failures use:

```json
{
  "ok": false,
  "action": "gmail_send_email",
  "error": {
    "code": "GOOGLE_AUTH_REQUIRED",
    "message": "Google authorization is required before this action can be completed.",
    "retryable": false
  }
}
```

Codes: `INVALID_INPUT`, `AUTH_NOT_CONFIGURED`, `GOOGLE_AUTH_REQUIRED`, `GOOGLE_TOKEN_REFRESH_FAILED`, `INSUFFICIENT_SCOPE`, `GMAIL_DRAFT_CREATE_FAILED`, `GMAIL_SEND_FAILED`, `DOC_NOT_FOUND`, `DOC_PERMISSION_DENIED`, `DOC_APPEND_FAILED`, `GOOGLE_RATE_LIMITED`, `GOOGLE_API_UNAVAILABLE`, `PAYLOAD_TOO_LARGE`, `SEND_DISABLED`, `INTERNAL_ERROR`.

Google error bodies are sanitized. Stack traces are not returned to the MCP client.

---

## 10. Retry policy

- Do not automatically retry draft creation, send, or append after a timeout or connection drop that may have reached Google.
- Map rate limits to `GOOGLE_RATE_LIMITED` with `retryable: true` so the caller can decide.
- Map 5xx / network failures that occur before a write is known to have been accepted to `GOOGLE_API_UNAVAILABLE`.
- If a send or append times out after the request may have been accepted, return the corresponding failed code and a message that completion is unknown and must not be retried automatically.

Caller-supplied `idempotencyKey` is a future enhancement and is not part of V1.

---

## 11. Logging

Structured JSON logs go to stderr in stdio mode. Default fields: timestamp, level, requestId, toolName, principal, googleApi, durationMs, resultStatus, errorCode, recipientCount.

Never log access tokens, refresh tokens, client secrets, email bodies, document append content, or Bcc recipients.

---

## 12. Transports

- **stdio** is the default for desktop/IDE clients. Protocol messages use stdout. Diagnostics use stderr.
- **Streamable HTTP** is available at `/mcp` and reuses the same server factory. Local HTTP binds to loopback. Remote deployments must use HTTPS and require `MCP_AUTH_TOKEN`. Railway injects `PORT` and can supply Google credentials through `GOOGLE_REFRESH_TOKEN`.
- **Vercel** hosts the same Streamable HTTP contract at `/api/mcp`, with a public `/api/health` check. Vercel requires `MCP_AUTH_TOKEN` and `GOOGLE_REFRESH_TOKEN`, and defaults `MCP_ENABLE_SEND` to false.

Business logic does not depend on the transport.

---

## 13. Configuration

Startup validates required environment variables and fails with a clear message when configuration is incomplete. See `.env.example`.

---

## 14. Testing

Unit tests mock Google clients and cover validation, MIME, Base64URL, Docs request construction, error mapping, config, and log redaction.

Live Gmail/Docs tests run only when `RUN_GOOGLE_INTEGRATION_TESTS=true`. The default `npm test` command does not send email.
