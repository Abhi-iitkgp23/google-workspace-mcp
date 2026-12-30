# Implementation Plan: Generic Google Workspace MCP Server

**Project:** `google-workspace-mcp`  
**Server name:** `google-workspace-mcp`  
**Document type:** Implementation plan  
**Status:** Complete  
**Derived from:** `problemStatement.md` and `architecture.md` (reviewed 30 December 2026)

This plan sequences the V1 build. Follow `architecture.md` for design decisions and `problemStatement.md` for acceptance.

---

## 1. Objective

Deliver one TypeScript MCP server that any compatible agent host can use to:

1. Create a Gmail draft.
2. Send a Gmail email.
3. Append content to an existing Google Doc.

The backend is the Gmail API and Google Docs API through `googleapis`. The server does not call Google's hosted Workspace MCP endpoints.

---

## 2. Locked decisions

| Decision | Implementation rule |
|---|---|
| Language | TypeScript on Node.js 22+. |
| MCP SDK | Official `@modelcontextprotocol/server` v2 packages. |
| Public tools | `gmail_create_draft`, `gmail_send_email`, `google_docs_append_content`. |
| Integration | Direct Gmail and Docs APIs. No upstream Google MCP client. |
| Gmail scope | `https://www.googleapis.com/auth/gmail.compose`. |
| Docs scope | `https://www.googleapis.com/auth/documents`, because V1 edits arbitrary existing docs by ID. |
| MIME | Nodemailer `MailComposer`. Keep Bcc in the raw Gmail message. |
| Docs writes | `insertText` + `endOfSegmentLocation` only. |
| Newlines | Append content exactly as provided unless `ensureLeadingNewline` is true. |
| Auth | Google OAuth 2.0 with refresh. Tokens never appear in tool schemas. |
| Retries | No automatic replay of draft, send, or append after an ambiguous failure. |
| Host branching | Never branch business behavior on host product name. |

---

## 3. Target repository layout

```text
src/
  index.ts
  config/env.ts
  auth/
    googleOAuth.ts
    tokenStore.ts
    credentialProvider.ts
  mcp/
    server.ts
    tools/
      gmailCreateDraft.ts
      gmailSendEmail.ts
      googleDocsAppendContent.ts
    transports/
      stdio.ts
      http.ts
      httpAuth.ts
      vercelHandler.ts
  integrations/
    gmail/
      gmailClient.ts
      mimeBuilder.ts
    googleDocs/
      docsClient.ts
  validation/
    email.ts
    document.ts
  errors/
  logging/
  cli/
api/
  health.ts
  mcp.ts
tests/
  unit/
  integration/
examples/
docs/
```

---

## 4. Work sequence

1. Project skeleton and configuration validation.
2. MCP server with the three tools.
3. Google OAuth credential provider and token store.
4. Gmail MIME builder.
5. Gmail draft creation.
6. Gmail send.
7. Google Docs append.
8. Error mapping.
9. Safe structured logging.
10. Unit tests.
11. Integration-test strategy behind `RUN_GOOGLE_INTEGRATION_TESTS`.
12. MCP client example configuration.
13. Docker packaging.
14. README and security notes.
15. Vercel Streamable HTTP adapter, send kill switch, and hosted demo checks.

---

## 5. Acceptance

The build is complete when the acceptance criteria in `problemStatement.md` section 20 are met, unit tests pass, and a developer can authenticate, start the server, and invoke the three tools from an MCP client.

V1 of this repository implements that sequence. Live Gmail and Docs checks still require a connected Google account.
