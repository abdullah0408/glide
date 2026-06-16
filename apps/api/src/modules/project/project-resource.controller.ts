import type { RequestHandler } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import { projectResourceService } from "./project-resource.service.js";
import {
  validateCreateBackupPolicy,
  validateCreateResource,
  validateUpdateBackupPolicy,
  validateUpdateResource,
} from "./project-resource.validation.js";

type ProjectResourceController = {
  listResources: RequestHandler;
  createResource: RequestHandler;
  updateResource: RequestHandler;
  deleteResource: RequestHandler;
  listBackupPolicies: RequestHandler;
  createBackupPolicy: RequestHandler;
  updateBackupPolicy: RequestHandler;
  runBackupPolicy: RequestHandler;
  listBackupRuns: RequestHandler;
};

function params(values: Record<string, string | undefined>) {
  const { projectId, environmentId } = values;
  if (!projectId) return { ok: false as const, error: "projectId is required" };
  if (!environmentId) {
    return { ok: false as const, error: "environmentId is required" };
  }
  return { ok: true as const, projectId, environmentId };
}

function resourceError(reason: string) {
  const messages: Record<string, { status: number; message: string }> = {
    environment_not_found: { status: 404, message: "Environment not found" },
    resource_not_found: { status: 404, message: "Resource not found" },
    resource_exists: { status: 409, message: "Resource name already exists" },
    policy_not_found: { status: 404, message: "Backup policy not found" },
  };
  return messages[reason] ?? { status: 500, message: "Resource API error" };
}

export const projectResourceController: ProjectResourceController = {
  listResources: async (request, response, next) => {
    try {
      const routeParams = params(request.params);
      if (!routeParams.ok) {
        response.status(400).json({ error: routeParams.error });
        return;
      }
      const resources = await projectResourceService.listResources(
        routeParams.projectId,
        routeParams.environmentId,
      );
      if (!resources) {
        response.status(404).json({ error: "Environment not found" });
        return;
      }
      sendSuccess(response, resources);
    } catch (error) {
      next(error);
    }
  },

  createResource: async (request, response, next) => {
    try {
      const routeParams = params(request.params);
      if (!routeParams.ok) {
        response.status(400).json({ error: routeParams.error });
        return;
      }
      const validation = validateCreateResource(request.body);
      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }
      const result = await projectResourceService.createResource(
        routeParams.projectId,
        routeParams.environmentId,
        validation.data,
      );
      if (!result.ok) {
        const error = resourceError(result.reason);
        response.status(error.status).json({ error: error.message });
        return;
      }
      sendSuccess(response, result.resource, 201);
    } catch (error) {
      next(error);
    }
  },

  updateResource: async (request, response, next) => {
    try {
      const routeParams = params(request.params);
      const { resourceId } = request.params;
      if (!routeParams.ok || !resourceId) {
        response
          .status(400)
          .json({ error: routeParams.ok ? "resourceId is required" : routeParams.error });
        return;
      }
      const validation = validateUpdateResource(request.body);
      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }
      const result = await projectResourceService.updateResource(
        routeParams.projectId,
        routeParams.environmentId,
        resourceId,
        validation.data,
      );
      if (!result.ok) {
        const error = resourceError(result.reason);
        response.status(error.status).json({ error: error.message });
        return;
      }
      sendSuccess(response, result.resource);
    } catch (error) {
      next(error);
    }
  },

  deleteResource: async (request, response, next) => {
    try {
      const routeParams = params(request.params);
      const { resourceId } = request.params;
      if (!routeParams.ok || !resourceId) {
        response
          .status(400)
          .json({ error: routeParams.ok ? "resourceId is required" : routeParams.error });
        return;
      }
      const result = await projectResourceService.deleteResource(
        routeParams.projectId,
        routeParams.environmentId,
        resourceId,
      );
      if (!result.ok) {
        const error = resourceError(result.reason);
        response.status(error.status).json({ error: error.message });
        return;
      }
      sendSuccess(response, result.resource);
    } catch (error) {
      next(error);
    }
  },

  listBackupPolicies: async (request, response, next) => {
    try {
      const routeParams = params(request.params);
      const { resourceId } = request.params;
      if (!routeParams.ok || !resourceId) {
        response
          .status(400)
          .json({ error: routeParams.ok ? "resourceId is required" : routeParams.error });
        return;
      }
      const policies = await projectResourceService.listBackupPolicies(
        routeParams.projectId,
        routeParams.environmentId,
        resourceId,
      );
      if (!policies) {
        response.status(404).json({ error: "Resource not found" });
        return;
      }
      sendSuccess(response, policies);
    } catch (error) {
      next(error);
    }
  },

  createBackupPolicy: async (request, response, next) => {
    try {
      const routeParams = params(request.params);
      const { resourceId } = request.params;
      if (!routeParams.ok || !resourceId) {
        response
          .status(400)
          .json({ error: routeParams.ok ? "resourceId is required" : routeParams.error });
        return;
      }
      const validation = validateCreateBackupPolicy(request.body);
      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }
      const result = await projectResourceService.createBackupPolicy(
        routeParams.projectId,
        routeParams.environmentId,
        resourceId,
        validation.data,
      );
      if (!result.ok) {
        const error = resourceError(result.reason);
        response.status(error.status).json({ error: error.message });
        return;
      }
      sendSuccess(response, result.policy, 201);
    } catch (error) {
      next(error);
    }
  },

  updateBackupPolicy: async (request, response, next) => {
    try {
      const routeParams = params(request.params);
      const { resourceId, policyId } = request.params;
      if (!routeParams.ok || !resourceId || !policyId) {
        response.status(400).json({
          error: !routeParams.ok
            ? routeParams.error
            : !resourceId
              ? "resourceId is required"
              : "policyId is required",
        });
        return;
      }
      const validation = validateUpdateBackupPolicy(request.body);
      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }
      const result = await projectResourceService.updateBackupPolicy(
        routeParams.projectId,
        routeParams.environmentId,
        resourceId,
        policyId,
        validation.data,
      );
      if (!result.ok) {
        const error = resourceError(result.reason);
        response.status(error.status).json({ error: error.message });
        return;
      }
      sendSuccess(response, result.policy);
    } catch (error) {
      next(error);
    }
  },

  runBackupPolicy: async (request, response, next) => {
    try {
      const routeParams = params(request.params);
      const { resourceId, policyId } = request.params;
      if (!routeParams.ok || !resourceId || !policyId) {
        response.status(400).json({ error: "resourceId and policyId are required" });
        return;
      }
      const run = await projectResourceService.createBackupRun(
        routeParams.projectId,
        routeParams.environmentId,
        resourceId,
        policyId,
      );
      if (!run) {
        response.status(404).json({ error: "Backup policy not found" });
        return;
      }
      sendSuccess(response, run, 201);
    } catch (error) {
      next(error);
    }
  },

  listBackupRuns: async (request, response, next) => {
    try {
      const routeParams = params(request.params);
      const { resourceId, policyId } = request.params;
      if (!routeParams.ok || !resourceId || !policyId) {
        response.status(400).json({ error: "resourceId and policyId are required" });
        return;
      }
      const runs = await projectResourceService.listBackupRuns(
        routeParams.projectId,
        routeParams.environmentId,
        resourceId,
        policyId,
      );
      if (!runs) {
        response.status(404).json({ error: "Backup policy not found" });
        return;
      }
      sendSuccess(response, runs);
    } catch (error) {
      next(error);
    }
  },
};
