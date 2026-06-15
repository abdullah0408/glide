import type { RequestHandler } from "express";
import type { ServerNodeCapability } from "@glide/shared";
import { sendSuccess } from "../../utils/api-response.js";
import {
  isDeploymentStatus,
  isServiceReleaseStatus,
  workerService,
  type WorkerJobStatusPatch,
  type WorkerServiceReleaseStatusPatch,
} from "./worker.service.js";

type WorkerController = {
  heartbeat: RequestHandler;
  getJobManifest: RequestHandler;
  updateJobStatus: RequestHandler;
  appendJobLogs: RequestHandler;
  getCancellation: RequestHandler;
  getServiceReleaseManifest: RequestHandler;
  getServiceReleaseCancellation: RequestHandler;
  updateServiceReleaseStatus: RequestHandler;
  appendServiceReleaseLogs: RequestHandler;
  updateServiceReleaseHealth: RequestHandler;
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
  const runtimeHost = optionalString(payload.runtimeHost, "runtimeHost");
  const runtimePort = optionalNumber(payload.runtimePort, "runtimePort");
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

  if (runtimeHost !== undefined) {
    patch.runtimeHost = runtimeHost;
  }

  if (runtimePort !== undefined) {
    patch.runtimePort = runtimePort;
  }

  if (error !== undefined) {
    patch.error = error;
  }

  if (payload.finished === true) {
    patch.finishedAt = new Date();
  }

  return patch;
}

function parseServiceReleaseStatusPatch(
  body: unknown,
): WorkerServiceReleaseStatusPatch {
  if (!body || typeof body !== "object") {
    throw new Error("Request body must be an object");
  }

  const payload = body as Record<string, unknown>;
  const { status } = payload;

  if (!isServiceReleaseStatus(status)) {
    throw new Error("status is required");
  }

  const patch: WorkerServiceReleaseStatusPatch = { status };
  const commitSha = optionalString(payload.commitSha, "commitSha");
  const imageTag = optionalString(payload.imageTag, "imageTag");
  const swarmServiceName = optionalString(
    payload.swarmServiceName,
    "swarmServiceName",
  );
  const runtimeHost = optionalString(payload.runtimeHost, "runtimeHost");
  const runtimePort =
    optionalNumber(payload.runtimePort, "runtimePort") ??
    optionalNumber(payload.hostPort, "hostPort");
  const previewDomain = optionalString(payload.previewDomain, "previewDomain");
  const error = optionalString(payload.error, "error");

  if (commitSha !== undefined) patch.commitSha = commitSha;
  if (imageTag !== undefined) patch.imageTag = imageTag;
  if (swarmServiceName !== undefined) patch.swarmServiceName = swarmServiceName;
  if (runtimeHost !== undefined) patch.runtimeHost = runtimeHost;
  if (runtimePort !== undefined) patch.runtimePort = runtimePort;
  if (previewDomain !== undefined) patch.previewDomain = previewDomain;
  if (error !== undefined) patch.error = error;
  if (payload.finished === true) patch.finishedAt = new Date();

  return patch;
}

export const workerController: WorkerController = {
  heartbeat: async (request, response, next) => {
    try {
      const workerId = request.workerId;

      if (!workerId) {
        response.status(401).json({ error: "Unknown worker" });
        return;
      }

      const body = request.body as {
        version?: unknown;
        capabilities?: unknown;
      };
      const capabilities = Array.isArray(body.capabilities)
        ? body.capabilities.filter(
            (entry): entry is ServerNodeCapability =>
              [
                "build",
                "deploy",
                "swarm",
                "caddy",
                "registry",
                "backup",
              ].includes(String(entry)),
          )
        : undefined;
      const heartbeatInput: {
        workerId: string;
        version: string | null;
        capabilities?: ServerNodeCapability[];
      } = {
        workerId,
        version:
          typeof body.version === "string" && body.version.trim()
            ? body.version.trim()
            : null,
      };

      if (capabilities) {
        heartbeatInput.capabilities = capabilities;
      }

      const updated = await workerService.heartbeat(heartbeatInput);

      if (!updated) {
        response.status(404).json({ error: "Worker not found" });
        return;
      }

      sendSuccess(response, updated);
    } catch (error) {
      next(error);
    }
  },

  getJobManifest: async (request, response, next) => {
    try {
      const { jobId } = request.params;

      if (!jobId) {
        response.status(400).json({ error: "jobId is required" });
        return;
      }

      if (!request.workerId) {
        response.status(401).json({ error: "Unknown worker" });
        return;
      }

      const manifest = await workerService.getJobManifest(
        jobId,
        request.workerId,
      );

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

      if (!request.workerId) {
        response.status(401).json({ error: "Unknown worker" });
        return;
      }

      const updated = await workerService.updateJobStatus(
        jobId,
        request.workerId,
        patch,
      );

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

      if (!request.workerId) {
        response.status(401).json({ error: "Unknown worker" });
        return;
      }

      const updated = await workerService.appendJobLogs(
        jobId,
        request.workerId,
        chunk,
      );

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

      if (!request.workerId) {
        response.status(401).json({ error: "Unknown worker" });
        return;
      }

      const cancelled = await workerService.isJobCancelled(
        jobId,
        request.workerId,
      );

      if (cancelled === null) {
        response.status(404).json({ error: "Job not found" });
        return;
      }

      sendSuccess(response, { cancelled });
    } catch (error) {
      next(error);
    }
  },

  getServiceReleaseManifest: async (request, response, next) => {
    try {
      const { serviceReleaseId } = request.params;

      if (!serviceReleaseId) {
        response.status(400).json({ error: "serviceReleaseId is required" });
        return;
      }

      if (!request.workerId) {
        response.status(401).json({ error: "Unknown worker" });
        return;
      }

      const manifest = await workerService.getServiceReleaseManifest(
        serviceReleaseId,
        request.workerId,
      );

      if (!manifest) {
        response.status(404).json({ error: "Service release not found" });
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

  getServiceReleaseCancellation: async (request, response, next) => {
    try {
      const { serviceReleaseId } = request.params;

      if (!serviceReleaseId) {
        response.status(400).json({ error: "serviceReleaseId is required" });
        return;
      }

      if (!request.workerId) {
        response.status(401).json({ error: "Unknown worker" });
        return;
      }

      const cancelled = await workerService.isServiceReleaseCancelled(
        serviceReleaseId,
        request.workerId,
      );

      if (cancelled === null) {
        response.status(404).json({ error: "Service release not found" });
        return;
      }

      sendSuccess(response, { cancelled });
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

  updateServiceReleaseStatus: async (request, response, next) => {
    try {
      const { serviceReleaseId } = request.params;

      if (!serviceReleaseId) {
        response.status(400).json({ error: "serviceReleaseId is required" });
        return;
      }

      let patch: WorkerServiceReleaseStatusPatch;

      try {
        patch = parseServiceReleaseStatusPatch(request.body);
      } catch (error) {
        response.status(400).json({
          error: error instanceof Error ? error.message : "Invalid status body",
        });
        return;
      }

      if (!request.workerId) {
        response.status(401).json({ error: "Unknown worker" });
        return;
      }

      const updated = await workerService.updateServiceReleaseStatus(
        serviceReleaseId,
        request.workerId,
        patch,
      );

      if (!updated) {
        response.status(404).json({ error: "Service release not found" });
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

  appendServiceReleaseLogs: async (request, response, next) => {
    try {
      const { serviceReleaseId } = request.params;
      const { chunk } = request.body as { chunk?: unknown };

      if (!serviceReleaseId) {
        response.status(400).json({ error: "serviceReleaseId is required" });
        return;
      }

      if (typeof chunk !== "string" || !chunk) {
        response.status(400).json({ error: "chunk is required" });
        return;
      }

      if (!request.workerId) {
        response.status(401).json({ error: "Unknown worker" });
        return;
      }

      const updated = await workerService.appendServiceReleaseLogs(
        serviceReleaseId,
        request.workerId,
        chunk,
      );

      if (!updated) {
        response.status(404).json({ error: "Service release not found" });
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

  updateServiceReleaseHealth: async (request, response, next) => {
    try {
      const { serviceReleaseId } = request.params;
      const body = request.body as { healthy?: unknown; error?: unknown };

      if (!serviceReleaseId) {
        response.status(400).json({ error: "serviceReleaseId is required" });
        return;
      }

      if (typeof body.healthy !== "boolean") {
        response.status(400).json({ error: "healthy is required" });
        return;
      }

      if (!request.workerId) {
        response.status(401).json({ error: "Unknown worker" });
        return;
      }

      const updated = await workerService.updateServiceReleaseStatus(
        serviceReleaseId,
        request.workerId,
        {
          status: body.healthy ? "healthy" : "failed",
          ...(typeof body.error === "string" ? { error: body.error } : {}),
          finishedAt: new Date(),
        },
      );

      if (!updated) {
        response.status(404).json({ error: "Service release not found" });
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
};
