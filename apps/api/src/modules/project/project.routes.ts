import { Router, type Router as ExpressRouter } from "express";
import { requireAuth } from "../auth/auth.middleware.js";
import { requirePermission } from "../auth/permissions.js";
import { projectController } from "./project.controller.js";

export const projectRoutes: ExpressRouter = Router();

projectRoutes.use(requireAuth);

projectRoutes.post(
  "/detect-framework",
  requirePermission("projects:create"),
  projectController.detectFramework,
);
projectRoutes.post(
  "/",
  requirePermission("projects:create"),
  projectController.create,
);
projectRoutes.get(
  "/",
  requirePermission("projects:view"),
  projectController.getAll,
);
projectRoutes.patch(
  "/:id",
  requirePermission("projects:edit"),
  projectController.update,
);
projectRoutes.delete(
  "/:id",
  requirePermission("projects:delete"),
  projectController.remove,
);
projectRoutes.get(
  "/:id/analytics",
  requirePermission("logs:view"),
  projectController.getAnalytics,
);
projectRoutes.post(
  "/:id/deployments",
  requirePermission("projects:deploy"),
  projectController.deploy,
);
projectRoutes.get(
  "/:id/deployments",
  requirePermission("logs:view"),
  projectController.getDeployments,
);
projectRoutes.get(
  "/:id/deployments/:deploymentId",
  requirePermission("logs:view"),
  projectController.getDeployment,
);
projectRoutes.get(
  "/:id",
  requirePermission("projects:view"),
  projectController.getOne,
);
