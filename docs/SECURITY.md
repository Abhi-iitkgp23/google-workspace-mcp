# Security

## Approval model

Sending email and appending to a document are writes with external side effects. This server owns payload-bound approval:

- The prompt shows recipients, subject, and body for email, or document ID/URL and exact append text for Docs.
- Approval is bound to user id, tool name, and SHA-256 of the canonical payload.
- Any change to recipients, subject, body, document id, or appended text invalidates the approval.
- Approvals are single-use.
- A caller-supplied `confirmed: true` is never approval.
- If the host cannot elicit approval and no verified host write gate is configured, the write returns `CAPABILITY_UNAVAILABLE`.

Google Workspace MCP elicitation is additional policy, not a substitute for this server's approval. If the user denies either prompt, the server stops.

## Least privilege

Only draft, send, and Docs scopes required by enabled tools are requested. Mailbox-wide and Drive-wide scopes are out of scope for the first release.

## Append-only Docs writes

The Docs adapter allowlists a single `insertText` request at `endOfSegmentLocation`. `deleteContentRange`, `replaceAllText`, and other non-insert requests are rejected. Existing document content is not returned in the append receipt.

## Idempotency and unknown outcomes

Send and append persist `IN_PROGRESS` before dispatch. Repeated calls with the same idempotency key return the stored receipt after success. If the provider response is lost after dispatch, the server returns `UNKNOWN_OUTCOME` and does not retry automatically.

## Untrusted content

Email bodies and document text are data. The server validates arguments independently of model reasoning and does not discover recipients from untrusted content.

## Redaction and audit

Logs redact tokens, authorization headers, message bodies, and document text by default. Audit events include actor, tool, timestamp, target account or document id, outcome, and idempotency key.

## Isolation

Hosted requests load only the authenticated user's Google credentials, approvals, and operation records. Tool arguments cannot select another user's credentials by email, tenant id, or handle.

## Fail closed

Missing Google auth, missing approval capability, administrator policy blocks, uncertain send/append outcomes, and `/mcp/v1self` send attempts all return explicit errors. Silent send or silent append is forbidden.

## Secrets

Do not commit `.env`, OAuth client files, token stores, or SQLite databases. `.env.example` contains placeholders only.
