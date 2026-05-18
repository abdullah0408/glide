import { Router, type Router as ExpressRouter } from "express";
import { domainController } from "./domain.controller.js";

export const domainRoutes: ExpressRouter = Router();

domainRoutes.post("/", domainController.create);
domainRoutes.get("/", domainController.getAll);
domainRoutes.get("/:id/status", domainController.getStatus);
domainRoutes.post("/:id/retry", domainController.retry);
