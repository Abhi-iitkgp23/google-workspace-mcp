import type { UpstreamInputRequired } from "../gmail-provider.js";

export interface BridgedGoogleElicitation {
  requestState: string;
  inputRequests: Record<string, unknown>;
  message: string;
}

export function bridgeGoogleInputRequired(
  result: UpstreamInputRequired,
): BridgedGoogleElicitation {
  const first = Object.values(result.inputRequests)[0] as
    | { params?: { message?: string }; message?: string }
    | undefined;
  const message =
    first?.params?.message ??
    first?.message ??
    "Google Workspace requires confirmation before this action can continue.";
  return {
    requestState: result.requestState,
    inputRequests: result.inputRequests,
    message,
  };
}

export function googleApprovalResponses(
  approvalChoice: string,
): Record<string, unknown> {
  return {
    approval_choice: {
      action: "accept",
      content: { approval_choice: approvalChoice },
    },
  };
}
