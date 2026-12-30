# Contributing

Thanks for helping improve Google Workspace MCP Server.

## Before you start

- Use Node.js 22 or later.
- Copy `.env.example` to `.env` for local work. Never commit `.env`, tokens, or Google client secrets.
- Keep the public tool names stable: `gmail_create_draft`, `gmail_send_email`, and `google_docs_append_content`.

## Local checks

```bash
npm install
npm test
npm run typecheck
npm run lint
npm run build
```

The default test command does not call live Gmail or Docs APIs.

## Pull requests

1. Describe the change in plain language.
2. Include the checks you ran.
3. Leave secrets out of the diff, screenshots, and issue comments.

## Security issues

Please follow [SECURITY.md](SECURITY.md) instead of opening a public issue for a vulnerability.
