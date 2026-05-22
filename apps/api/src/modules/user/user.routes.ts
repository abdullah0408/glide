import { Router, type Router as ExpressRouter } from "express";
import { requireAdmin, requireAuth } from "../auth/auth.middleware.js";
import { userController } from "./user.controller.js";

export const userRoutes: ExpressRouter = Router();

userRoutes.use(requireAuth, requireAdmin);

userRoutes.post("/", userController.create);
userRoutes.get("/", userController.getAll);
userRoutes.get("/:id", userController.getById);
