import { loadConfig, loadLocalEnv } from "../config/env.js";
import { createRuntime } from "../runtime.js";

loadLocalEnv();
const config = loadConfig({
  ...process.env,
  MCP_ALLOW_MISSING_OAUTH: "false",
  GOOGLE_REFRESH_TOKEN: "",
});
const runtime = createRuntime({ ...config, googleRefreshToken: undefined });
const stored = await runtime.tokenStore.get(config.localUserId);

if (!stored?.refreshToken) {
  process.stderr.write(
    "No Google refresh token is stored. Run npm run auth:google first.\n",
  );
  process.exit(1);
}

process.stderr.write(
  "Copy the refresh token below into Railway or Vercel as GOOGLE_REFRESH_TOKEN. Do not commit it.\n",
);
process.stdout.write(`${stored.refreshToken}\n`);
