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
      const actor = request.auth?.user;

      if (!actor) {
        response.status(401).json({ error: "Authentication required" });
        return;
      }

      const validation = validateCreateDomain(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const result = await domainService.createDomain(validation.data, actor);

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
      const actor = request.auth?.user;
      const { id } = request.params;

      if (!actor) {
        response.status(401).json({ error: "Authentication required" });
        return;
      }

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
        if (result.reason === "domain_exists") {
          response.status(409).json({
            error: "Domain already exists",
          });
          return;
        }

        if (result.reason === "routing_sync_failed") {
          response.status(502).json({
            error: "Domain assignment could not be synced to the worker",
          });
          return;
        }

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
      const actor = request.auth?.user;
      const { id } = request.params;

      if (!actor) {
        response.status(401).json({ error: "Authentication required" });
        return;
      }

      if (!id) {
        response.status(400).json({ error: "id is required" });
        return;
      }

      const domain = await domainService.retryProvisioning(id, actor);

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
      const actor = request.auth?.user;
      const { id } = request.params;

      if (!actor) {
        response.status(401).json({ error: "Authentication required" });
        return;
      }

      if (!id) {
        response.status(400).json({ error: "id is required" });
        return;
      }

      const result = await domainService.deleteDomain(id, actor);

      if (!result.ok) {
        if (result.reason === "route_delete_failed") {
          response.status(502).json({
            error:
              "Domain route could not be removed, so the domain was not deleted",
          });
          return;
        }

        response.status(404).json({ error: "Domain not found" });
        return;
      }

      sendSuccess(response, result.domain);
    } catch (error) {
      next(error);
    }
  },
};
