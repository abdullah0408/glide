import { Router, type Router as ExpressRouter } from "express";
import { requireAuth } from "../auth/auth.middleware.js";
import { requirePermission } from "../auth/permissions.js";
import { domainController } from "./domain.controller.js";

export const domainRoutes: ExpressRouter = Router();

domainRoutes.use(requireAuth);

domainRoutes.post(
  "/",
  requirePermission("domains:create"),
  domainController.create,
);
domainRoutes.get(
  "/",
  requirePermission("domains:view"),
  domainController.getAll,
);
domainRoutes.get(
  "/:id/dns-records",
  requirePermission("domains:view"),
  domainController.getDnsInstructions,
);
domainRoutes.get(
  "/:id/status",
  requirePermission("domains:view"),
  domainController.getStatus,
);
domainRoutes.post(
  "/:id/retry",
  requirePermission("domains:retry"),
  domainController.retry,
);
domainRoutes.patch(
  "/:id",
  requirePermission("domains:edit"),
  domainController.update,
);
domainRoutes.delete(
  "/:id",
  requirePermission("domains:delete"),
  domainController.remove,
);
