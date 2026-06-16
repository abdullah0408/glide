import type { RequestHandler } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import { projectRouteService } from "./project-route.service.js";
import {
  validateCreateRoute,
  validateUpdateRoute,
} from "./project-route.validation.js";

type ProjectRouteController = {
  listRoutes: RequestHandler;
  createRoute: RequestHandler;
  updateRoute: RequestHandler;
  deleteRoute: RequestHandler;
};

function routeError(reason: string): { status: number; message: string } {
  const messages: Record<string, { status: number; message: string }> = {
    environment_not_found: { status: 404, message: "Environment not found" },
    service_not_found: { status: 400, message: "Service not found" },
    service_release_not_found: {
      status: 400,
      message: "Service release not found",
    },
    route_not_found: { status: 404, message: "Route not found" },
    route_exists: { status: 409, message: "Hostname is already routed" },
    route_sync_failed: {
      status: 502,
      message: "Route was saved but Caddy sync failed",
    },
  };

  return messages[reason] ?? { status: 500, message: "Route API error" };
}

function params(
  values: Record<string, string | undefined>,
):
  | { ok: true; projectId: string; environmentId: string }
  | { ok: false; error: string } {
  const { projectId, environmentId } = values;

  if (!projectId) return { ok: false, error: "projectId is required" };
  if (!environmentId) {
    return { ok: false, error: "environmentId is required" };
  }

  return { ok: true, projectId, environmentId };
}

export const projectRouteController: ProjectRouteController = {
  listRoutes: async (request, response, next) => {
    try {
      const routeParams = params(request.params);

      if (!routeParams.ok) {
        response.status(400).json({ error: routeParams.error });
        return;
      }

      const routes = await projectRouteService.listRoutes(
        routeParams.projectId,
        routeParams.environmentId,
      );

      if (!routes) {
        response.status(404).json({ error: "Environment not found" });
        return;
      }

      sendSuccess(response, routes);
    } catch (error) {
      next(error);
    }
  },

  createRoute: async (request, response, next) => {
    try {
      const routeParams = params(request.params);

      if (!routeParams.ok) {
        response.status(400).json({ error: routeParams.error });
        return;
      }

      const validation = validateCreateRoute(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const result = await projectRouteService.createRoute(
        routeParams.projectId,
        routeParams.environmentId,
        validation.data,
      );

      if (!result.ok) {
        const error = routeError(result.reason);
        response.status(error.status).json({ error: error.message });
        return;
      }

      sendSuccess(response, result.route, 201);
    } catch (error) {
      next(error);
    }
  },

  updateRoute: async (request, response, next) => {
    try {
      const routeParams = params(request.params);
      const { routeId } = request.params;

      if (!routeParams.ok) {
        response.status(400).json({ error: routeParams.error });
        return;
      }

      if (!routeId) {
        response.status(400).json({ error: "routeId is required" });
        return;
      }

      const validation = validateUpdateRoute(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const result = await projectRouteService.updateRoute(
        routeParams.projectId,
        routeParams.environmentId,
        routeId,
        validation.data,
      );

      if (!result.ok) {
        const error = routeError(result.reason);
        response.status(error.status).json({ error: error.message });
        return;
      }

      sendSuccess(response, result.route);
    } catch (error) {
      next(error);
    }
  },

  deleteRoute: async (request, response, next) => {
    try {
      const routeParams = params(request.params);
      const { routeId } = request.params;

      if (!routeParams.ok) {
        response.status(400).json({ error: routeParams.error });
        return;
      }

      if (!routeId) {
        response.status(400).json({ error: "routeId is required" });
        return;
      }

      const result = await projectRouteService.deleteRoute(
        routeParams.projectId,
        routeParams.environmentId,
        routeId,
      );

      if (!result.ok) {
        const error = routeError(result.reason);
        response.status(error.status).json({ error: error.message });
        return;
      }

      sendSuccess(response, result.route);
    } catch (error) {
      next(error);
    }
  },
};
