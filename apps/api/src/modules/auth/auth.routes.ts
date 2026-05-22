import { Router, type Router as ExpressRouter } from "express";
import { authController } from "./auth.controller.js";

export const authRoutes: ExpressRouter = Router();

authRoutes.get("/status", authController.status);
authRoutes.post("/setup", authController.setup);
authRoutes.post("/login", authController.login);
authRoutes.post("/logout", authController.logout);
authRoutes.post("/password", authController.changePassword);
