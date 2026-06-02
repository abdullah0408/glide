import { Router, type Router as ExpressRouter } from "express";
import { requireAdmin, requireAuth } from "../auth/auth.middleware.js";
import { serverNodeController } from "./server-node.controller.js";

export const serverNodeRoutes: ExpressRouter = Router();

serverNodeRoutes.get("/addserver.sh", serverNodeController.addServerScript);
serverNodeRoutes.post("/register", serverNodeController.register);

serverNodeRoutes.use(requireAuth);
serverNodeRoutes.get("/", serverNodeController.list);

serverNodeRoutes.use(requireAdmin);
serverNodeRoutes.post(
  "/registration-tokens",
  serverNodeController.createRegistrationToken,
);
serverNodeRoutes.patch("/:id", serverNodeController.update);
serverNodeRoutes.delete("/:id", serverNodeController.remove);
serverNodeRoutes.post("/:id/test", serverNodeController.test);
