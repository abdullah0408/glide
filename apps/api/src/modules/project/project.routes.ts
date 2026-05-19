import { Router, type Router as ExpressRouter } from "express";
import { projectController } from "./project.controller.js";

export const projectRoutes: ExpressRouter = Router();

projectRoutes.post("/", projectController.create);
projectRoutes.get("/", projectController.getAll);
projectRoutes.post("/:id/deployments", projectController.deploy);
projectRoutes.get("/:id/deployments", projectController.getDeployments);
projectRoutes.get(
  "/:id/deployments/:deploymentId",
  projectController.getDeployment
);
