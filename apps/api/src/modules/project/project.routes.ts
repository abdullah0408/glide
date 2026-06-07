import { Router, type Router as ExpressRouter } from "express";
import { requireAuth } from "../auth/auth.middleware.js";
import { requirePermission } from "../auth/permissions.js";
import { projectController } from "./project.controller.js";

export const projectRoutes: ExpressRouter = Router();

projectRoutes.post("/:id/webhooks/github", projectController.webhook);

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
projectRoutes.post(
  "/:id/domains",
  requirePermission("projects:edit"),
  requirePermission("domains:create"),
  requirePermission("domains:edit"),
  projectController.addDomain,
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
projectRoutes.get(
  "/:id/environments",
  requirePermission("projects:view"),
  projectController.getEnvironments,
);
projectRoutes.get(
  "/:id/services",
  requirePermission("projects:view"),
  projectController.getServices,
);
projectRoutes.post(
  "/:id/deployments",
  requirePermission("projects:deploy"),
  projectController.deploy,
);
projectRoutes.post(
  "/:id/deployments/rollback",
  requirePermission("projects:deploy"),
  projectController.rollback,
);
projectRoutes.get(
  "/:id/deployments",
  requirePermission("logs:view"),
  projectController.getDeployments,
);
projectRoutes.post(
  "/:id/deployments/:deploymentId/cancel",
  requirePermission("projects:deploy"),
  projectController.cancelDeployment,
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
