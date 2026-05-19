import { Router } from "express";
import { domainRoutes } from "../modules/domain/domain.routes.js";
import { healthController } from "../modules/health/health.controller.js";
import { healthRoutes } from "../modules/health/health.routes.js";
import { projectRoutes } from "../modules/project/project.routes.js";
import { userRoutes } from "../modules/user/user.routes.js";

export const routes: Router = Router();

routes.get("/", healthController.check);
routes.use("/health", healthRoutes);
routes.use("/users", userRoutes);
routes.use("/domains", domainRoutes);
routes.use("/projects", projectRoutes);
