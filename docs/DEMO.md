# Demo

This walkthrough checks the three actions with a real Google account.

Use a dedicated test account, a mailbox you control, and a Google Doc you can afford to edit.

## Local demo

1. Copy `.env.example` to `.env`, fill in the Google values, and run `npm run auth:google`.
2. Build with `npm run build`.
3. Connect an MCP client to `dist/mcp/transports/stdio.js`.
4. Ask the client to create a Gmail draft.
5. Ask the client to send a test email to a controlled mailbox.
6. Ask the client to append a short note to a test Google Doc.

Confirm that:

- The draft is still in Gmail and was not sent by the draft step
- The sent message arrives
- The original Doc text is still present, with the new note at the end

## Public Vercel demo

Use a dedicated demo Google account and a test Doc.

| What | Address |
|---|---|
| Health | [https://google-workspace-mcp-pied.vercel.app/api/health](https://google-workspace-mcp-pied.vercel.app/api/health) |
| MCP | `https://google-workspace-mcp-pied.vercel.app/api/mcp` |

1. `GET /api/health` returns `{"status":"ok"}`.
2. Unauthenticated `POST /api/mcp` returns `401`.
3. An authenticated client can list the three tools.
4. `gmail_create_draft` creates a draft and does not send it.
5. `google_docs_append_content` appends to the test Doc and leaves existing text in place.
6. `gmail_send_email` is rejected while `MCP_ENABLE_SEND=false`.

Share `MCP_AUTH_TOKEN` out of band. Do not put it in the README, the project page, or client-side code.
