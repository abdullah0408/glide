import type { RequestHandler } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import {
  isDeploymentStatus,
  workerService,
  type WorkerJobStatusPatch,
} from "./worker.service.js";

type WorkerController = {
  getJobManifest: RequestHandler;
  updateJobStatus: RequestHandler;
  appendJobLogs: RequestHandler;
  getCancellation: RequestHandler;
};

function errorStatus(error: unknown): number {
  if (
    error &&
    typeof error === "object" &&
    "statusCode" in error &&
    typeof error.statusCode === "number"
  ) {
    return error.statusCode;
  }

  return 500;
}

function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "string") {
    throw new Error(`${field} must be a string`);
  }

  return value;
}

function optionalNumber(value: unknown, field: string): number | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new Error(`${field} must be an integer`);
  }

  return value;
}

function parseStatusPatch(body: unknown): WorkerJobStatusPatch {
  if (!body || typeof body !== "object") {
    throw new Error("Request body must be an object");
  }

  const payload = body as Record<string, unknown>;
  const { status } = payload;

  if (!isDeploymentStatus(status)) {
    throw new Error("status is required");
  }

  const patch: WorkerJobStatusPatch = { status };
  const commitSha = optionalString(payload.commitSha, "commitSha");
  const imageTag = optionalString(payload.imageTag, "imageTag");
  const containerName = optionalString(payload.containerName, "containerName");
  const hostPort = optionalNumber(payload.hostPort, "hostPort");
  const error = optionalString(payload.error, "error");
  const resolvedCompose = optionalString(
    payload.resolvedCompose,
    "resolvedCompose",
  );

  if (commitSha !== undefined) {
    patch.commitSha = commitSha;
  }

  if (imageTag !== undefined) {
    patch.imageTag = imageTag;
  }

  if (containerName !== undefined) {
    patch.containerName = containerName;
  }

  if (hostPort !== undefined) {
    patch.hostPort = hostPort;
  }

  if (resolvedCompose !== undefined) {
    patch.resolvedCompose = resolvedCompose;
  }

  if (payload.hostPorts !== undefined) {
    if (
      !Array.isArray(payload.hostPorts) ||
      !payload.hostPorts.every(
        (entry) => typeof entry === "number" && Number.isInteger(entry),
      )
    ) {
      throw new Error("hostPorts must be an array of integers");
    }

    patch.hostPorts = payload.hostPorts as number[];
  }

  if (error !== undefined) {
    patch.error = error;
  }

  if (payload.finished === true) {
    patch.finishedAt = new Date();
  }

  return patch;
}

export const workerController: WorkerController = {
  getJobManifest: async (request, response, next) => {
    try {
      const { jobId } = request.params;

      if (!jobId) {
        response.status(400).json({ error: "jobId is required" });
        return;
      }

      const manifest = await workerService.getJobManifest(jobId);

      if (!manifest) {
        response.status(404).json({ error: "Job not found" });
        return;
      }

      sendSuccess(response, manifest);
    } catch (error) {
      const status = errorStatus(error);

      if (status !== 500) {
        response.status(status).json({
          error: error instanceof Error ? error.message : "Worker API error",
        });
        return;
      }

      next(error);
    }
  },

  updateJobStatus: async (request, response, next) => {
    try {
      const { jobId } = request.params;

      if (!jobId) {
        response.status(400).json({ error: "jobId is required" });
        return;
      }

      let patch: WorkerJobStatusPatch;

      try {
        patch = parseStatusPatch(request.body);
      } catch (error) {
        response.status(400).json({
          error: error instanceof Error ? error.message : "Invalid status body",
        });
        return;
      }

      const updated = await workerService.updateJobStatus(jobId, patch);

      if (!updated) {
        response.status(404).json({ error: "Job not found" });
        return;
      }

      sendSuccess(response, { accepted: true });
    } catch (error) {
      const status = errorStatus(error);

      if (status !== 500) {
        response.status(status).json({
          error: error instanceof Error ? error.message : "Worker API error",
        });
        return;
      }

      next(error);
    }
  },

  appendJobLogs: async (request, response, next) => {
    try {
      const { jobId } = request.params;
      const { chunk } = request.body as { chunk?: unknown };

      if (!jobId) {
        response.status(400).json({ error: "jobId is required" });
        return;
      }

      if (typeof chunk !== "string" || !chunk) {
        response.status(400).json({ error: "chunk is required" });
        return;
      }

      const updated = await workerService.appendJobLogs(jobId, chunk);

      if (!updated) {
        response.status(404).json({ error: "Job not found" });
        return;
      }

      sendSuccess(response, { accepted: true });
    } catch (error) {
      next(error);
    }
  },

  getCancellation: async (request, response, next) => {
    try {
      const { jobId } = request.params;

      if (!jobId) {
        response.status(400).json({ error: "jobId is required" });
        return;
      }

      const cancelled = await workerService.isJobCancelled(jobId);

      if (cancelled === null) {
        response.status(404).json({ error: "Job not found" });
        return;
      }

      sendSuccess(response, { cancelled });
    } catch (error) {
      next(error);
    }
  },
};
