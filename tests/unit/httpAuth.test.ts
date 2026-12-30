import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import { authorizeMcpRequest } from "../../src/mcp/transports/httpAuth.js";

async function authorize(header: string | undefined, token: string | undefined) {
  const server = createServer((req, res) => {
    if (!authorizeMcpRequest(req, res, token)) return;
    res.writeHead(204).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Expected a TCP address");
  }
  const response = await fetch(`http://127.0.0.1:${address.port}/mcp`, {
    headers: header ? { Authorization: header } : undefined,
  });
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  return response;
}

describe("HTTP MCP auth", () => {
  it("allows requests when no token is configured", async () => {
    const response = await authorize(undefined, undefined);
    expect(response.status).toBe(204);
  });

  it("rejects missing or wrong bearer tokens", async () => {
    expect((await authorize(undefined, "secret")).status).toBe(401);
    expect((await authorize("Bearer nope", "secret")).status).toBe(401);
  });

  it("accepts the configured bearer token", async () => {
    const response = await authorize("Bearer secret", "secret");
    expect(response.status).toBe(204);
  });
});
