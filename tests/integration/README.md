# Integration tests

These tests talk to live Gmail and Google Docs APIs. They are **not** run by `npm test`.

## Requirements

- A dedicated Google test account
- `.env` configured and `npm run auth:google` completed
- `GOOGLE_TEST_DOCUMENT_ID` pointing at a Doc the test account can edit
- `GOOGLE_TEST_RECIPIENT` set to a controlled mailbox

## Run

```bash
RUN_GOOGLE_INTEGRATION_TESTS=true \
GOOGLE_TEST_DOCUMENT_ID=your-doc-id \
GOOGLE_TEST_RECIPIENT=test@example.com \
npm run test:integration
```

## What they verify

### Gmail

- A draft is created and remains unsent
- An email is sent to the controlled test mailbox
- Unicode content works
- Invalid or missing OAuth produces a useful MCP error

### Google Docs

- Content is appended
- Existing text remains unchanged
- Permission-denied behavior is mapped
- An invalid document ID is handled

Do not point these tests at a production mailbox or document.
