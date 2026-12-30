# Security

This server can create Gmail drafts, send email, and edit Google Docs as the connected Google account. Please treat credentials and public deployments with care.

## Report a vulnerability

If you find a security issue, please do **not** open a public GitHub issue.

Use GitHub’s private vulnerability reporting on this repository if it is enabled. If that is unavailable, contact the repository owner privately and include:

- A short description of the issue
- Steps to reproduce
- The impact you observed

Please leave out live tokens, client secrets, and personal mailbox contents.

## What this project already protects

See [docs/SECURITY.md](docs/SECURITY.md) for the operational rules: least-privilege Google scopes, token handling, log redaction, remote authentication, and the public-demo send switch.

Never commit:

- `.env` or `.env.local`
- `.data/` token stores
- Google client secrets
- `GOOGLE_REFRESH_TOKEN`
- `MCP_AUTH_TOKEN`
