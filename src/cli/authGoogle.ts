import { loadConfig, loadLocalEnv } from "../config/env.js";
import { createRuntime } from "../runtime.js";

loadLocalEnv();
const config = loadConfig({
  ...process.env,
  MCP_ALLOW_MISSING_OAUTH: "false",
  GOOGLE_REFRESH_TOKEN: "",
});
const runtime = createRuntime({ ...config, googleRefreshToken: undefined });
await runtime.googleOAuth.runLoopbackConsent(config.localUserId);
process.stderr.write("Google account connected.\n");
