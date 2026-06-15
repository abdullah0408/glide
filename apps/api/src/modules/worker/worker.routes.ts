import { Router, type Router as ExpressRouter } from "express";
import { requireWorkerAuth } from "./worker-auth.middleware.js";
import { workerController } from "./worker.controller.js";

export const workerRoutes: ExpressRouter = Router();

workerRoutes.use(requireWorkerAuth);

workerRoutes.post("/heartbeat", workerController.heartbeat);
workerRoutes.get("/jobs/:jobId", workerController.getJobManifest);
workerRoutes.get("/jobs/:jobId/cancellation", workerController.getCancellation);
workerRoutes.post("/jobs/:jobId/status", workerController.updateJobStatus);
workerRoutes.post("/jobs/:jobId/logs", workerController.appendJobLogs);
workerRoutes.get(
  "/service-releases/:serviceReleaseId",
  workerController.getServiceReleaseManifest,
);
workerRoutes.get(
  "/service-releases/:serviceReleaseId/cancellation",
  workerController.getServiceReleaseCancellation,
);
workerRoutes.post(
  "/service-releases/:serviceReleaseId/status",
  workerController.updateServiceReleaseStatus,
);
workerRoutes.post(
  "/service-releases/:serviceReleaseId/logs",
  workerController.appendServiceReleaseLogs,
);
workerRoutes.post(
  "/service-releases/:serviceReleaseId/health",
  workerController.updateServiceReleaseHealth,
);
