import { Router, type Router as ExpressRouter } from "express";
import { requireAuth } from "../auth/auth.middleware.js";
import { userController } from "./user.controller.js";

export const userRoutes: ExpressRouter = Router();

userRoutes.use(requireAuth);

userRoutes.post("/", userController.create);
userRoutes.get("/", userController.getAll);
userRoutes.get("/:id", userController.getById);
userRoutes.patch("/:id", userController.update);
userRoutes.delete("/:id", userController.remove);
