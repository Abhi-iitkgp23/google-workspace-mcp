# google-workspace-actions-mcp

Portable MCP server that lets any compatible agent host:

1. Create a Gmail draft
2. Send an email only after payload-bound user approval
3. Append plain text to an existing Google Doc after approval

The same tool contract is served over stdio and Streamable HTTP. Business logic never branches on host product name.

This implementation uses the current MCP TypeScript SDK v2 packages (`@modelcontextprotocol/server` and `@modelcontextprotocol/client`), which implement the 2026-07-28 specification required by Google Workspace MCP elicitation.

## Requirements

- Node.js 22 or later
- A Google Cloud project with Gmail, Docs, Gmail MCP, and Docs MCP APIs enabled
- A pre-registered OAuth client marked **Use this client for an AI-powered agent**

## Setup

```bash
npm install
cp .env.example .env
```

Fill in the Google OAuth values in `.env`. Generate a 32-byte `TOKEN_ENCRYPTION_KEY` and a `REQUEST_STATE_KEY` of at least 32 characters. The server and CLI load `.env` from the working directory and never print those values. Keep `.env` out of git.

```bash
npm run build
npm run auth:google
```

`auth:google` opens a loopback consent flow and stores encrypted tokens locally.

## Run

stdio (Cursor, Antigravity, Claude Desktop, Gemini CLI):

```bash
npm run start:stdio
```

Streamable HTTP:

```bash
MCP_TRANSPORT=http npm run start:http
```

HTTP mode requires `MCP_PUBLIC_BASE_URL`, host JWT authentication, and token encryption. Unauthenticated `/mcp` calls return 401.

## Tests

```bash
npm test
npm run typecheck
npm run lint
```

Provider integration tests against a live Google account are intentionally not run by default. Use a dedicated test mailbox and test document. Do not point automated writes at a production mailbox.

## Tools

| Tool | Purpose |
|---|---|
| `gmail_create_draft` | Create a draft. Never sends. |
| `gmail_send_email` | Send after exact-payload approval and an idempotency key. |
| `google_docs_append_text` | Append-only insert at the end of a document or tab after approval. |
| `google_workspace_connection_status` | Report connection state without returning tokens. |

## Documentation

- [Client setup](docs/CLIENT_SETUP.md)
- [Authentication](docs/AUTHENTICATION.md)
- [Security](docs/SECURITY.md)
- [Demo](docs/DEMO.md)

## Inspector

```bash
npx @modelcontextprotocol/inspector node dist/server/transports/stdio.js
```

In stdio mode, diagnostics go to stderr. stdout carries only MCP protocol messages.
