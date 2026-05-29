import { Router, type Router as ExpressRouter } from "express";
import { requireAuth } from "../auth/auth.middleware.js";
import { requirePermission } from "../auth/permissions.js";
import { githubController } from "./github.controller.js";

export const githubRoutes: ExpressRouter = Router();

githubRoutes.use(requireAuth);

githubRoutes.get(
  "/settings",
  requirePermission("github:view"),
  githubController.getSettings,
);
githubRoutes.put(
  "/settings",
  requirePermission("github:edit"),
  githubController.updateSettings,
);
githubRoutes.post(
  "/test",
  requirePermission("github:view"),
  githubController.test,
);
githubRoutes.get(
  "/repos",
  requirePermission("github:view"),
  githubController.getRepos,
);
githubRoutes.get(
  "/connect-url",
  requirePermission("github:connect"),
  githubController.getConnectUrl,
);
githubRoutes.put(
  "/connection",
  requirePermission("github:connect"),
  githubController.saveConnection,
);
githubRoutes.delete(
  "/connection",
  requirePermission("github:connect"),
  githubController.deleteConnection,
);
