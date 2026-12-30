import type { gmail_v1 } from "googleapis";
import { AppError } from "../../errors/appError.js";
import { mapGoogleError } from "../../errors/googleErrorMapper.js";
import type { CreateDraftResult, GmailService, SendEmailResult } from "../../types.js";
import { buildGmailRawMessage } from "./mimeBuilder.js";

export interface GmailApi {
  createDraft(raw: string): Promise<gmail_v1.Schema$Draft>;
  sendMessage(raw: string): Promise<gmail_v1.Schema$Message>;
}

export function createGmailService(options: {
  getGmailApi: (principal?: string) => Promise<GmailApi>;
}): GmailService {
  return {
    async createDraft(input, principal) {
      const { raw } = await buildGmailRawMessage(input);
      try {
        const api = await options.getGmailApi(principal);
        const draft = await api.createDraft(raw);
        if (!draft.id) {
          throw new AppError("GMAIL_DRAFT_CREATE_FAILED", "Gmail did not return a draft ID.");
        }
        return {
          draftId: draft.id,
          ...(draft.message?.threadId ? { threadId: draft.message.threadId } : {}),
        } satisfies CreateDraftResult;
      } catch (error) {
        throw mapGoogleError(error, "gmail_draft");
      }
    },

    async sendEmail(input, principal) {
      const { raw } = await buildGmailRawMessage(input);
      try {
        const api = await options.getGmailApi(principal);
        const message = await api.sendMessage(raw);
        if (!message.id) {
          throw new AppError("GMAIL_SEND_FAILED", "Gmail did not return a message ID.");
        }
        return {
          messageId: message.id,
          ...(message.threadId ? { threadId: message.threadId } : {}),
        } satisfies SendEmailResult;
      } catch (error) {
        throw mapGoogleError(error, "gmail_send");
      }
    },
  };
}

export function createGmailApi(gmail: gmail_v1.Gmail): GmailApi {
  return {
    async createDraft(raw) {
      const response = await gmail.users.drafts.create({
        userId: "me",
        requestBody: {
          message: { raw },
        },
      });
      return response.data;
    },
    async sendMessage(raw) {
      const response = await gmail.users.messages.send({
        userId: "me",
        requestBody: { raw },
      });
      return response.data;
    },
  };
}
