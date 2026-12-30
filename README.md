# Google Workspace MCP Server

**Give an AI assistant a safe, standard way to work with Gmail and Google Docs.**

This project is a small connector. Once it is linked to a Google account, a compatible AI app can:

1. Save an email as a **Gmail draft**
2. **Send** an email
3. **Add text to the end** of an existing Google Doc

The same connector works with any AI app that speaks **MCP** (Model Context Protocol). MCP is a shared plug: the AI app asks for an action, and this server carries it out in Google.

You do not need to be a programmer to understand what it does. The setup steps below are written for someone who is willing to click through Google Cloud and copy a few values.

---

## What this is, in everyday language

Think of three separate helpers sitting between an AI chat and your Google account:

| If you ask the AI to… | What actually happens |
|---|---|
| “Write this email, but don’t send it yet.” | A draft appears in Gmail. The message stays unsent. |
| “Send this email.” | The message leaves the connected Gmail account immediately. |
| “Add these notes to my Google Doc.” | New text is added at the **end** of that document. The original text stays. |

The AI never receives your Google password. You sign in with Google once. After that, this server uses that permission to talk to Gmail and Docs on your behalf.

```text
You
  → AI app  (Cursor, Claude, or another MCP-compatible app)
    → this server
      → Gmail and Google Docs
```

---

## What it can do

- Create a Gmail draft with To, Cc, Bcc, subject, and body
- Send an email from the connected Gmail account
- Append text to an existing Google Doc, including a chosen tab
- Work locally on your computer, or as a remote web address
- Run with Cursor and other MCP clients through the same three actions

## What it is for

- Trying an AI assistant on real Gmail and Docs tasks
- Connecting one Google Workspace helper to more than one AI app
- Reviewing a live demo of draft creation and document updates

This first version stays intentionally small. It does **not** read your inbox, search Drive, create new Docs, or delete files.

---

## Safety, in plain language

- **Draft and send are separate.** Saving a draft does not send the email.
- **Document updates add text.** Existing writing in the Doc is kept.
- **Sending is a serious action.** The AI app should ask you before an email goes out.
- **Login secrets stay on the server.** They are never requested as part of an AI tool call, and they are never written into this repository.
- **The public demo is locked down.** It can create drafts and append to a test Doc. Sending is turned off there.

Use a dedicated Google account for any public or shared demo. Keep personal and work mailboxes off a public URL.

---

## Live demo

A hosted copy is available for inspection:

| What | Address |
|---|---|
| Project page | [https://google-workspace-mcp-pied.vercel.app/](https://google-workspace-mcp-pied.vercel.app/) |
| Health check | [https://google-workspace-mcp-pied.vercel.app/api/health](https://google-workspace-mcp-pied.vercel.app/api/health) |
| MCP endpoint | `https://google-workspace-mcp-pied.vercel.app/api/mcp` |

The health check should show `{"status":"ok"}`.

Calling the three actions on the hosted demo requires a private access token. That token is shared separately. It is not stored in this repository, the README, or the project page.

On the public demo:

- Creating a draft works
- Appending to the test Doc works
- Sending email is blocked unless the operator turns it on

---

## What you need before setup

- A computer with **Node.js 22 or later** ([download Node.js](https://nodejs.org/))
- A Google account that can use Gmail and edit the Docs you care about
- A Google Cloud project (free to create)
- About 15–20 minutes for the first-time Google setup

You will create two Google values, a **client ID** and a **client secret**. Treat the secret like a password.

---

## First-time setup

### 1. Download this project and install it

```bash
git clone https://github.com/Abhi-iitkgp23/google-workspace-mcp.git
cd google-workspace-mcp
npm install
cp .env.example .env
```

### 2. Turn on the Google APIs

1. Open [Google Cloud Console](https://console.cloud.google.com/).
2. Create or select a project.
3. Open **APIs & Services → Library**.
4. Enable **Gmail API**.
5. Enable **Google Docs API**.

### 3. Set up the Google consent screen

1. Open **Google Auth Platform** / the OAuth consent screen.
2. Choose the user type that matches your account. **Testing** mode is enough for personal or demo use.
3. If the app is in Testing, add the Google account that will sign in as a test user.
4. Add these two permissions (scopes):

```text
https://www.googleapis.com/auth/gmail.compose
https://www.googleapis.com/auth/documents
```

`gmail.compose` lets the server create drafts and send mail. The wider “full mailbox” permission is not requested.

`documents` is needed because this server edits an existing Doc by its ID. A narrower Drive permission only covers files this app created, and this project has no file-picker screen. Full Google Drive access is not requested.

### 4. Create the Google login credentials

1. Create an OAuth client. A **Web application** client works for the local sign-in flow.
2. Add this authorized redirect URI:

```text
http://127.0.0.1:8765/oauth/callback
```

3. Copy the client ID and client secret into your local `.env` file.
4. Never commit `.env`, and never paste those values into GitHub, chat, or screenshots.

### 5. Fill in the local settings file

Open `.env` and set at least:

```text
GOOGLE_CLIENT_ID=your-client-id
GOOGLE_CLIENT_SECRET=your-client-secret
TOKEN_ENCRYPTION_KEY=a-long-random-secret
```

A convenient encryption key is 64 random hex characters. On macOS or Linux you can generate one with:

```bash
openssl rand -hex 32
```

Leave the other values in `.env.example` as they are unless you are deploying remotely.

### 6. Connect the Google account

```bash
npm run build
npm run auth:google
```

A browser window opens. Sign in with the Google account this server should use, then approve access. The login is stored in an encrypted local file. Token values are not printed.

To disconnect later:

```bash
npm run disconnect:google
```

---

## Connect an AI app

Build first, then point the AI app at the built server file.

Cursor and other desktop apps can use this configuration. Replace the path with the real folder on your computer. A copy lives in [examples/mcp-client.json](examples/mcp-client.json).

```json
{
  "mcpServers": {
    "google-workspace-mcp": {
      "command": "node",
      "args": ["/absolute/path/to/google-workspace-mcp/dist/mcp/transports/stdio.js"],
      "env": {
        "MCP_TRANSPORT": "stdio",
        "LOG_LEVEL": "info"
      }
    }
  }
}
```

The app should be started from the project folder, or given the same settings that `.env` would load.

More client examples, including remote connections, are in [docs/CLIENT_SETUP.md](docs/CLIENT_SETUP.md).

---

## Try the three actions

After the AI app can see the server, you can ask in ordinary language:

- “Create a Gmail draft to alex@example.com with the subject Project update.”
- “Send a short test email to my other address.”
- “Append today’s meeting notes to this Google Doc.”

The document ID is the long code in the Doc’s web address:

```text
https://docs.google.com/document/d/DOCUMENT_ID_HERE/edit
```

Example inputs, if you are calling the tools directly:

**Create a draft** (this does not send):

```json
{
  "to": ["user@example.com"],
  "cc": [],
  "bcc": [],
  "subject": "Project status update",
  "body": "Hi team,\n\nHere is the latest project update...",
  "bodyType": "text"
}
```

**Send an email** (this sends immediately):

```json
{
  "to": ["user@example.com"],
  "cc": ["manager@example.com"],
  "bcc": [],
  "subject": "Project status update",
  "body": "Hi team,\n\nHere is the latest project update...",
  "bodyType": "text"
}
```

**Append to a Doc**:

```json
{
  "documentId": "1AbCdEf...",
  "content": "\n\n## Meeting Notes\n- Decision 1\n- Decision 2"
}
```

If `tabId` is omitted, text is added to the first/default tab. If `tabId` is supplied, that tab is used. Text is appended exactly as given unless `ensureLeadingNewline` is `true`.

A short walkthrough is in [docs/DEMO.md](docs/DEMO.md).

---

## The three tools

| Tool | Purpose |
|---|---|
| `gmail_create_draft` | Create a Gmail draft. This does not send the email. |
| `gmail_send_email` | Send an email immediately. This is an external side effect. |
| `google_docs_append_content` | Append content to the end of an existing Google Doc. Existing content is not replaced. |

`gmail_send_email` is marked as a high-impact action. MCP hosts should confirm sends with the user before calling it.

---

## Run it on your computer

Desktop / Cursor style (stdio):

```bash
npm run start:stdio
```

Local web style (HTTP):

```bash
MCP_TRANSPORT=http npm run start:http
```

HTTP listens on `/mcp`. `/health` returns a simple status payload. Local HTTP stays on this computer by default. A remote deployment must use HTTPS and `MCP_AUTH_TOKEN`. Calls without that token are rejected.

Inspect the tools with MCP Inspector:

```bash
npx @modelcontextprotocol/inspector node dist/mcp/transports/stdio.js
```

---

## Settings

See [`.env.example`](.env.example). The server refuses to start if required values are missing.

| Variable | Purpose |
|---|---|
| `GOOGLE_CLIENT_ID` | Google OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | Google OAuth client secret |
| `GOOGLE_REDIRECT_URI` | Local sign-in callback URL |
| `GOOGLE_TOKEN_STORE_PATH` | Encrypted local token file |
| `TOKEN_ENCRYPTION_KEY` | Key used to encrypt stored tokens |
| `GOOGLE_REFRESH_TOKEN` | Optional saved Google login for Railway or Vercel |
| `GOOGLE_ACCESS_TOKEN` | Optional short-lived Google access token |
| `MCP_TRANSPORT` | `stdio` (default) or `http` |
| `MCP_HOST` / `MCP_PORT` | HTTP bind address. Railway injects `PORT` |
| `MCP_PUBLIC_BASE_URL` | Public HTTPS URL for remote HTTP |
| `MCP_AUTH_TOKEN` | Private token required for remote tool calls |
| `MCP_ENABLE_SEND` | Allow `gmail_send_email`. Defaults to on locally and off on Vercel |
| `MCP_ALLOW_MISSING_OAUTH` | Local tests only. Production must keep this false |
| `LOG_LEVEL` | `debug`, `info`, `warn`, or `error` |
| `LOCAL_USER_ID` | Name used for the single connected Google account |
| `MAX_EMAIL_BODY_BYTES` | Email body size limit |
| `MAX_DOC_APPEND_BYTES` | Docs append size limit |
| `REQUEST_TIMEOUT_MS` | How long to wait for Google before failing |

---

## Checks for developers

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

The default test command does not call live Gmail or Docs APIs and does not send email.

Live integration tests are optional. See [tests/integration/README.md](tests/integration/README.md).

```bash
RUN_GOOGLE_INTEGRATION_TESTS=true npm run test:integration
```

---

## Deploy

Configuration always comes from environment variables, never from a path on one developer’s machine.

**Docker**

```bash
docker build -t google-workspace-mcp .
```

**Railway** runs the long-lived HTTP server. **Vercel** hosts the remote HTTPS path only. Local Cursor stays on stdio.

In both remote setups:

1. Connect a dedicated demo Google account locally with `npm run auth:google`.
2. Copy the refresh token with `npm run export:google-refresh-token`.
3. Store that token, the Google client secret, and `MCP_AUTH_TOKEN` in the host’s environment settings.
4. Do not commit those values.

Railway details are below. Vercel details are in [docs/VERCEL_DEPLOYMENT.md](docs/VERCEL_DEPLOYMENT.md).

### Railway

1. Create a Railway service from this repository. The root `Dockerfile` starts HTTP on `0.0.0.0` and listens on Railway’s `PORT`.
2. Set the health check path to `/health`.
3. Add these variables in Railway:

```text
GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET
GOOGLE_REDIRECT_URI=http://127.0.0.1:8765/oauth/callback
GOOGLE_REFRESH_TOKEN
MCP_TRANSPORT=http
MCP_AUTH_TOKEN
LOCAL_USER_ID=local-user
LOG_LEVEL=info
```

4. Generate a public domain. The MCP endpoint is `https://<your-domain>/mcp`.
5. Connect a client with:

```json
{
  "mcpServers": {
    "google-workspace-mcp": {
      "url": "https://<your-domain>/mcp",
      "headers": {
        "Authorization": "Bearer <MCP_AUTH_TOKEN>"
      }
    }
  }
}
```

Use a demo Gmail account and a test Doc. When send is enabled, `gmail_send_email` sends immediately.

### Vercel

Set these production variables in Vercel. Keep preview deployments free of Google secrets.

```text
GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET
GOOGLE_REDIRECT_URI=http://127.0.0.1:8765/oauth/callback
GOOGLE_REFRESH_TOKEN
MCP_AUTH_TOKEN
MCP_ENABLE_SEND=false
MCP_ALLOW_MISSING_OAUTH=false
LOCAL_USER_ID=local-user
LOG_LEVEL=info
```

Public demo endpoints:

```text
https://google-workspace-mcp-pied.vercel.app/api/health
https://google-workspace-mcp-pied.vercel.app/api/mcp
```

`GET /api/health` is public and returns only `{"status":"ok"}`. Tool calls require the bearer token.

```json
{
  "mcpServers": {
    "google-workspace-mcp": {
      "url": "https://google-workspace-mcp-pied.vercel.app/api/mcp",
      "headers": {
        "Authorization": "Bearer <MCP_AUTH_TOKEN>"
      }
    }
  }
}
```

---

## If something goes wrong

| What you see | What to try |
|---|---|
| Startup says configuration is missing | Copy `.env.example` to `.env` and fill in the Google values plus `TOKEN_ENCRYPTION_KEY`. |
| `GOOGLE_AUTH_REQUIRED` | Run `npm run auth:google` and finish the Google sign-in. |
| `GOOGLE_TOKEN_REFRESH_FAILED` | Connect again with `npm run auth:google`. Confirm the OAuth client still exists. |
| `INSUFFICIENT_SCOPE` | Sign in again after adding `gmail.compose` and `documents`. |
| `DOC_NOT_FOUND` / `DOC_PERMISSION_DENIED` | Check the document ID, and confirm the connected account can edit that Doc. |
| Gmail API or Docs API disabled | Enable both APIs on the same Google Cloud project as the OAuth client. |
| The AI app cannot see the tools | Build first, then point the app at `dist/mcp/transports/stdio.js`. |
| `SEND_DISABLED` | Send is turned off on this server. Create a draft, or set `MCP_ENABLE_SEND=true` if you intend to send. |

---

## Documentation map

| Document | Who it is for |
|---|---|
| [README.md](README.md) | First visit: what this is, and how to get it running |
| [docs/DEMO.md](docs/DEMO.md) | A short try-it script |
| [docs/CLIENT_SETUP.md](docs/CLIENT_SETUP.md) | Connecting Cursor and other MCP apps |
| [docs/AUTHENTICATION.md](docs/AUTHENTICATION.md) | How Google sign-in works |
| [docs/SECURITY.md](docs/SECURITY.md) | Safety rules and secret handling |
| [docs/VERCEL_DEPLOYMENT.md](docs/VERCEL_DEPLOYMENT.md) | Hosted demo setup |
| [architecture.md](architecture.md) | System design |
| [problemStatement.md](problemStatement.md) | Original product requirements |
| [implementation-plan.md](implementation-plan.md) | Build sequence |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to propose a change |
| [SECURITY.md](SECURITY.md) | How to report a security issue |

---

## Security notes

- Google login tokens are never accepted as tool arguments and never returned in tool results.
- Tokens are stored encrypted at rest in the local file store. A shared production deployment should use a secret manager or encrypted database.
- Logs omit access tokens, refresh tokens, client secrets, email bodies, document append content, and Bcc recipients.
- Inputs are validated. Malformed emails, empty document IDs, and oversized payloads are rejected.
- Draft creation, send, and append are not automatically retried after an unclear timeout, because a retry can duplicate the write.
- Use HTTPS for remote deployments.
- Confirm high-impact sends in the MCP host before calling `gmail_send_email`.
- Set `MCP_ENABLE_SEND=false` to keep `gmail_send_email` listed while blocking Gmail send. Vercel uses this default for the public demo.

---

## License

MIT. See [LICENSE](LICENSE).
