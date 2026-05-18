import type { RequestHandler } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import { domainService } from "./domain.service.js";
import { validateCreateDomain } from "./domain.validation.js";

type DomainController = {
  create: RequestHandler;
  getAll: RequestHandler;
  getStatus: RequestHandler;
  retry: RequestHandler;
};

export const domainController: DomainController = {
  create: async (request, response, next) => {
    try {
      const validation = validateCreateDomain(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const domain = await domainService.createDomain(validation.data.domain);

      if (!domain) {
        response.status(409).json({
          error: "Domain already exists"
        });
        return;
      }

      sendSuccess(response, domain, 201);
    } catch (error) {
      next(error);
    }
  },

  getAll: async (_request, response, next) => {
    try {
      const domains = await domainService.getDomains();
      sendSuccess(response, domains);
    } catch (error) {
      next(error);
    }
  },

  getStatus: async (request, response, next) => {
    try {
      const { id } = request.params;

      if (!id) {
        response.status(400).json({ error: "id is required" });
        return;
      }

      const domain = await domainService.getDomainStatus(id);

      if (!domain) {
        response.status(404).json({ error: "Domain not found" });
        return;
      }

      sendSuccess(response, domain);
    } catch (error) {
      next(error);
    }
  },

  retry: async (request, response, next) => {
    try {
      const { id } = request.params;

      if (!id) {
        response.status(400).json({ error: "id is required" });
        return;
      }

      const domain = await domainService.retryProvisioning(id);

      if (!domain) {
        response.status(404).json({ error: "Domain not found" });
        return;
      }

      sendSuccess(response, domain);
    } catch (error) {
      next(error);
    }
  }
};
