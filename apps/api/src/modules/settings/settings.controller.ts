import type { RequestHandler } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import { settingsService } from "./settings.service.js";
import { validateDashboardDomainSettings } from "./settings.validation.js";

type SettingsController = {
  getDashboardDomains: RequestHandler;
  updateDashboardDomains: RequestHandler;
};

export const settingsController: SettingsController = {
  getDashboardDomains: async (_request, response, next) => {
    try {
      sendSuccess(response, await settingsService.getDashboardDomains());
    } catch (error) {
      next(error);
    }
  },

  updateDashboardDomains: async (request, response, next) => {
    try {
      const validation = validateDashboardDomainSettings(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      sendSuccess(
        response,
        await settingsService.updateDashboardDomains(validation.data),
      );
    } catch (error) {
      next(error);
    }
  },
};
