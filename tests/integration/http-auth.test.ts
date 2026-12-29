import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import { requireBearerAuth } from "@modelcontextprotocol/server";

describe("HTTP host authentication", () => {
  it("rejects unauthenticated remote calls", async () => {
    const gate = requireBearerAuth({
      verifier: {
        async verifyAccessToken() {
          throw new Error("should not be called");
        },
      },
      requiredScopes: ["mcp"],
    });

    const server = createServer((req, res) => {
      void (async () => {
        const auth = await gate(
          new Request(`http://127.0.0.1${req.url}`, {
            method: req.method ?? "GET",
            headers: req.headers.authorization
              ? { authorization: req.headers.authorization }
              : {},
          }),
        );
        if (auth instanceof Response) {
          res.writeHead(auth.status, Object.fromEntries(auth.headers.entries()));
          res.end(await auth.text());
          return;
        }
        res.writeHead(200).end("ok");
      })();
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("expected TCP address");
    }
    const response = await fetch(`http://127.0.0.1:${address.port}/mcp`, { method: "POST" });
    expect(response.status).toBe(401);
    server.close();
  });
});
