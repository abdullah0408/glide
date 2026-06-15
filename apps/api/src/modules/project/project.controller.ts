import { createHmac, timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import { env } from "../../config/env.js";
import { sendSuccess } from "../../utils/api-response.js";
import { validateCreateDomain } from "../domain/domain.validation.js";
import {
  ProjectDetectionError,
  projectDetectionService,
} from "./project-detection.service.js";
import { projectAnalyticsService } from "./project-analytics.service.js";
import { validateDetectFrameworkRequest } from "./project-detection.validation.js";
import { projectService } from "./project.service.js";
import {
  normalizeGitRef,
  validateCreateEnvironment,
  validateCreateProject,
  validateCreateService,
  validateUpdateEnvironment,
  validateUpdateProject,
  validateUpdateService,
} from "./project.validation.js";

type ProjectController = {
  addDomain: RequestHandler;
  create: RequestHandler;
  detectFramework: RequestHandler;
  getAll: RequestHandler;
  getOne: RequestHandler;
  getEnvironments: RequestHandler;
  getEnvironment: RequestHandler;
  createEnvironment: RequestHandler;
  updateEnvironment: RequestHandler;
  deleteEnvironment: RequestHandler;
  getServices: RequestHandler;
  getService: RequestHandler;
  createService: RequestHandler;
  updateService: RequestHandler;
  deleteService: RequestHandler;
  update: RequestHandler;
  deploy: RequestHandler;
  rollback: RequestHandler;
  cancelDeployment: RequestHandler;
  webhook: RequestHandler;
  getDeployments: RequestHandler;
  getDeployment: RequestHandler;
  getAnalytics: RequestHandler;
  remove: RequestHandler;
};

function readGitRef(body: unknown): string | null {
  if (!body || typeof body !== "object") {
    return null;
  }

  const value = (body as Record<string, unknown>).branch;
  return value === undefined ? null : normalizeGitRef(value) || null;
}

function readOptionalId(body: unknown, field: string): string | null {
  if (!body || typeof body !== "object") {
    return null;
  }

  const value = (body as Record<string, unknown>)[field];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function readSourceDeploymentId(body: unknown): string | null {
  if (!body || typeof body !== "object") {
    return null;
  }

  const value = (body as Record<string, unknown>).deploymentId;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function projectIdParam(params: Record<string, string | undefined>): string | null {
  return params.projectId ?? params.id ?? null;
}

function safeEqual(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  return (
    leftBytes.length === rightBytes.length &&
    timingSafeEqual(leftBytes, rightBytes)
  );
}

function verifyWebhookSignature(
  secret: string,
  body: unknown,
  header: string | undefined,
  fallbackSecret: string | undefined,
): boolean {
  if (fallbackSecret && safeEqual(secret, fallbackSecret)) {
    return true;
  }

  if (!secret || !header?.startsWith("sha256=")) {
    return false;
  }

  const rawBody = JSON.stringify(body ?? {});
  const expected = `sha256=${createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex")}`;

  return safeEqual(expected, header);
}

function branchFromGithubPayload(body: unknown): string | null {
  if (!body || typeof body !== "object") {
    return null;
  }

  const ref = (body as Record<string, unknown>).ref;
  if (typeof ref !== "string") {
    return null;
  }

  if (!ref.startsWith("refs/heads/")) {
    return null;
  }

  return normalizeGitRef(ref);
}

export const projectController: ProjectController = {
  detectFramework: async (request, response, next) => {
    try {
      const validation = validateDetectFrameworkRequest(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const result = await projectDetectionService.detectFramework(
        validation.data.repositoryUrl,
      );
      sendSuccess(response, result);
    } catch (error) {
      if (error instanceof ProjectDetectionError) {
        response.status(error.statusCode).json({ error: error.message });
        return;
      }

      next(error);
    }
  },

  create: async (request, response, next) => {
    try {
      const actor = request.auth?.user;

      if (!actor) {
        response.status(401).json({ error: "Authentication required" });
        return;
      }

      const validation = validateCreateProject(
        request.body,
        env.deploymentBaseDomain,
      );

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const project = await projectService.createProject(
        validation.data,
        actor,
      );

      if (!project) {
        response.status(409).json({ error: "Project domain already exists" });
        return;
      }

      sendSuccess(response, project, 201);
    } catch (error) {
      next(error);
    }
  },

  addDomain: async (request, response, next) => {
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

      const validation = validateCreateDomain(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const result = await projectService.addDomainToProject(
        id,
        validation.data,
        actor,
      );

      if (!result.ok) {
        response
          .status(result.reason === "project_not_found" ? 404 : 409)
          .json({
            error:
              result.reason === "project_not_found"
                ? "Project not found"
                : "Domain is already assigned to another project",
          });
        return;
      }

      sendSuccess(response, result.domain, result.created ? 201 : 200);
    } catch (error) {
      next(error);
    }
  },

  getAll: async (_request, response, next) => {
    try {
      const projects = await projectService.getProjects();
      sendSuccess(response, projects);
    } catch (error) {
      next(error);
    }
  },

  getOne: async (request, response, next) => {
    try {
      const { id } = request.params;

      if (!id) {
        response.status(400).json({ error: "id is required" });
        return;
      }

      const project = await projectService.getProjectById(id);

      if (!project) {
        response.status(404).json({ error: "Project not found" });
        return;
      }

      sendSuccess(response, project);
    } catch (error) {
      next(error);
    }
  },

  getEnvironments: async (request, response, next) => {
    try {
      const { id } = request.params;

      if (!id) {
        response.status(400).json({ error: "id is required" });
        return;
      }

      const environments = await projectService.getProjectEnvironments(id);

      if (!environments) {
        response.status(404).json({ error: "Project not found" });
        return;
      }

      sendSuccess(response, environments);
    } catch (error) {
      next(error);
    }
  },

  getEnvironment: async (request, response, next) => {
    try {
      const projectId = projectIdParam(request.params);
      const { environmentId } = request.params;

      if (!projectId) {
        response.status(400).json({ error: "projectId is required" });
        return;
      }

      if (!environmentId) {
        response.status(400).json({ error: "environmentId is required" });
        return;
      }

      const environment = await projectService.getProjectEnvironment(
        projectId,
        environmentId,
      );

      if (!environment) {
        response.status(404).json({ error: "Environment not found" });
        return;
      }

      sendSuccess(response, environment);
    } catch (error) {
      next(error);
    }
  },

  createEnvironment: async (request, response, next) => {
    try {
      const projectId = projectIdParam(request.params);

      if (!projectId) {
        response.status(400).json({ error: "projectId is required" });
        return;
      }

      const validation = validateCreateEnvironment(request.body, projectId);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const result = await projectService.createProjectEnvironment(
        validation.data,
      );

      if (!result.ok) {
        response
          .status(result.reason === "environment_exists" ? 409 : 404)
          .json({
            error:
              result.reason === "environment_exists"
                ? "Environment slug already exists"
                : "Project not found",
          });
        return;
      }

      sendSuccess(response, result.environment, 201);
    } catch (error) {
      next(error);
    }
  },

  updateEnvironment: async (request, response, next) => {
    try {
      const projectId = projectIdParam(request.params);
      const { environmentId } = request.params;

      if (!projectId) {
        response.status(400).json({ error: "projectId is required" });
        return;
      }

      if (!environmentId) {
        response.status(400).json({ error: "environmentId is required" });
        return;
      }

      const validation = validateUpdateEnvironment(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const result = await projectService.updateProjectEnvironment(
        projectId,
        environmentId,
        validation.data,
      );

      if (!result.ok) {
        response.status(404).json({
          error:
            result.reason === "project_not_found"
              ? "Project not found"
              : "Environment not found",
        });
        return;
      }

      sendSuccess(response, result.environment);
    } catch (error) {
      next(error);
    }
  },

  deleteEnvironment: async (request, response, next) => {
    try {
      const projectId = projectIdParam(request.params);
      const { environmentId } = request.params;

      if (!projectId) {
        response.status(400).json({ error: "projectId is required" });
        return;
      }

      if (!environmentId) {
        response.status(400).json({ error: "environmentId is required" });
        return;
      }

      const result = await projectService.deleteProjectEnvironment(
        projectId,
        environmentId,
      );

      if (!result.ok) {
        const messages = {
          project_not_found: "Project not found",
          environment_not_found: "Environment not found",
          environment_exists: "Environment slug already exists",
          production_environment: "Production environment cannot be deleted",
          environment_in_use:
            "Environment has active releases, routes, or resources",
        };
        response
          .status(
            result.reason === "project_not_found" ||
              result.reason === "environment_not_found"
              ? 404
              : 409,
          )
          .json({ error: messages[result.reason] });
        return;
      }

      sendSuccess(response, result.environment);
    } catch (error) {
      next(error);
    }
  },

  getServices: async (request, response, next) => {
    try {
      const { id } = request.params;

      if (!id) {
        response.status(400).json({ error: "id is required" });
        return;
      }

      const services = await projectService.getProjectServices(id);

      if (!services) {
        response.status(404).json({ error: "Project not found" });
        return;
      }

      sendSuccess(response, services);
    } catch (error) {
      next(error);
    }
  },

  getService: async (request, response, next) => {
    try {
      const projectId = projectIdParam(request.params);
      const { serviceId } = request.params;

      if (!projectId) {
        response.status(400).json({ error: "projectId is required" });
        return;
      }

      if (!serviceId) {
        response.status(400).json({ error: "serviceId is required" });
        return;
      }

      const service = await projectService.getProjectService(
        projectId,
        serviceId,
      );

      if (!service) {
        response.status(404).json({ error: "Service not found" });
        return;
      }

      sendSuccess(response, service);
    } catch (error) {
      next(error);
    }
  },

  createService: async (request, response, next) => {
    try {
      const projectId = projectIdParam(request.params);

      if (!projectId) {
        response.status(400).json({ error: "projectId is required" });
        return;
      }

      const validation = validateCreateService(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const result = await projectService.createProjectService(
        projectId,
        validation.data,
      );

      if (!result.ok) {
        response
          .status(result.reason === "service_exists" ? 409 : 404)
          .json({
            error:
              result.reason === "service_exists"
                ? "Service slug already exists"
                : "Project not found",
          });
        return;
      }

      sendSuccess(response, result.service, 201);
    } catch (error) {
      next(error);
    }
  },

  updateService: async (request, response, next) => {
    try {
      const projectId = projectIdParam(request.params);
      const { serviceId } = request.params;

      if (!projectId) {
        response.status(400).json({ error: "projectId is required" });
        return;
      }

      if (!serviceId) {
        response.status(400).json({ error: "serviceId is required" });
        return;
      }

      const validation = validateUpdateService(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const result = await projectService.updateProjectService(
        projectId,
        serviceId,
        validation.data,
      );

      if (!result.ok) {
        response.status(404).json({
          error:
            result.reason === "project_not_found"
              ? "Project not found"
              : "Service not found",
        });
        return;
      }

      sendSuccess(response, result.service);
    } catch (error) {
      next(error);
    }
  },

  deleteService: async (request, response, next) => {
    try {
      const projectId = projectIdParam(request.params);
      const { serviceId } = request.params;

      if (!projectId) {
        response.status(400).json({ error: "projectId is required" });
        return;
      }

      if (!serviceId) {
        response.status(400).json({ error: "serviceId is required" });
        return;
      }

      const result = await projectService.deleteProjectService(
        projectId,
        serviceId,
      );

      if (!result.ok) {
        const messages = {
          project_not_found: "Project not found",
          service_not_found: "Service not found",
          service_exists: "Service slug already exists",
          service_in_use: "Service is still targeted by a route",
        };
        response
          .status(
            result.reason === "project_not_found" ||
              result.reason === "service_not_found"
              ? 404
              : 409,
          )
          .json({ error: messages[result.reason] });
        return;
      }

      sendSuccess(response, result.service);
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

      const validation = validateUpdateProject(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const result = await projectService.updateProject(
        id,
        validation.data,
        actor,
      );

      if (!result.ok) {
        response
          .status(result.reason === "domain_exists" ? 409 : 404)
          .json({
            error:
              result.reason === "domain_exists"
                ? "Project domain already exists"
                : "Project not found",
          });
        return;
      }

      sendSuccess(response, result.project);
    } catch (error) {
      next(error);
    }
  },

  deploy: async (request, response, next) => {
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

      let gitRef: string | null = null;

      try {
        gitRef = readGitRef(request.body);
      } catch (error) {
        response.status(400).json({
          error: error instanceof Error ? error.message : "Invalid branch",
        });
        return;
      }

      const deployment = await projectService.deployProject(id, actor, {
        buildServerId: readOptionalId(request.body, "buildServerId"),
        deployServerId: readOptionalId(request.body, "deployServerId"),
        gitRef,
      });

      if (!deployment) {
        response.status(404).json({ error: "Project not found" });
        return;
      }

      sendSuccess(response, deployment, 201);
    } catch (error) {
      next(error);
    }
  },

  rollback: async (request, response, next) => {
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

      const result = await projectService.rollbackProject(
        id,
        readSourceDeploymentId(request.body),
        actor,
      );

      if (!result.ok) {
        const messages = {
          project_not_found: "Project not found",
          source_not_found: "Rollback source deployment not found",
          source_not_running: "Rollback source must be a running deployment with a commit",
          unsupported_project_kind: "Rollback is only supported for Git projects",
        };
        response
          .status(result.reason === "project_not_found" ? 404 : 400)
          .json({ error: messages[result.reason] });
        return;
      }

      sendSuccess(response, result.deployment, 201);
    } catch (error) {
      next(error);
    }
  },

  cancelDeployment: async (request, response, next) => {
    try {
      const { id, deploymentId } = request.params;

      if (!id) {
        response.status(400).json({ error: "id is required" });
        return;
      }

      if (!deploymentId) {
        response.status(400).json({ error: "deploymentId is required" });
        return;
      }

      const result = await projectService.cancelDeployment(id, deploymentId);

      if (!result.ok) {
        response
          .status(result.reason === "deployment_not_found" ? 404 : 409)
          .json({
            error:
              result.reason === "deployment_not_found"
                ? "Deployment not found"
                : "Deployment cannot be canceled",
          });
        return;
      }

      sendSuccess(response, result.deployment);
    } catch (error) {
      next(error);
    }
  },

  webhook: async (request, response, next) => {
    try {
      const { id } = request.params;

      if (!id) {
        response.status(400).json({ error: "id is required" });
        return;
      }

      const project = await projectService.getProjectById(id);

      if (!project) {
        response.status(404).json({ error: "Project not found" });
        return;
      }

      if (
        !verifyWebhookSignature(
          project.webhookSecret,
          request.body,
          request.header("X-Hub-Signature-256") ?? undefined,
          request.header("X-Glide-Webhook-Secret") ??
            (typeof request.query.secret === "string"
              ? request.query.secret
              : undefined),
        )
      ) {
        response.status(401).json({ error: "Invalid webhook signature" });
        return;
      }

      const branch = branchFromGithubPayload(request.body);

      if (project.branch && branch && branch !== project.branch) {
        sendSuccess(response, { accepted: false, reason: "branch_ignored" });
        return;
      }

      const deployment = await projectService.deployProjectFromWebhook(
        id,
        branch,
      );

      if (!deployment) {
        response.status(404).json({ error: "Project not found" });
        return;
      }

      sendSuccess(response, { accepted: true, deployment }, 202);
    } catch (error) {
      next(error);
    }
  },

  getDeployments: async (request, response, next) => {
    try {
      const { id } = request.params;

      if (!id) {
        response.status(400).json({ error: "id is required" });
        return;
      }

      const deployments = await projectService.getDeployments(id);

      if (!deployments) {
        response.status(404).json({ error: "Project not found" });
        return;
      }

      sendSuccess(response, deployments);
    } catch (error) {
      next(error);
    }
  },

  getDeployment: async (request, response, next) => {
    try {
      const { id, deploymentId } = request.params;

      if (!id) {
        response.status(400).json({ error: "id is required" });
        return;
      }

      if (!deploymentId) {
        response.status(400).json({ error: "deploymentId is required" });
        return;
      }

      const deployment = await projectService.getDeployment(id, deploymentId);

      if (!deployment) {
        response.status(404).json({ error: "Deployment not found" });
        return;
      }

      sendSuccess(response, deployment);
    } catch (error) {
      next(error);
    }
  },

  getAnalytics: async (request, response, next) => {
    try {
      const { id } = request.params;

      if (!id) {
        response.status(400).json({ error: "id is required" });
        return;
      }

      const entries = await projectAnalyticsService.getRequestLogs(
        id,
        request.query.limit,
      );

      if (!entries) {
        response.status(404).json({ error: "Project not found" });
        return;
      }

      sendSuccess(response, entries);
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

      const project = await projectService.deleteProject(id, actor);

      if (!project) {
        response.status(404).json({ error: "Project not found" });
        return;
      }

      sendSuccess(response, project);
    } catch (error) {
      next(error);
    }
  },
};
