import { handleVercelMcpRequest } from "../src/mcp/transports/vercelHandler.js";

export default {
  fetch: handleVercelMcpRequest,
};
