# Authentication

There are two independent credential systems.

## Host → this MCP server

- **stdio:** the host launches the process. Google credentials come from the local encrypted store.
- **Streamable HTTP:** this server is an OAuth 2.1 resource server. It publishes protected-resource metadata, validates audience-bound bearer tokens, and rejects missing or invalid tokens with 401.

Never accept a Google access token as a token for this MCP server. Never forward a host bearer token to Google.

HTTP mode requires:

- `HOST_AUTH_ISSUER`
- `HOST_AUTH_AUDIENCE`
- `HOST_AUTH_JWKS_URL`
- `MCP_PUBLIC_BASE_URL`

Identity is resolved from the host access token, never from tool arguments.

## This MCP server → Google Workspace

Use user-delegated Google OAuth for the account that will send mail or edit the doc.

1. Create an OAuth client in Google Auth Platform.
2. Select **Use this client for an AI-powered agent**.
3. For local stdio, use a desktop or loopback web client with `GOOGLE_OAUTH_REDIRECT_URI=http://127.0.0.1:8765/oauth/callback`.
4. Request only the scopes needed for enabled tools:
   - `https://www.googleapis.com/auth/gmail.drafts.create`
   - `https://www.googleapis.com/auth/gmail.send`
   - `https://www.googleapis.com/auth/documents`
   - `email` (only so connection status can disclose the account address when authorized)

Do not request `https://mail.google.com/`, `gmail.modify`, `gmail.readonly`, `drive`, or `drive.readonly` for the first-release feature set.

The consent flow uses authorization code + PKCE, `access_type=offline`, and `prompt=consent` when a refresh token is missing.

## Token storage

Tokens are encrypted at rest with AES-256-GCM using `TOKEN_ENCRYPTION_KEY`. Each credential set is bound to a user id. Logs never include access tokens, refresh tokens, client secrets, or authorization codes.

## Connect, reconnect, revoke

```bash
npm run auth:google
npm run disconnect:google
```

Disconnect deletes the local credential set and attempts Google revocation. After revocation, tools return `AUTH_EXPIRED` or `AUTH_REQUIRED` until the user reconnects.

## Google Cloud APIs

Enable:

- `gmail.googleapis.com`
- `gmailmcp.googleapis.com`
- `docs.googleapis.com`
- `docsmcp.googleapis.com`

Send uses `https://gmailmcp.googleapis.com/mcp/v1`. Do not use `/mcp/v1self` for send.
