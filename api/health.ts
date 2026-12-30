import { handleHealthRequest } from "../src/mcp/transports/vercelHandler.js";

export default {
  fetch: handleHealthRequest,
};
