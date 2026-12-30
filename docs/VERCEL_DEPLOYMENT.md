# Vercel deployment plan

**Project:** `google-workspace-mcp`  
**Target:** Vercel Functions, Streamable HTTP  
**Status:** Production deployed after the safety gates in this document were met.  
**Public URL:** `https://google-workspace-mcp-pied.vercel.app`  
**Date:** 30 December 2026

This server can create Gmail drafts, send email, and edit Google Docs as the connected Google account. A public Vercel URL is useful for a resume demo, and it is also a high-impact endpoint. The first Vercel deploy is production. Auth, a demo Google account, and a send kill switch must be in place **before** that first deploy.

---

## 1. Goal

Publish one HTTPS MCP endpoint that a recruiter or interviewer can inspect:

```text
https://<project>.vercel.app/api/mcp
```

Keep local Cursor usage on stdio. Vercel hosts only the remote HTTP path.

Success looks like:

1. `GET /api/health` returns `{"status":"ok"}` with no secrets.
2. Unauthenticated `POST /api/mcp` returns `401`.
3. An authenticated client can list the three tools.
4. `gmail_create_draft` and `google_docs_append_content` work against a demo Google account.
5. `gmail_send_email` stays disabled on the public demo unless it is explicitly enabled.
6. No OAuth token, client secret, or `MCP_AUTH_TOKEN` appears in git, logs, or tool results.

---

## 2. Why Vercel needs a code change

The current process is a long-running Node server:

- `src/index.ts` starts stdio or `http.listen()`.
- `src/mcp/transports/http.ts` binds a port and serves `/mcp`.
- Local tokens live in `.data/tokens.enc.json`.
- Google consent uses a loopback callback on `127.0.0.1`.

Vercel does not keep that process, disk, or loopback callback alive. The Gmail/Docs services, validation, and MCP tool contract can stay. The deploy surface has to become a Vercel Function.

Locked implementation choice: a standalone Vercel Function, not Next.js. This repo is an MCP server, not a web app.

```text
MCP client
    |
    | HTTPS + Authorization: Bearer <MCP_AUTH_TOKEN>
    v
Vercel Function  /api/mcp
    |
    +-- reject missing/wrong token
    +-- create existing MCP server + Gmail/Docs services
    +-- load Google credentials from env refresh token
    v
Gmail API / Google Docs API
```

---

## 3. Safety and security rules

These rules are mandatory for the public demo.

### 3.1 Identity and accounts

- Use a **dedicated demo Google account**. Do not connect a personal or work mailbox.
- Use a dedicated test Google Doc. Do not grant the demo account access to private documents.
- Keep the Google Cloud OAuth app in **Testing** mode, with only the demo account as a test user.
- Request only:
  - `https://www.googleapis.com/auth/gmail.compose`
  - `https://www.googleapis.com/auth/documents`
- Do not add `https://mail.google.com/` or full Drive scopes.

### 3.2 Caller authentication

- Require `MCP_AUTH_TOKEN` on every `/api/mcp` request.
- Compare tokens with a timing-safe check. The existing `authorizeMcpRequest` logic can be reused behind a Fetch `Request` adapter.
- Return `401` with `WWW-Authenticate: Bearer` when the header is missing or wrong.
- Never accept Google access tokens as MCP credentials.
- Never put `MCP_AUTH_TOKEN` in the README, resume, git, or client-side code. Share it out of band with an interviewer if they need to call tools.
- `/api/health` stays public and returns only `{ "status": "ok" }`.

A shared bearer token is enough for a single-user resume demo. Full MCP OAuth is out of scope for this deploy.

### 3.3 Side-effect control

- Keep `gmail_create_draft` and `gmail_send_email` as separate tools.
- Add `MCP_ENABLE_SEND=false` as the **Vercel default**. When send is disabled, `gmail_send_email` returns a structured error and does not call Gmail.
- Leave send enabled for local stdio unless the operator turns it off.
- Document that MCP hosts should confirm sends when send is enabled.
- Do not automatically retry draft, send, or append after an ambiguous timeout.

### 3.4 Secrets and token storage

Vercel environment variables, production only:

```text
GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET
GOOGLE_REDIRECT_URI=http://127.0.0.1:8765/oauth/callback
GOOGLE_REFRESH_TOKEN
MCP_AUTH_TOKEN
MCP_ENABLE_SEND=false
LOCAL_USER_ID=local-user
LOG_LEVEL=info
MCP_PUBLIC_BASE_URL=https://<project>.vercel.app
```

Rules:

- Authenticate locally with `npm run auth:google`, then copy the refresh token with `npm run export:google-refresh-token`. Do not paste that token into chat or git.
- Do not upload `.env`, `.data/`, or `tokens.enc.json`.
- Do not use the Vercel filesystem or `/tmp` as a token store. `/tmp` is per-instance and disappears.
- Keep using `GOOGLE_REFRESH_TOKEN` from env. Access-token refresh can happen in memory on each cold start.
- If Google returns a **new** refresh token, the current env store cannot persist it. For this demo, treat that as `GOOGLE_TOKEN_REFRESH_FAILED` and re-export the refresh token. Do not write secrets to `/tmp`.
- Preview deployments must not receive production Google secrets. Either disable previews for this project or give previews no Google credentials.

### 3.5 Network and platform controls

- Serve only HTTPS. Vercel provides this.
- Keep Vercel Deployment Protection on for preview URLs.
- Production `/api/mcp` still requires `MCP_AUTH_TOKEN` even if the production URL is public.
- Add a Vercel WAF rate limit on `/api/mcp` if the plan supports it. A resume demo does not need high throughput.
- Set function `maxDuration` high enough for Gmail/Docs calls, and keep `REQUEST_TIMEOUT_MS` at 30 seconds so a hung Google call fails closed.
- Keep payload limits: `MAX_EMAIL_BODY_BYTES=100000` and `MAX_DOC_APPEND_BYTES=100000`. These are well under Vercel's 4.5 MB request limit.

### 3.6 Logging and observability

- Reuse the existing redacting logger.
- Never log `Authorization`, refresh tokens, access tokens, client secrets, email bodies, Doc content, or Bcc.
- Leave Vercel MCP Observability / tracing **off** until a log review confirms tool arguments are not stored in traces.
- `/api/health` must not report Google account email, token expiry, or config values.

### 3.7 What must never ship

- `.env`
- `.data/tokens.enc.json`
- Google client secret in source
- Unauthenticated `/api/mcp`
- Personal Gmail connected to the public URL
- `MCP_ALLOW_MISSING_OAUTH=true` in production
- Send enabled on the public demo by default

---

## 4. Implementation plan

Do this work locally first. Do not run `vercel deploy` until Phase 4.

### Phase 1 — Function adapter

Add:

```text
api/mcp.ts          Streamable HTTP MCP handler
api/health.ts       Public health check
vercel.json         Function runtime, rewrites if needed, maxDuration
.vercelignore       Exclude .env, .data, tests, local docs if desired
```

`api/mcp.ts` should:

1. Load config from environment variables. Do not call `loadLocalEnv()` in production, or make it a no-op when `.env` is absent.
2. Fail closed if `MCP_AUTH_TOKEN` or `GOOGLE_REFRESH_TOKEN` is missing.
3. Reject unauthorized requests before creating the MCP server.
4. Reuse `createRuntime()`, `createServer()`, and the existing tools.
5. Use `mcp-handler` v2 with `@modelcontextprotocol/server` v2, matching Vercel's current MCP guide.
6. Speak Streamable HTTP only. Do not add legacy `/sse`.

Also update config so Vercel is treated as a remote HTTPS host, the same way Railway is today:

- Detect `VERCEL=1` or `VERCEL_URL`.
- Require `MCP_AUTH_TOKEN` on Vercel even though there is no `MCP_HOST`.
- Build `MCP_PUBLIC_BASE_URL` from `https://${VERCEL_URL}` when unset.

Keep `src/mcp/transports/stdio.ts` unchanged for local Cursor.

### Phase 2 — Send kill switch

- Add `MCP_ENABLE_SEND` to config. Default `true` locally, `false` on Vercel unless explicitly set.
- When false, `gmail_send_email` returns `ok: false` with a clear message and does not call Gmail.
- Keep the tool listed so the catalog stays honest, and mark in the description that send is disabled on the public demo.
- Add unit tests for the disabled path.

### Phase 3 — Tests and local verification

Run:

```bash
npm test
npm run typecheck
npm run lint
```

Add tests for:

- Vercel config requires `MCP_AUTH_TOKEN` and `GOOGLE_REFRESH_TOKEN`.
- `/api/mcp` returns 401 without a bearer token.
- `/api/mcp` accepts the configured bearer token.
- `/api/health` returns 200 and no secrets.
- Send kill switch blocks Gmail send.
- Logs still redact tokens.

Then run the function locally:

```bash
vercel dev
```

Verify with MCP Inspector against `http://localhost:3000/api/mcp` using the bearer token. Confirm unauthenticated calls fail.

### Phase 4 — Vercel project setup

Login if needed:

```bash
vercel login
```

Then:

1. Create or link a Vercel project named `google-workspace-mcp`.
2. Set production environment variables from the list in section 3.4. Use the CLI or dashboard. Do not commit them.
3. Leave preview environments without Google secrets.
4. Turn Deployment Protection on for previews.
5. Confirm `.env` and `.data/` are not in the upload. Check `.gitignore` and add `.vercelignore` if needed.

### Phase 5 — First deploy

Only after Phases 1–4:

```bash
vercel deploy --prod
```

Immediately verify, in this order:

1. `GET https://<project>.vercel.app/api/health` → `200 {"status":"ok"}`.
2. `POST /api/mcp` with no `Authorization` → `401`.
3. `POST /api/mcp` with a wrong token → `401`.
4. Authenticated `tools/list` returns the three tools.
5. Authenticated `gmail_create_draft` creates a draft in the **demo** mailbox and does not send it.
6. Authenticated `google_docs_append_content` appends to the test Doc and leaves existing text in place.
7. Authenticated `gmail_send_email` is rejected while `MCP_ENABLE_SEND=false`.
8. Vercel logs contain no tokens, email bodies, or Doc content.

If any check fails, roll back or disable the deployment before sharing the URL.

### Phase 6 — Resume packaging

After the safety checks pass:

- Put the public health URL and GitHub/repo link in the README.
- Show the MCP URL as `https://google-workspace-mcp-pied.vercel.app/api/mcp`.
- Say that tool calls require a bearer token.
- Do **not** publish `MCP_AUTH_TOKEN` or the Google refresh token.
- Record a short demo: unauthenticated call fails, draft is created, Doc append works, send is disabled on the public demo.

Cursor remote client example, with the token stored locally:

```json
{
  "mcpServers": {
    "google-workspace-mcp": {
      "url": "https://<project>.vercel.app/api/mcp",
      "headers": {
        "Authorization": "Bearer <MCP_AUTH_TOKEN>"
      }
    }
  }
}
```

---

## 5. Go / no-go checklist

Deploy only if every item is true. Re-check this list before sharing a new production URL:

- [ ] Demo Google account, not a personal mailbox
- [ ] OAuth app in Testing mode with that account as a test user
- [ ] `/api/mcp` returns 401 without `MCP_AUTH_TOKEN`
- [ ] `MCP_ENABLE_SEND=false` on Vercel
- [ ] Production secrets exist only in Vercel env vars
- [ ] Preview deployments have no Google refresh token
- [ ] `.env` and `.data/` are excluded from the upload
- [ ] Health endpoint leaks no account or secret data
- [ ] Local tests pass
- [ ] First production deploy is verified with the Phase 5 checks before the URL is shared

---

## 6. Rollback

If the public URL is abused or a secret leaks:

1. Disable the Vercel deployment or turn on stronger protection.
2. Rotate `MCP_AUTH_TOKEN`.
3. Revoke the Google grant with `npm run disconnect:google` on the demo account, or from the Google account security page.
4. Rotate `GOOGLE_CLIENT_SECRET` if it may have leaked.
5. Issue a new refresh token only after the leak is closed.

---

## 7. Out of scope for this deploy

- Multi-user Google account mapping
- Full MCP OAuth / dynamic client registration
- Storing rotated refresh tokens in a database
- Enabling `gmail_send_email` on the public demo
- Vercel MCP Observability
- Replacing local stdio for Cursor

Those can come later. The resume deploy should be a locked-down, single-user demo.
