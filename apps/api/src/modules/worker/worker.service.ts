import {
  DEPLOYMENT_STATUSES,
  type DeploymentStatus,
  type ServerNode,
  type ServerNodeCapability,
} from "@glide/shared";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { caddyService } from "../domain/caddy.service.js";
import { emailDispatcher } from "../email/email.dispatcher.js";
import { githubService } from "../github/github.service.js";
import { marketplaceCatalog } from "../marketplace/marketplace.catalog.js";
import { projectRepository } from "../project/project.repository.js";
import type { DeploymentPatch } from "../project/project.types.js";
import { serverNodeService } from "../server-node/server-node.service.js";
import { settingsService } from "../settings/settings.service.js";
import { logBus } from "../websocket/log-bus.js";
import { workerClient } from "./worker-client.js";

export type WorkerComposePort = {
  name: string;
  container: number;
};

export type WorkerJobManifest =
  | {
      id: string;
      projectId: string;
      kind: "git";
      phase: "build" | "deploy" | "full";
      repositoryUrl: string;
      gitRef: string | null;
      rootDirectory: string;
      buildCommand: string;
      startCommand: string;
      environmentVariables: string;
      port: number;
      imageTag: string | null;
      registry: WorkerRegistryConfig | null;
      cloneToken?: string;
      cloneTokenExpiresAt?: string;
    }
  | {
      id: string;
      projectId: string;
      kind: "compose";
      phase: "deploy";
      composeFile: string;
      environmentVariables: string;
      ports: WorkerComposePort[];
    };

export type WorkerRegistryConfig = {
  host: string;
  username: string;
  password: string;
};

export type WorkerJobStatusPatch = DeploymentPatch & {
  status: DeploymentStatus;
};

function safeImageName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_.-]+/g, "-");
}

function imageTagForDeployment(input: {
  registryHost: string;
  registryNamespace: string;
  projectId: string;
  deploymentId: string;
}): string | null {
  if (!input.registryHost) {
    return null;
  }

  const namespace = input.registryNamespace
    ? `${input.registryNamespace.replace(/^\/+|\/+$/g, "")}/`
    : "";

  return `${input.registryHost.replace(/\/+$/g, "")}/${namespace}glide-${safeImageName(
    input.projectId,
  )}:${safeImageName(input.deploymentId)}`;
}

function registryConfigForSettings(input: {
  registryHost: string;
  registryUsername: string;
  registryPassword: string;
}): WorkerRegistryConfig | null {
  if (!input.registryHost) {
    return null;
  }

  return {
    host: input.registryHost,
    username: input.registryUsername,
    password: input.registryPassword,
  };
}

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
  heartbeat(input: {
    workerId: string;
    version?: string | null;
    capabilities?: ServerNodeCapability[];
  }): Promise<ServerNode | null> {
    return serverNodeService.heartbeat(input);
  },

  async getJobManifest(
    jobId: string,
    workerId: string,
  ): Promise<WorkerJobManifest | null> {
    const deployment = await projectRepository.findDeploymentById(jobId);

    if (!deployment) {
      return null;
    }

    const project = await projectRepository.findProjectById(
      deployment.projectId,
    );

    if (!project) {
      return null;
    }

    if (project.kind === "compose") {
      if (deployment.status !== "queued") {
        throw Object.assign(new Error("Job is not runnable"), {
          statusCode: 409,
        });
      }

      if (workerId !== deployment.deployServerId) {
        throw Object.assign(new Error("Job is not assigned to this worker"), {
          statusCode: 403,
        });
      }

      return {
        id: deployment.id,
        projectId: project.id,
        kind: "compose",
        phase: "deploy",
        composeFile: project.composeFile,
        environmentVariables: project.environmentVariables,
        ports: composePortsForProject(project.templateSlug),
      };
    }

    const settings = await settingsService.getDeploymentSettingsRecord();
    const imageTag =
      deployment.imageTag ??
      imageTagForDeployment({
        registryHost: settings.registryHost,
        registryNamespace: settings.registryNamespace,
        projectId: project.id,
        deploymentId: deployment.id,
      });
    const registry = registryConfigForSettings(settings);
    const phase =
      deployment.deployServerId &&
      deployment.buildServerId &&
      deployment.deployServerId !== deployment.buildServerId
        ? workerId === deployment.buildServerId
          ? "build"
          : "deploy"
        : "full";

    if (
      (phase === "build" && workerId !== deployment.buildServerId) ||
      (phase === "deploy" && workerId !== deployment.deployServerId) ||
      (phase === "full" &&
        workerId !== deployment.buildServerId &&
        workerId !== deployment.deployServerId)
    ) {
      throw Object.assign(new Error("Job is not assigned to this worker"), {
        statusCode: 403,
      });
    }

    if (
      (phase === "build" || phase === "full") &&
      deployment.status !== "queued"
    ) {
      throw Object.assign(new Error("Job is not runnable"), {
        statusCode: 409,
      });
    }

    if (
      phase === "deploy" &&
      (deployment.status !== "deploying" || !deployment.imageTag)
    ) {
      throw Object.assign(new Error("Deploy phase is not ready"), {
        statusCode: 409,
      });
    }

    if (phase !== "full" && !imageTag) {
      throw Object.assign(
        new Error("Registry settings are required for cross-server deploys"),
        { statusCode: 409 },
      );
    }

    const credential =
      phase === "deploy"
        ? null
        : await githubService.getCloneCredentialForRepository(
            project.repositoryUrl,
          );

    return {
      id: deployment.id,
      projectId: project.id,
      kind: "git",
      phase,
      repositoryUrl: project.repositoryUrl,
      gitRef: (deployment.gitRef ?? project.branch) || null,
      rootDirectory: project.rootDirectory,
      buildCommand: project.buildCommand,
      startCommand: project.startCommand,
      environmentVariables: project.environmentVariables,
      port: project.port,
      imageTag,
      registry,
      ...(credential?.token ? { cloneToken: credential.token } : {}),
      ...(credential?.expiresAt
        ? { cloneTokenExpiresAt: credential.expiresAt }
        : {}),
    };
  },

  async updateJobStatus(
    jobId: string,
    workerId: string,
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

    if (
      workerId !== deployment.buildServerId &&
      workerId !== deployment.deployServerId
    ) {
      throw Object.assign(new Error("Job is not assigned to this worker"), {
        statusCode: 403,
      });
    }

    const deployNode = deployment.deployServerId
      ? await serverNodeService.getRecord(deployment.deployServerId)
      : null;
    const normalizedPatch: WorkerJobStatusPatch = {
      ...patch,
      ...(patch.status === "running" && patch.hostPort
        ? {
            runtimeHost: deployNode?.routingHost ?? env.caddyUpstreamHost,
            runtimePort: patch.hostPort,
          }
        : {}),
    };

    const updated = await projectRepository.updateDeployment(jobId, normalizedPatch);

    if (
      patch.status === "deploying" &&
      patch.imageTag &&
      deployment.buildServerId &&
      deployment.deployServerId &&
      deployment.buildServerId !== deployment.deployServerId &&
      workerId === deployment.buildServerId
    ) {
      const node = await serverNodeService.getRecord(deployment.deployServerId);

      if (node) {
        await projectRepository.appendDeploymentLogs(
          jobId,
          `\nDispatching runtime deployment to ${node.name}\n`,
        );
        void workerClient.sendRunJobRequest(jobId, node).catch((error) => {
          logger.error("failed to dispatch deploy worker", {
            jobId,
            deployServerId: node.id,
            error,
          });
        });
      }
    }

    if (patch.status === "running" && normalizedPatch.runtimeHost && patch.hostPort) {
      const project = await projectRepository.findProjectById(
        deployment.projectId,
      );

      if (project?.domain) {
        const upstream = `${normalizedPatch.runtimeHost}:${patch.hostPort}`;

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
          error: normalizedPatch.error ?? updated.error ?? "Deployment failed",
        });
      }
    }

    return true;
  },

  async appendJobLogs(
    jobId: string,
    workerId: string,
    chunk: string,
  ): Promise<boolean> {
    const deployment = await projectRepository.findDeploymentById(jobId);

    if (!deployment) {
      return false;
    }

    if (
      workerId !== deployment.buildServerId &&
      workerId !== deployment.deployServerId
    ) {
      throw Object.assign(new Error("Job is not assigned to this worker"), {
        statusCode: 403,
      });
    }

    await projectRepository.appendDeploymentLogs(jobId, chunk);
    logBus.publish(jobId, chunk);
    return true;
  },

  async isJobCancelled(
    jobId: string,
    workerId: string,
  ): Promise<boolean | null> {
    const deployment = await projectRepository.findDeploymentById(jobId);

    if (!deployment) {
      return null;
    }

    if (
      workerId !== deployment.buildServerId &&
      workerId !== deployment.deployServerId
    ) {
      throw Object.assign(new Error("Job is not assigned to this worker"), {
        statusCode: 403,
      });
    }

    return Boolean(
      deployment.cancellationRequestedAt || deployment.status === "stopped",
    );
  },
};
