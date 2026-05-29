import type { RequestHandler } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import { emailService } from "./email.service.js";
import {
  validateTestEmailTarget,
  validateUpdateEmailSettings,
} from "./email.validation.js";

type EmailController = {
  getSettings: RequestHandler;
  updateSettings: RequestHandler;
  sendTest: RequestHandler;
};

export const emailController: EmailController = {
  getSettings: async (_request, response, next) => {
    try {
      sendSuccess(response, await emailService.getSettings());
    } catch (error) {
      next(error);
    }
  },

  updateSettings: async (request, response, next) => {
    try {
      const validation = validateUpdateEmailSettings(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      sendSuccess(
        response,
        await emailService.updateSettings(validation.data),
      );
    } catch (error) {
      next(error);
    }
  },

  sendTest: async (request, response, next) => {
    try {
      const validation = validateTestEmailTarget(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      try {
        await emailService.sendTest(validation.to);
      } catch (error) {
        const status =
          error && typeof error === "object" && "statusCode" in error
            ? Number((error as { statusCode: unknown }).statusCode) || 500
            : 500;
        const message =
          error instanceof Error ? error.message : "Failed to send test email";
        response.status(status).json({ error: message });
        return;
      }

      sendSuccess(response, { ok: true });
    } catch (error) {
      next(error);
    }
  },
};
