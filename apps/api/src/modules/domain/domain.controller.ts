import type { RequestHandler } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import { domainService } from "./domain.service.js";
import {
  validateCreateDomain,
  validateUpdateDomain,
} from "./domain.validation.js";

type DomainController = {
  create: RequestHandler;
  getAll: RequestHandler;
  getDnsInstructions: RequestHandler;
  getStatus: RequestHandler;
  update: RequestHandler;
  retry: RequestHandler;
  remove: RequestHandler;
};

export const domainController: DomainController = {
  create: async (request, response, next) => {
    try {
      const validation = validateCreateDomain(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const result = await domainService.createDomain(validation.data);

      if (!result.ok) {
        if (result.reason === "project_not_found") {
          response.status(404).json({
            error: "Project not found",
          });
          return;
        }

        response.status(409).json({
          error: "Domain already exists",
        });
        return;
      }

      sendSuccess(response, result.domain, 201);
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

  getDnsInstructions: async (request, response, next) => {
    try {
      const { id } = request.params;

      if (!id) {
        response.status(400).json({ error: "id is required" });
        return;
      }

      const instructions = await domainService.getDnsInstructions(id);

      if (!instructions) {
        response.status(404).json({ error: "Domain not found" });
        return;
      }

      sendSuccess(response, instructions);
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

  update: async (request, response, next) => {
    try {
      const { id } = request.params;

      if (!id) {
        response.status(400).json({ error: "id is required" });
        return;
      }

      const validation = validateUpdateDomain(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const result = await domainService.updateDomain(id, validation.data);

      if (!result.ok) {
        response.status(404).json({
          error:
            result.reason === "project_not_found"
              ? "Project not found"
              : "Domain not found",
        });
        return;
      }

      sendSuccess(response, result.domain);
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
  },

  remove: async (request, response, next) => {
    try {
      const { id } = request.params;

      if (!id) {
        response.status(400).json({ error: "id is required" });
        return;
      }

      const domain = await domainService.deleteDomain(id);

      if (!domain) {
        response.status(404).json({ error: "Domain not found" });
        return;
      }

      sendSuccess(response, domain);
    } catch (error) {
      next(error);
    }
  },
};
