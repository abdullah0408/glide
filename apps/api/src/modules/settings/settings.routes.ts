import { Router, type Router as ExpressRouter } from "express";
import { requireAdmin, requireAuth } from "../auth/auth.middleware.js";
import { settingsController } from "./settings.controller.js";

export const settingsRoutes: ExpressRouter = Router();

settingsRoutes.use(requireAuth, requireAdmin);

settingsRoutes.get("/dashboard-domains", settingsController.getDashboardDomains);
settingsRoutes.put(
  "/dashboard-domains",
  settingsController.updateDashboardDomains,
);
settingsRoutes.get("/deployment", settingsController.getDeploymentSettings);
settingsRoutes.put("/deployment", settingsController.updateDeploymentSettings);
