import { Router, type Router as ExpressRouter } from "express";
import { requireAuth } from "../auth/auth.middleware.js";
import { domainController } from "./domain.controller.js";

export const domainRoutes: ExpressRouter = Router();

domainRoutes.use(requireAuth);

domainRoutes.post("/", domainController.create);
domainRoutes.get("/", domainController.getAll);
domainRoutes.get("/:id/dns-records", domainController.getDnsInstructions);
domainRoutes.get("/:id/status", domainController.getStatus);
domainRoutes.post("/:id/retry", domainController.retry);
domainRoutes.patch("/:id", domainController.update);
domainRoutes.delete("/:id", domainController.remove);
