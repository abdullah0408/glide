import { Router, type Router as ExpressRouter } from "express";
import { requireAuth } from "../auth/auth.middleware.js";
import { projectController } from "./project.controller.js";

export const projectRoutes: ExpressRouter = Router();

projectRoutes.post("/detect-framework", projectController.detectFramework);

projectRoutes.use(requireAuth);

projectRoutes.post("/", projectController.create);
projectRoutes.get("/", projectController.getAll);
projectRoutes.patch("/:id", projectController.update);
projectRoutes.delete("/:id", projectController.remove);
projectRoutes.get("/:id/analytics", projectController.getAnalytics);
projectRoutes.post("/:id/deployments", projectController.deploy);
projectRoutes.get("/:id/deployments", projectController.getDeployments);
projectRoutes.get(
  "/:id/deployments/:deploymentId",
  projectController.getDeployment,
);
projectRoutes.get("/:id", projectController.getOne);
