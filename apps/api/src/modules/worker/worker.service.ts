import { DEPLOYMENT_STATUSES, type DeploymentStatus } from "@glide/shared";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { caddyService } from "../domain/caddy.service.js";
import { emailDispatcher } from "../email/email.dispatcher.js";
import { githubService } from "../github/github.service.js";
import { marketplaceCatalog } from "../marketplace/marketplace.catalog.js";
import { projectRepository } from "../project/project.repository.js";
import type { DeploymentPatch } from "../project/project.types.js";

export type WorkerComposePort = {
  name: string;
  container: number;
};

export type WorkerJobManifest =
  | {
      id: string;
      projectId: string;
      kind: "git";
      repositoryUrl: string;
      gitRef: string | null;
      rootDirectory: string;
      buildCommand: string;
      startCommand: string;
      environmentVariables: string;
      port: number;
      cloneToken?: string;
      cloneTokenExpiresAt?: string;
    }
  | {
      id: string;
      projectId: string;
      kind: "compose";
      composeFile: string;
      environmentVariables: string;
      ports: WorkerComposePort[];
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

function composePortsForProject(templateSlug: string | null): WorkerComposePort[] {
  if (!templateSlug) {
    return [{ name: "GLIDE_PORT", container: 0 }];
  }

  const template = marketplaceCatalog.get(templateSlug);

  if (!template) {
    return [{ name: "GLIDE_PORT", container: 0 }];
  }

  return template.ports.map((spec) => ({
    name: spec.name,
    container: spec.container,
  }));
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

    if (project.kind === "compose") {
      return {
        id: deployment.id,
        projectId: project.id,
        kind: "compose",
        composeFile: project.composeFile,
        environmentVariables: project.environmentVariables,
        ports: composePortsForProject(project.templateSlug),
      };
    }

    const credential = await githubService.getCloneCredentialForRepository(
      project.repositoryUrl,
    );

    return {
      id: deployment.id,
      projectId: project.id,
      kind: "git",
      repositoryUrl: project.repositoryUrl,
      gitRef: (deployment.gitRef ?? project.branch) || null,
      rootDirectory: project.rootDirectory,
      buildCommand: project.buildCommand,
      startCommand: project.startCommand,
      environmentVariables: project.environmentVariables,
      port: project.port,
      ...(credential?.token ? { cloneToken: credential.token } : {}),
      ...(credential?.expiresAt
        ? { cloneTokenExpiresAt: credential.expiresAt }
        : {}),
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

    const updated = await projectRepository.updateDeployment(jobId, patch);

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

        void emailDispatcher.dispatch({
          type: "deployment.succeeded",
          deployment: updated,
          project,
        });
      }
    }

    if (patch.status === "failed") {
      const project = await projectRepository.findProjectById(
        deployment.projectId,
      );

      if (project) {
        void emailDispatcher.dispatch({
          type: "deployment.failed",
          deployment: updated,
          project,
          error: patch.error ?? updated.error ?? "Deployment failed",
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

  async isJobCancelled(jobId: string): Promise<boolean | null> {
    const deployment = await projectRepository.findDeploymentById(jobId);

    if (!deployment) {
      return null;
    }

    return Boolean(
      deployment.cancellationRequestedAt || deployment.status === "stopped",
    );
  },
};
