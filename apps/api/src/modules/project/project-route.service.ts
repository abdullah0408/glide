import { logger } from "../../config/logger.js";
import { caddyService } from "../domain/caddy.service.js";
import { projectReleaseRepository } from "./project-release.repository.js";
import { projectRepository } from "./project.repository.js";
import { projectRouteRepository } from "./project-route.repository.js";
import type {
  CreateRouteInput,
  UpdateRouteInput,
} from "./project-route.validation.js";
import type { RouteRecord } from "./project.types.js";

type RouteMutationResult =
  | { ok: true; route: RouteRecord }
  | {
      ok: false;
      reason:
        | "environment_not_found"
        | "service_not_found"
        | "service_release_not_found"
        | "route_not_found"
        | "route_exists"
        | "route_sync_failed";
    };

function isUniqueViolation(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    (error as { code?: unknown }).code === "23505"
  );
}

async function validateRouteTarget(
  projectId: string,
  environmentId: string,
  input: Pick<CreateRouteInput, "projectServiceId" | "serviceReleaseId">,
): Promise<"ok" | "service_not_found" | "service_release_not_found"> {
  if (input.projectServiceId) {
    const service = await projectRepository.findProjectServiceById(
      projectId,
      input.projectServiceId,
    );

    if (!service) {
      return "service_not_found";
    }
  }

  if (input.serviceReleaseId) {
    const releaseGroup =
      await projectReleaseRepository.findReleaseGroupByServiceReleaseId(
        input.serviceReleaseId,
      );

    if (
      !releaseGroup ||
      releaseGroup.projectId !== projectId ||
      releaseGroup.environmentId !== environmentId ||
      !releaseGroup.serviceReleases.some(
        (serviceRelease) => serviceRelease.id === input.serviceReleaseId,
      )
    ) {
      return "service_release_not_found";
    }
  }

  return "ok";
}

async function syncRoute(route: RouteRecord): Promise<boolean> {
  if (route.targetType !== "service_release" || !route.serviceReleaseId) {
    return true;
  }

  const releaseGroup =
    await projectReleaseRepository.findReleaseGroupByServiceReleaseId(
      route.serviceReleaseId,
    );
  const serviceRelease = releaseGroup?.serviceReleases.find(
    (item) => item.id === route.serviceReleaseId,
  );

  if (!serviceRelease?.runtimeHost || !serviceRelease.runtimePort) {
    return true;
  }

  try {
    await caddyService.applyReverseProxy(
      route.hostname,
      `${serviceRelease.runtimeHost}:${serviceRelease.runtimePort}`,
      route.projectId ?? undefined,
    );
    return true;
  } catch (error) {
    logger.warn("failed to sync route caddy config", {
      routeId: route.id,
      hostname: route.hostname,
      error,
    });
    return false;
  }
}

export const projectRouteService = {
  async listRoutes(
    projectId: string,
    environmentId: string,
  ): Promise<RouteRecord[] | null> {
    const environment = await projectRepository.findProjectEnvironmentById(
      projectId,
      environmentId,
    );

    if (!environment) {
      return null;
    }

    return projectRouteRepository.listRoutes(projectId, environmentId);
  },

  async createRoute(
    projectId: string,
    environmentId: string,
    input: CreateRouteInput,
  ): Promise<RouteMutationResult> {
    const environment = await projectRepository.findProjectEnvironmentById(
      projectId,
      environmentId,
    );

    if (!environment) {
      return { ok: false, reason: "environment_not_found" };
    }

    const targetValidation = await validateRouteTarget(
      projectId,
      environmentId,
      input,
    );

    if (targetValidation !== "ok") {
      return { ok: false, reason: targetValidation };
    }

    try {
      const route = await projectRouteRepository.createRoute(
        projectId,
        environmentId,
        input,
      );

      if (!(await syncRoute(route))) {
        return { ok: false, reason: "route_sync_failed" };
      }

      return { ok: true, route };
    } catch (error) {
      if (isUniqueViolation(error)) {
        return { ok: false, reason: "route_exists" };
      }

      throw error;
    }
  },

  async updateRoute(
    projectId: string,
    environmentId: string,
    routeId: string,
    input: UpdateRouteInput,
  ): Promise<RouteMutationResult> {
    const existing = await projectRouteRepository.findRoute(
      projectId,
      environmentId,
      routeId,
    );

    if (!existing) {
      return { ok: false, reason: "route_not_found" };
    }

    const targetValidation = await validateRouteTarget(projectId, environmentId, {
      projectServiceId: input.projectServiceId ?? existing.projectServiceId,
      serviceReleaseId: input.serviceReleaseId ?? existing.serviceReleaseId,
    });

    if (targetValidation !== "ok") {
      return { ok: false, reason: targetValidation };
    }

    const route = await projectRouteRepository.updateRoute(
      projectId,
      environmentId,
      routeId,
      input,
    );

    if (!route) {
      return { ok: false, reason: "route_not_found" };
    }

    if (!(await syncRoute(route))) {
      return { ok: false, reason: "route_sync_failed" };
    }

    return { ok: true, route };
  },

  async deleteRoute(
    projectId: string,
    environmentId: string,
    routeId: string,
  ): Promise<RouteMutationResult> {
    const route = await projectRouteRepository.findRoute(
      projectId,
      environmentId,
      routeId,
    );

    if (!route) {
      return { ok: false, reason: "route_not_found" };
    }

    if (!(await caddyService.removeDomain(route.hostname).catch(() => false))) {
      return { ok: false, reason: "route_sync_failed" };
    }

    const deleted = await projectRouteRepository.deleteRoute(
      projectId,
      environmentId,
      routeId,
    );

    if (!deleted) {
      return { ok: false, reason: "route_not_found" };
    }

    return { ok: true, route: deleted };
  },
};
