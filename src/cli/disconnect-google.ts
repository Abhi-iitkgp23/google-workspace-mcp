import { loadConfig, loadLocalEnv } from "../config/env.js";
import { createRuntime } from "../runtime.js";

loadLocalEnv();
const config = loadConfig();
const runtime = createRuntime(config);
await runtime.googleOAuth.disconnect(config.localUserId);
process.stderr.write("Google account disconnected and credentials revoked.\n");
