import { loadConfig, loadLocalEnv } from "../config/env.js";
import { createRuntime } from "../runtime.js";

loadLocalEnv();
const config = loadConfig({
  ...process.env,
  GOOGLE_REFRESH_TOKEN: "",
});
const runtime = createRuntime({ ...config, googleRefreshToken: undefined });
await runtime.googleOAuth.disconnect(config.localUserId);
process.stderr.write("Google account disconnected and credentials revoked.\n");
