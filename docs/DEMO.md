# Demo

Use a dedicated test Google account and a test Google Doc. Do not use a production mailbox.

1. Configure `.env` and run `npm run auth:google`.
2. Start the server over stdio or connect it from Cursor.
3. Ask the agent to create a draft, then confirm the message appears in Gmail Drafts and was not sent.
4. Ask the agent to send an email to a controlled test mailbox. Approve the exact recipients, subject, and body when prompted.
5. Confirm the result includes a message id.
6. Ask the agent to append a short note to the test document. Approve the document URL and exact text.
7. Open the document and confirm the original text is unchanged and the new text appears at the end.
8. Repeat the send or append with the same idempotency key and confirm the stored receipt is returned without a second write.

Live Google writes were not executed while building this repository because no test-account credentials were present in the workspace. Record the message id, document URL, host name, and host version here after the first successful run.
