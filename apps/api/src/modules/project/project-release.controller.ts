import type { RequestHandler } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import { projectReleaseService } from "./project-release.service.js";
import {
  validateCreateReleaseGroup,
  validatePromoteReleaseGroup,
} from "./project-release.validation.js";

type ProjectReleaseController = {
  listReleaseGroups: RequestHandler;
  createReleaseGroup: RequestHandler;
  getReleaseGroup: RequestHandler;
  promoteReleaseGroup: RequestHandler;
  discardReleaseGroup: RequestHandler;
  cancelReleaseGroup: RequestHandler;
  listServiceReleases: RequestHandler;
  getServiceRelease: RequestHandler;
  getServiceReleaseLogs: RequestHandler;
  retryServiceRelease: RequestHandler;
  stopServiceRelease: RequestHandler;
};

function requireProjectEnvironmentParams(
  params: Record<string, string | undefined>,
):
  | {
      ok: true;
      projectId: string;
      environmentId: string;
    }
  | {
      ok: false;
      error: string;
    } {
  const { projectId, environmentId } = params;

  if (!projectId) {
    return { ok: false, error: "projectId is required" };
  }

  if (!environmentId) {
    return { ok: false, error: "environmentId is required" };
  }

  return { ok: true, projectId, environmentId };
}

function releaseGroupError(reason: string): { status: number; message: string } {
  const messages: Record<string, { status: number; message: string }> = {
    project_not_found: { status: 404, message: "Project not found" },
    environment_not_found: { status: 404, message: "Environment not found" },
    release_group_not_found: {
      status: 404,
      message: "Release group not found",
    },
    service_not_found: { status: 400, message: "Service not found" },
    no_services: {
      status: 400,
      message: "At least one service is required",
    },
    active_release: {
      status: 409,
      message: "Active release group cannot be discarded",
    },
    not_retryable: {
      status: 409,
      message: "Only failed service releases can be retried",
    },
    required_services_pending: {
      status: 409,
      message: "Required services are still pending",
    },
    required_services_failed: {
      status: 409,
      message:
        "This release has failed required services. Promoting it may break traffic.",
    },
  };

  return messages[reason] ?? { status: 500, message: "Release API error" };
}

export const projectReleaseController: ProjectReleaseController = {
  listReleaseGroups: async (request, response, next) => {
    try {
      const params = requireProjectEnvironmentParams(request.params);

      if (!params.ok) {
        response.status(400).json({ error: params.error });
        return;
      }

      const releaseGroups = await projectReleaseService.listReleaseGroups(
        params.projectId,
        params.environmentId,
      );

      if (!releaseGroups) {
        response.status(404).json({ error: "Environment not found" });
        return;
      }

      sendSuccess(response, releaseGroups);
    } catch (error) {
      next(error);
    }
  },

  createReleaseGroup: async (request, response, next) => {
    try {
      const actor = request.auth?.user;
      const params = requireProjectEnvironmentParams(request.params);

      if (!actor) {
        response.status(401).json({ error: "Authentication required" });
        return;
      }

      if (!params.ok) {
        response.status(400).json({ error: params.error });
        return;
      }

      const validation = validateCreateReleaseGroup(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const result = await projectReleaseService.createReleaseGroup(
        params.projectId,
        params.environmentId,
        actor.id,
        validation.data,
      );

      if (!result.ok) {
        const error = releaseGroupError(result.reason);
        response.status(error.status).json({ error: error.message });
        return;
      }

      sendSuccess(response, result.releaseGroup, 201);
    } catch (error) {
      next(error);
    }
  },

  getReleaseGroup: async (request, response, next) => {
    try {
      const params = requireProjectEnvironmentParams(request.params);
      const { releaseGroupId } = request.params;

      if (!params.ok) {
        response.status(400).json({ error: params.error });
        return;
      }

      if (!releaseGroupId) {
        response.status(400).json({ error: "releaseGroupId is required" });
        return;
      }

      const releaseGroup = await projectReleaseService.getReleaseGroup(
        params.projectId,
        params.environmentId,
        releaseGroupId,
      );

      if (!releaseGroup) {
        response.status(404).json({ error: "Release group not found" });
        return;
      }

      sendSuccess(response, releaseGroup);
    } catch (error) {
      next(error);
    }
  },

  promoteReleaseGroup: async (request, response, next) => {
    try {
      const params = requireProjectEnvironmentParams(request.params);
      const { releaseGroupId } = request.params;

      if (!params.ok) {
        response.status(400).json({ error: params.error });
        return;
      }

      if (!releaseGroupId) {
        response.status(400).json({ error: "releaseGroupId is required" });
        return;
      }

      const validation = validatePromoteReleaseGroup(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const result = await projectReleaseService.promoteReleaseGroup(
        params.projectId,
        params.environmentId,
        releaseGroupId,
        validation.data.acceptPartialPromotionWarning,
      );

      if (!result.ok) {
        const error = releaseGroupError(result.reason);
        response.status(error.status).json({ error: result.warning ?? error.message });
        return;
      }

      sendSuccess(response, result.releaseGroup);
    } catch (error) {
      next(error);
    }
  },

  discardReleaseGroup: async (request, response, next) => {
    try {
      const params = requireProjectEnvironmentParams(request.params);
      const { releaseGroupId } = request.params;

      if (!params.ok) {
        response.status(400).json({ error: params.error });
        return;
      }

      if (!releaseGroupId) {
        response.status(400).json({ error: "releaseGroupId is required" });
        return;
      }

      const result = await projectReleaseService.discardReleaseGroup(
        params.projectId,
        params.environmentId,
        releaseGroupId,
      );

      if (!result.ok) {
        const error = releaseGroupError(result.reason);
        response.status(error.status).json({ error: error.message });
        return;
      }

      sendSuccess(response, result.releaseGroup);
    } catch (error) {
      next(error);
    }
  },

  cancelReleaseGroup: async (request, response, next) => {
    try {
      const params = requireProjectEnvironmentParams(request.params);
      const { releaseGroupId } = request.params;

      if (!params.ok) {
        response.status(400).json({ error: params.error });
        return;
      }

      if (!releaseGroupId) {
        response.status(400).json({ error: "releaseGroupId is required" });
        return;
      }

      const result = await projectReleaseService.cancelReleaseGroup(
        params.projectId,
        params.environmentId,
        releaseGroupId,
      );

      if (!result.ok) {
        const error = releaseGroupError(result.reason);
        response.status(error.status).json({ error: error.message });
        return;
      }

      sendSuccess(response, result.releaseGroup);
    } catch (error) {
      next(error);
    }
  },

  listServiceReleases: async (request, response, next) => {
    try {
      const params = requireProjectEnvironmentParams(request.params);
      const { releaseGroupId } = request.params;

      if (!params.ok) {
        response.status(400).json({ error: params.error });
        return;
      }

      if (!releaseGroupId) {
        response.status(400).json({ error: "releaseGroupId is required" });
        return;
      }

      const serviceReleases = await projectReleaseService.listServiceReleases(
        params.projectId,
        params.environmentId,
        releaseGroupId,
      );

      if (!serviceReleases) {
        response.status(404).json({ error: "Release group not found" });
        return;
      }

      sendSuccess(response, serviceReleases);
    } catch (error) {
      next(error);
    }
  },

  getServiceRelease: async (request, response, next) => {
    try {
      const params = requireProjectEnvironmentParams(request.params);
      const { releaseGroupId, serviceReleaseId } = request.params;

      if (!params.ok) {
        response.status(400).json({ error: params.error });
        return;
      }

      if (!releaseGroupId || !serviceReleaseId) {
        response.status(400).json({
          error: !releaseGroupId
            ? "releaseGroupId is required"
            : "serviceReleaseId is required",
        });
        return;
      }

      const serviceRelease = await projectReleaseService.getServiceRelease(
        params.projectId,
        params.environmentId,
        releaseGroupId,
        serviceReleaseId,
      );

      if (!serviceRelease) {
        response.status(404).json({ error: "Service release not found" });
        return;
      }

      sendSuccess(response, serviceRelease);
    } catch (error) {
      next(error);
    }
  },

  getServiceReleaseLogs: async (request, response, next) => {
    try {
      const params = requireProjectEnvironmentParams(request.params);
      const { releaseGroupId, serviceReleaseId } = request.params;

      if (!params.ok) {
        response.status(400).json({ error: params.error });
        return;
      }

      if (!releaseGroupId || !serviceReleaseId) {
        response.status(400).json({
          error: !releaseGroupId
            ? "releaseGroupId is required"
            : "serviceReleaseId is required",
        });
        return;
      }

      const logs = await projectReleaseService.serviceReleaseLogs(
        params.projectId,
        params.environmentId,
        releaseGroupId,
        serviceReleaseId,
      );

      if (!logs) {
        response.status(404).json({ error: "Service release not found" });
        return;
      }

      sendSuccess(response, logs);
    } catch (error) {
      next(error);
    }
  },

  retryServiceRelease: async (request, response, next) => {
    try {
      const params = requireProjectEnvironmentParams(request.params);
      const { releaseGroupId, serviceReleaseId } = request.params;

      if (!params.ok) {
        response.status(400).json({ error: params.error });
        return;
      }

      if (!releaseGroupId || !serviceReleaseId) {
        response.status(400).json({
          error: !releaseGroupId
            ? "releaseGroupId is required"
            : "serviceReleaseId is required",
        });
        return;
      }

      const result = await projectReleaseService.retryServiceRelease(
        params.projectId,
        params.environmentId,
        releaseGroupId,
        serviceReleaseId,
      );

      if (!result.ok) {
        const error = releaseGroupError(result.reason);
        response.status(error.status).json({ error: error.message });
        return;
      }

      sendSuccess(response, result.releaseGroup);
    } catch (error) {
      next(error);
    }
  },

  stopServiceRelease: async (request, response, next) => {
    try {
      const params = requireProjectEnvironmentParams(request.params);
      const { releaseGroupId, serviceReleaseId } = request.params;

      if (!params.ok) {
        response.status(400).json({ error: params.error });
        return;
      }

      if (!releaseGroupId || !serviceReleaseId) {
        response.status(400).json({
          error: !releaseGroupId
            ? "releaseGroupId is required"
            : "serviceReleaseId is required",
        });
        return;
      }

      const result = await projectReleaseService.stopServiceRelease(
        params.projectId,
        params.environmentId,
        releaseGroupId,
        serviceReleaseId,
      );

      if (!result.ok) {
        const error = releaseGroupError(result.reason);
        response.status(error.status).json({ error: error.message });
        return;
      }

      sendSuccess(response, result.releaseGroup);
    } catch (error) {
      next(error);
    }
  },
};
