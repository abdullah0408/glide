import { DEPLOYMENT_STATUSES, type DeploymentStatus } from "@glide/shared";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { caddyService } from "../domain/caddy.service.js";
import { projectRepository } from "../project/project.repository.js";
import type { DeploymentPatch } from "../project/project.types.js";

export type WorkerJobManifest = {
  id: string;
  projectId: string;
  repositoryUrl: string;
  rootDirectory: string;
  buildCommand: string;
  startCommand: string;
  environmentVariables: string;
  port: number;
};

export type WorkerJobStatusPatch = DeploymentPatch & {
  status: DeploymentStatus;
};

export function isDeploymentStatus(value: unknown): value is DeploymentStatus {
  return (
    typeof value === "string" &&
    (DEPLOYMENT_STATUSES as readonly string[]).includes(value)
  );
}

export const workerService = {
  async getJobManifest(jobId: string): Promise<WorkerJobManifest | null> {
    const deployment = await projectRepository.findDeploymentById(jobId);

    if (!deployment) {
      return null;
    }

    if (deployment.status !== "queued") {
      throw Object.assign(new Error("Job is not runnable"), {
        statusCode: 409,
      });
    }

    const project = await projectRepository.findProjectById(
      deployment.projectId,
    );

    if (!project) {
      return null;
    }

    return {
      id: deployment.id,
      projectId: project.id,
      repositoryUrl: project.repositoryUrl,
      rootDirectory: project.rootDirectory,
      buildCommand: project.buildCommand,
      startCommand: project.startCommand,
      environmentVariables: project.environmentVariables,
      port: project.port,
    };
  },

  async updateJobStatus(
    jobId: string,
    patch: WorkerJobStatusPatch,
  ): Promise<boolean> {
    const deployment = await projectRepository.findDeploymentById(jobId);

    if (!deployment) {
      return false;
    }

    if (["failed", "stopped"].includes(deployment.status)) {
      throw Object.assign(new Error("Job is already closed"), {
        statusCode: 409,
      });
    }

    await projectRepository.updateDeployment(jobId, patch);

    if (patch.status === "running" && patch.hostPort) {
      const project = await projectRepository.findProjectById(
        deployment.projectId,
      );

      if (project) {
        const upstream = `${env.caddyUpstreamHost}:${patch.hostPort}`;

        void caddyService
          .applyReverseProxy(project.domain, upstream, project.id)
          .catch((error) => {
            logger.warn("failed to wire caddy reverse proxy for deployment", {
              jobId,
              domain: project.domain,
              upstream,
              error,
            });
          });
      }
    }

    return true;
  },

  async appendJobLogs(jobId: string, chunk: string): Promise<boolean> {
    const deployment = await projectRepository.findDeploymentById(jobId);

    if (!deployment) {
      return false;
    }

    await projectRepository.appendDeploymentLogs(jobId, chunk);
    return true;
  },
};
