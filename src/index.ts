import { loadConfig, loadLocalEnv } from "./config/env.js";
import { startHttp } from "./mcp/transports/http.js";
import { startStdio } from "./mcp/transports/stdio.js";

loadLocalEnv();
const config = loadConfig();

if (config.transport === "http") {
  await startHttp();
} else {
  startStdio();
}
