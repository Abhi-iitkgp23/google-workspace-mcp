# Client setup

The server itself does not change from one AI app to another. Only the connection settings change.

Build first:

```bash
npm run build
```

## Cursor — local stdio

Copy [examples/mcp-client.json](../examples/mcp-client.json) into your Cursor MCP settings, and replace the path with the real folder on your computer.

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

Start the client from the project directory, or provide the same environment variables that `.env` would load.

Do not commit a local Cursor config that contains machine-specific paths or secrets.

## Other MCP clients

Use the same stdio command and arguments. For a remote client, run `MCP_TRANSPORT=http` behind HTTPS and connect to `/mcp`.

## Remote HTTP

Railway and other long-lived HTTP hosts:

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

Vercel:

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

Keep `MCP_AUTH_TOKEN` in local client config. Do not commit it.

A remote HTTP example also lives in [examples/http-mcp-client.json](../examples/http-mcp-client.json).
