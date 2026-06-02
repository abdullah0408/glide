import { Router } from "express";
import { authRoutes } from "../modules/auth/auth.routes.js";
import { domainRoutes } from "../modules/domain/domain.routes.js";
import { emailRoutes } from "../modules/email/email.routes.js";
import { githubRoutes } from "../modules/github/github.routes.js";
import { healthController } from "../modules/health/health.controller.js";
import { healthRoutes } from "../modules/health/health.routes.js";
import { marketplaceRoutes } from "../modules/marketplace/marketplace.routes.js";
import { projectRoutes } from "../modules/project/project.routes.js";
import { serverNodeRoutes } from "../modules/server-node/server-node.routes.js";
import { settingsRoutes } from "../modules/settings/settings.routes.js";
import { userRoutes } from "../modules/user/user.routes.js";
import { workerRoutes } from "../modules/worker/worker.routes.js";

export const routes: Router = Router();

routes.get("/", healthController.check);
routes.use("/auth", authRoutes);
routes.use("/health", healthRoutes);
routes.use("/users", userRoutes);
routes.use("/domains", domainRoutes);
routes.use("/github", githubRoutes);
routes.use("/marketplace", marketplaceRoutes);
routes.use("/projects", projectRoutes);
routes.use("/server-nodes", serverNodeRoutes);
routes.use("/settings", settingsRoutes);
routes.use("/settings/email", emailRoutes);
routes.use("/worker", workerRoutes);
