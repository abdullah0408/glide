import { Router, type Router as ExpressRouter } from "express";
import { requireAuth } from "../auth/auth.middleware.js";
import { requirePermission } from "../auth/permissions.js";
import { marketplaceController } from "./marketplace.controller.js";

export const marketplaceRoutes: ExpressRouter = Router();

marketplaceRoutes.use(requireAuth);

marketplaceRoutes.get(
  "/templates",
  requirePermission("marketplace:view"),
  marketplaceController.list,
);
marketplaceRoutes.get(
  "/templates/:slug",
  requirePermission("marketplace:view"),
  marketplaceController.get,
);
marketplaceRoutes.post(
  "/install",
  requirePermission("marketplace:install"),
  marketplaceController.install,
);
