import { Router, type Router as ExpressRouter } from "express";
import { requireAdmin, requireAuth } from "../auth/auth.middleware.js";
import { emailController } from "./email.controller.js";

export const emailRoutes: ExpressRouter = Router();

emailRoutes.use(requireAuth, requireAdmin);

emailRoutes.get("/", emailController.getSettings);
emailRoutes.put("/", emailController.updateSettings);
emailRoutes.post("/test", emailController.sendTest);
