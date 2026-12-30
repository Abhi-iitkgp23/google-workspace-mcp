# Security

- Least-privilege scopes: `gmail.compose` and `documents`.
- `documents` is sensitive. It is required because V1 edits arbitrary existing Docs by ID and does not include a Google Picker.
- Local tokens are encrypted at rest with `TOKEN_ENCRYPTION_KEY`.
- Tokens, client secrets, email bodies, document content, and Bcc recipients are excluded from default logs.
- Tool schemas do not accept OAuth tokens.
- Oversized payloads are rejected using `MAX_EMAIL_BODY_BYTES` and `MAX_DOC_APPEND_BYTES`.
- Ambiguous send, draft, or append failures are not retried automatically.
- MCP hosts should confirm high-impact `gmail_send_email` calls with the user.
- `MCP_ENABLE_SEND=false` keeps `gmail_send_email` listed and returns a structured error without calling Gmail. Vercel defaults send to disabled.
- Remote HTTP deployments must use HTTPS.
- Remote `/mcp` requires `Authorization: Bearer <MCP_AUTH_TOKEN>`. `/health` stays public for platform health checks.
- On Vercel, `/api/mcp` uses the same bearer-token check. `/api/health` stays public and returns only `{ "status": "ok" }`.
- On Railway and Vercel, store the Google refresh token in `GOOGLE_REFRESH_TOKEN` rather than a container file or `/tmp`.
- If Google returns a new refresh token on Vercel, the server fails closed with `GOOGLE_TOKEN_REFRESH_FAILED`. Re-export `GOOGLE_REFRESH_TOKEN` instead of writing secrets to disk.
- Keep `.env`, `.data/`, and client secrets out of git. See the root [SECURITY.md](../SECURITY.md) for vulnerability reporting.
