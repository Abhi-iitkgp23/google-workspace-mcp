import { spawn } from "node:child_process";
import { describe, expect, it } from "vitest";

describe("stdio transport", () => {
  it("fails startup with a helpful message when required config is missing", async () => {
    const child = spawn(process.execPath, ["--import", "tsx", "src/mcp/transports/stdio.ts"], {
      env: {
        ...process.env,
        MCP_TRANSPORT: "stdio",
        MCP_ALLOW_MISSING_OAUTH: "false",
        GOOGLE_CLIENT_ID: "",
        GOOGLE_CLIENT_SECRET: "",
        GOOGLE_REDIRECT_URI: "",
        TOKEN_ENCRYPTION_KEY: "",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const stderr = await readAll(child.stderr);
    const stdout = await readAll(child.stdout);
    const code = await exitCode(child);
    expect(code).toBe(1);
    expect(stderr).toMatch(/Missing required configuration/);
    expect(stdout).toBe("");
  });

  it("lists tools over stdio and keeps diagnostics off stdout", async () => {
    const child = spawn(process.execPath, ["--import", "tsx", "src/mcp/transports/stdio.ts"], {
      env: {
        ...process.env,
        MCP_TRANSPORT: "stdio",
        MCP_ALLOW_MISSING_OAUTH: "true",
        LOG_LEVEL: "error",
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    child.stdout.on("data", (chunk) => stdoutChunks.push(Buffer.from(chunk)));
    child.stderr.on("data", (chunk) => stderrChunks.push(Buffer.from(chunk)));
    child.stdin.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: { name: "stdio-test", version: "1.0.0" },
        },
      })}\n`,
    );
    await waitFor(
      () => Buffer.concat(stdoutChunks).toString("utf8").includes('"id":1'),
      () => Buffer.concat(stderrChunks).toString("utf8"),
    );
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} })}\n`);
    await waitFor(
      () => Buffer.concat(stdoutChunks).toString("utf8").includes('"id":2'),
      () => Buffer.concat(stderrChunks).toString("utf8"),
    );
    child.kill();
    const stdout = Buffer.concat(stdoutChunks).toString("utf8");
    const messages = stdout
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { id?: number; result?: { tools?: Array<{ name: string }> } });
    const tools = messages.find((message) => message.id === 2)?.result?.tools?.map((tool) => tool.name);
    expect(tools).toEqual([
      "gmail_create_draft",
      "gmail_send_email",
      "google_docs_append_content",
    ]);
    expect(stdout).not.toContain('"level":');
  });
});

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(
  predicate: () => boolean,
  stderr: () => string = () => "",
  timeoutMs = 8000,
): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) {
      const details = stderr().trim();
      throw new Error(
        details
          ? `Timed out waiting for stdio MCP response. stderr: ${details}`
          : "Timed out waiting for stdio MCP response.",
      );
    }
    await delay(50);
  }
}

function readAll(stream: NodeJS.ReadableStream): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    stream.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    stream.on("error", reject);
  });
}

function exitCode(child: ReturnType<typeof spawn>): Promise<number | null> {
  return new Promise((resolve) => child.on("close", resolve));
}
