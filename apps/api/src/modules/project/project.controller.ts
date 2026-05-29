import type { RequestHandler } from "express";
import { env } from "../../config/env.js";
import { sendSuccess } from "../../utils/api-response.js";
import {
  ProjectDetectionError,
  projectDetectionService,
} from "./project-detection.service.js";
import { projectAnalyticsService } from "./project-analytics.service.js";
import { validateDetectFrameworkRequest } from "./project-detection.validation.js";
import { projectService } from "./project.service.js";
import {
  validateCreateProject,
  validateUpdateProject,
} from "./project.validation.js";

type ProjectController = {
  create: RequestHandler;
  detectFramework: RequestHandler;
  getAll: RequestHandler;
  getOne: RequestHandler;
  update: RequestHandler;
  deploy: RequestHandler;
  getDeployments: RequestHandler;
  getDeployment: RequestHandler;
  getAnalytics: RequestHandler;
  remove: RequestHandler;
};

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

      const deployment = await projectService.deployProject(id, actor);

      if (!deployment) {
        response.status(404).json({ error: "Project not found" });
        return;
      }

      sendSuccess(response, deployment, 201);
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
