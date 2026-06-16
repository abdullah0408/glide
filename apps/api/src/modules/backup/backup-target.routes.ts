import { Router, type Router as ExpressRouter } from "express";
import { requireAdmin, requireAuth } from "../auth/auth.middleware.js";
import { backupTargetController } from "./backup-target.controller.js";

export const backupTargetRoutes: ExpressRouter = Router();

backupTargetRoutes.use(requireAuth, requireAdmin);

backupTargetRoutes.get("/", backupTargetController.list);
backupTargetRoutes.post("/", backupTargetController.create);
backupTargetRoutes.patch("/:id", backupTargetController.update);
backupTargetRoutes.delete("/:id", backupTargetController.remove);
