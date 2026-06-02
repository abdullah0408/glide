import type { RequestHandler } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import { settingsService } from "./settings.service.js";
import {
  validateDashboardDomainSettings,
  validateDeploymentSettings,
} from "./settings.validation.js";

type SettingsController = {
  getDashboardDomains: RequestHandler;
  getDeploymentSettings: RequestHandler;
  updateDashboardDomains: RequestHandler;
  updateDeploymentSettings: RequestHandler;
};

function errorStatus(error: unknown): number {
  if (
    error &&
    typeof error === "object" &&
    "statusCode" in error &&
    typeof error.statusCode === "number"
  ) {
    return error.statusCode;
  }

  return 500;
}

export const settingsController: SettingsController = {
  getDashboardDomains: async (_request, response, next) => {
    try {
      sendSuccess(response, await settingsService.getDashboardDomains());
    } catch (error) {
      next(error);
    }
  },

  getDeploymentSettings: async (_request, response, next) => {
    try {
      sendSuccess(response, await settingsService.getDeploymentSettings());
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

  updateDeploymentSettings: async (request, response, next) => {
    try {
      const validation = validateDeploymentSettings(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      sendSuccess(
        response,
        await settingsService.updateDeploymentSettings(validation.data),
      );
    } catch (error) {
      const status = errorStatus(error);

      if (status !== 500) {
        response.status(status).json({
          error: error instanceof Error ? error.message : "Settings error",
        });
        return;
      }

      next(error);
    }
  },
};
