import { describe, expect, it } from "vitest";
import {
  buildAppendRequest,
  countCharacters,
  createGoogleDocsService,
  resolveAppendText,
} from "../../src/integrations/googleDocs/docsClient.js";

describe("Google Docs request construction", () => {
  it("appends with endOfSegmentLocation and no tab by default", () => {
    const built = buildAppendRequest({
      documentId: "doc-1",
      content: "Hello",
    });
    expect(built.requestBody.requests).toEqual([
      {
        insertText: {
          text: "Hello",
          endOfSegmentLocation: {},
        },
      },
    ]);
  });

  it("targets a tab when tabId is supplied", () => {
    const built = buildAppendRequest({
      documentId: "doc-1",
      content: "Hello",
      tabId: "t.1",
    });
    expect(built.requestBody.requests?.[0]?.insertText?.endOfSegmentLocation).toEqual({
      tabId: "t.1",
    });
  });

  it("prepends a newline only when ensureLeadingNewline is true", () => {
    expect(resolveAppendText({ documentId: "doc-1", content: "Hello" })).toBe("Hello");
    expect(
      resolveAppendText({
        documentId: "doc-1",
        content: "Hello",
        ensureLeadingNewline: true,
      }),
    ).toBe("\nHello");
  });

  it("counts unicode characters", () => {
    expect(countCharacters("नमस्ते")).toBe(6);
  });

  it("maps a successful append result", async () => {
    const service = createGoogleDocsService({
      getDocsApi: async () => ({
        batchUpdate: async () => ({
          documentId: "doc-1",
          writeControl: { requiredRevisionId: "rev-9" },
        }),
      }),
    });
    await expect(
      service.appendContent({ documentId: "doc-1", content: "Hello" }),
    ).resolves.toEqual({
      documentId: "doc-1",
      charactersAppended: 5,
      revisionId: "rev-9",
    });
  });
});
