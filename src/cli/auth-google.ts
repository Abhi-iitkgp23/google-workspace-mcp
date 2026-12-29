import { loadConfig, loadLocalEnv } from "../config/env.js";
import { createRuntime } from "../runtime.js";

loadLocalEnv();
const config = loadConfig({ ...process.env, MCP_ALLOW_MISSING_OAUTH: "false" });
const runtime = createRuntime(config);
await runtime.googleOAuth.runLoopbackConsent(config.localUserId);
process.stderr.write("Google account connected.\n");
