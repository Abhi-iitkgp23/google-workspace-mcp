# Authentication

Agents never handle Google tokens. This server owns Google sign-in.

## Local flow

1. Configure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, and `TOKEN_ENCRYPTION_KEY`.
2. Run `npm run auth:google`.
3. Complete Google consent in the browser.
4. Tokens are encrypted and stored at `GOOGLE_TOKEN_STORE_PATH`.

The consent flow uses authorization code + PKCE, `access_type=offline`, and requests:

- `https://www.googleapis.com/auth/gmail.compose`
- `https://www.googleapis.com/auth/documents`

Access tokens are refreshed automatically when they are near expiry. If refresh fails, tools return `GOOGLE_TOKEN_REFRESH_FAILED`.

Disconnect with `npm run disconnect:google`.

## Remote hosts

On Railway and Vercel, set `GOOGLE_REFRESH_TOKEN` instead of using the local encrypted file.

1. Authenticate locally with `npm run auth:google`.
2. Copy the refresh token with `npm run export:google-refresh-token`.
3. Store that value in the host’s environment settings.

If Google rotates that refresh token, re-export it. The remote environment store cannot persist a new refresh token. The server then fails closed with `GOOGLE_TOKEN_REFRESH_FAILED`.

## Identity mapping

Local V1 uses `LOCAL_USER_ID` as the principal. Credential lookup still goes through `CredentialProvider.getGoogleCredentials(principal)` so a future remote deployment can bind each MCP caller to a Google account.

Do not put Google access tokens in MCP tool arguments.
