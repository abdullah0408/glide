import type { RequestHandler } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import { marketplaceService } from "./marketplace.service.js";
import { validateInstallRequest } from "./marketplace.validation.js";

type MarketplaceController = {
  list: RequestHandler;
  get: RequestHandler;
  install: RequestHandler;
};

export const marketplaceController: MarketplaceController = {
  list: async (_request, response, next) => {
    try {
      sendSuccess(response, marketplaceService.list());
    } catch (error) {
      next(error);
    }
  },

  get: async (request, response, next) => {
    try {
      const { slug } = request.params;

      if (!slug) {
        response.status(400).json({ error: "slug is required" });
        return;
      }

      const template = marketplaceService.get(slug);

      if (!template) {
        response.status(404).json({ error: "Template not found" });
        return;
      }

      sendSuccess(response, template);
    } catch (error) {
      next(error);
    }
  },

  install: async (request, response, next) => {
    try {
      const actor = request.auth?.user;

      if (!actor) {
        response.status(401).json({ error: "Authentication required" });
        return;
      }

      const validation = validateInstallRequest(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const result = await marketplaceService.install(validation.data, actor);

      if (!result.ok) {
        if (result.reason === "template_not_found") {
          response.status(404).json({ error: "Template not found" });
          return;
        }
        if (result.reason === "domain_exists") {
          response
            .status(409)
            .json({ error: result.message ?? "Project domain already exists" });
          return;
        }
        response.status(400).json({ error: result.message });
        return;
      }

      sendSuccess(response, result.project, 201);
    } catch (error) {
      next(error);
    }
  },
};
