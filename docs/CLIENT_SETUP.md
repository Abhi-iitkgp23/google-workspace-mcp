# Client setup

The server binary does not change per host. Only connection configuration changes. Do not enable blanket auto-approve for write tools.

A client is **unsupported** until both tool discovery and a real approved Gmail or Docs action have been tested. The matrix below records the current verification status for this repository.

| Client/host | stdio | Streamable HTTP | Approval behavior | Status |
|---|---:|---:|---|---|
| Cursor | Required | Required | Form elicitation preferred; otherwise fail closed | Protocol tests passed locally. Live host action not yet recorded. |
| Google Antigravity | Required | Required | Form elicitation / confirmation | Not yet recorded against a live host. |
| Gemini CLI | Required | Required | Write confirmation | Not yet recorded against a live host. |
| Claude Desktop / Claude Code | Where supported | Where supported | Permissions / confirmation | Not yet recorded against a live host. |
| ChatGPT | Secure MCP Tunnel only, if used | Required | Custom MCP write approval | Not yet recorded. Local stdio is not directly reachable. |

## Cursor — local stdio

`.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "google-workspace-actions": {
      "command": "node",
      "args": ["/absolute/path/to/google-workspace-actions-mcp/dist/server/transports/stdio.js"],
      "env": {
        "LOG_LEVEL": "info",
        "GOOGLE_OAUTH_CLIENT_ID": "your-client-id.apps.googleusercontent.com",
        "GOOGLE_OAUTH_CLIENT_SECRET": "your-client-secret",
        "GOOGLE_OAUTH_REDIRECT_URI": "http://127.0.0.1:8765/oauth/callback",
        "TOKEN_ENCRYPTION_KEY": "replace-with-64-hex-chars",
        "REQUEST_STATE_KEY": "replace-with-at-least-32-character-secret"
      }
    }
  }
}
```

Keep write confirmation enabled. Connect Google first with `npm run auth:google`.

## Google Antigravity — local stdio

Use the same `command` / `args` / `env` shape in Antigravity's MCP configuration. Keep stdio logs on stderr.

## Gemini CLI

Configure the server under the client's `mcpServers` setting. Do not assume Gemini CLI, Antigravity, and other Gemini apps share one config file.

## Claude

Connect as a local stdio process or remote Streamable HTTP server using the method supported by Claude Desktop, Claude Code, or Claude.ai.

## ChatGPT

ChatGPT requires a reachable HTTPS Streamable HTTP endpoint or a supported Secure MCP Tunnel. Configure host authentication. Do not expose an unauthenticated `/mcp` endpoint.

## Write capability matrix

| Host elicitation | Verified host tool gate | Google `/mcp/v1` elicitation possible | Send / append behavior |
|---|---|---|---|
| Yes | Optional | Yes | Preferred path |
| No | Yes, documented | No | Official client-library fallback only after the verified host gate |
| No | No | Any | Disable write tool, `CAPABILITY_UNAVAILABLE` |
| Yes | Any | Google returns `MissingRequiredClientCapability` | Treat as capability gap; fallback only if verified and approved |

This release does not implement `google-api-fallback/`. If elicitation is unavailable, writes fail closed.
