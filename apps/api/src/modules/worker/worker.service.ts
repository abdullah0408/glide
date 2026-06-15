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
import { projectReleaseRepository } from "../project/project-release.repository.js";
import { projectReleaseService } from "../project/project-release.service.js";
import type {
  BuildStrategy,
  DeploymentPatch,
  ProjectEnvironmentRecord,
  ProjectServiceRecord,
  ReleaseGroupWithServiceReleasesRecord,
  ServiceReleaseStatus,
  ServiceReleaseWithServiceRecord,
} from "../project/project.types.js";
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

export type WorkerServiceReleaseManifest = {
  id: string;
  releaseGroupId: string;
  projectId: string;
  environmentId: string;
  projectServiceId: string;
  kind: "service_release";
  phase: "build" | "deploy" | "full";
  buildStrategy: BuildStrategy;
  repositoryUrl: string;
  gitRef: string | null;
  rootDirectory: string;
  dockerfilePath: string | null;
  composeServiceName: string | null;
  buildCommand: string;
  startCommand: string;
  environmentVariables: string;
  port: number;
  healthCheckPath: string | null;
  imageTag: string | null;
  registry: WorkerRegistryConfig | null;
  cloneToken?: string;
  cloneTokenExpiresAt?: string;
};

export type WorkerRegistryConfig = {
  host: string;
  username: string;
  password: string;
};

export type WorkerJobStatusPatch = DeploymentPatch & {
  status: DeploymentStatus;
};

export type WorkerServiceReleaseStatusPatch = Partial<{
  commitSha: string;
  imageTag: string;
  swarmServiceName: string;
  runtimeHost: string;
  runtimePort: number;
  previewDomain: string;
  error: string;
  finishedAt: Date;
}> & {
  status: ServiceReleaseStatus;
};

const SERVICE_RELEASE_STATUSES = [
  "queued",
  "building",
  "build_failed",
  "deploying",
  "health_checking",
  "healthy",
  "failed",
  "running",
  "stopped",
] as const satisfies readonly ServiceReleaseStatus[];

type ReleaseSnapshot = {
  placement?: {
    buildServerId?: string;
    deployServerId?: string;
  };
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

export function isServiceReleaseStatus(
  value: unknown,
): value is ServiceReleaseStatus {
  return (
    typeof value === "string" &&
    (SERVICE_RELEASE_STATUSES as readonly string[]).includes(value)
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

function parseReleaseSnapshot(value: string): ReleaseSnapshot {
  try {
    const parsed = JSON.parse(value) as ReleaseSnapshot;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function releasePlacement(
  releaseGroup: ReleaseGroupWithServiceReleasesRecord,
): { buildServerId: string | null; deployServerId: string | null } {
  const snapshot = parseReleaseSnapshot(releaseGroup.environmentSnapshot);

  return {
    buildServerId: snapshot.placement?.buildServerId ?? null,
    deployServerId: snapshot.placement?.deployServerId ?? null,
  };
}

function serviceReleasePhase(input: {
  releaseGroup: ReleaseGroupWithServiceReleasesRecord;
  serviceRelease: ServiceReleaseWithServiceRecord;
  workerId: string;
}): "build" | "deploy" | "full" {
  const placement = releasePlacement(input.releaseGroup);

  if (
    placement.buildServerId &&
    placement.deployServerId &&
    placement.buildServerId !== placement.deployServerId
  ) {
    return input.workerId === placement.buildServerId ? "build" : "deploy";
  }

  return "full";
}

function workerIsAssignedToServiceRelease(
  releaseGroup: ReleaseGroupWithServiceReleasesRecord,
  workerId: string,
): boolean {
  const placement = releasePlacement(releaseGroup);
  return (
    workerId === placement.buildServerId || workerId === placement.deployServerId
  );
}

function imageTagForServiceRelease(input: {
  registryHost: string;
  registryNamespace: string;
  projectId: string;
  serviceSlug: string;
  serviceReleaseId: string;
}): string | null {
  if (!input.registryHost) {
    return null;
  }

  const namespace = input.registryNamespace
    ? `${input.registryNamespace.replace(/^\/+|\/+$/g, "")}/`
    : "";

  return `${input.registryHost.replace(/\/+$/g, "")}/${namespace}glide-${safeImageName(
    `${input.projectId}-${input.serviceSlug}`,
  )}:${safeImageName(input.serviceReleaseId)}`;
}

function commitSelectionForService(
  releaseGroup: ReleaseGroupWithServiceReleasesRecord,
  service: ProjectServiceRecord,
): string | null {
  try {
    const selection = JSON.parse(releaseGroup.commitSelection) as Record<
      string,
      string
    >;
    return selection[service.id] ?? selection[service.slug] ?? null;
  } catch {
    return null;
  }
}

async function serviceReleaseContext(serviceReleaseId: string): Promise<{
  releaseGroup: ReleaseGroupWithServiceReleasesRecord;
  serviceRelease: ServiceReleaseWithServiceRecord;
  project: Awaited<ReturnType<typeof projectRepository.findProjectById>>;
  environment: ProjectEnvironmentRecord | null;
  service: ProjectServiceRecord | null;
} | null> {
  const releaseGroup =
    await projectReleaseRepository.findReleaseGroupByServiceReleaseId(
      serviceReleaseId,
    );

  if (!releaseGroup) {
    return null;
  }

  const serviceRelease = releaseGroup.serviceReleases.find(
    (entry) => entry.id === serviceReleaseId,
  );

  if (!serviceRelease) {
    return null;
  }

  const [project, environment, service] = await Promise.all([
    projectRepository.findProjectById(releaseGroup.projectId),
    projectRepository.findProjectEnvironmentById(
      releaseGroup.projectId,
      releaseGroup.environmentId,
    ),
    projectRepository.findProjectServiceById(
      releaseGroup.projectId,
      serviceRelease.projectServiceId,
    ),
  ]);

  return { releaseGroup, serviceRelease, project, environment, service };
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

  async getServiceReleaseManifest(
    serviceReleaseId: string,
    workerId: string,
  ): Promise<WorkerServiceReleaseManifest | null> {
    const context = await serviceReleaseContext(serviceReleaseId);

    if (!context) {
      return null;
    }

    const { releaseGroup, serviceRelease, project, environment, service } =
      context;

    if (!project || !environment || !service) {
      return null;
    }

    if (!workerIsAssignedToServiceRelease(releaseGroup, workerId)) {
      throw Object.assign(
        new Error("Service release is not assigned to this worker"),
        { statusCode: 403 },
      );
    }

    const phase = serviceReleasePhase({
      releaseGroup,
      serviceRelease,
      workerId,
    });

    if (
      (phase === "build" || phase === "full") &&
      serviceRelease.status !== "queued"
    ) {
      throw Object.assign(new Error("Service release is not runnable"), {
        statusCode: 409,
      });
    }

    if (
      phase === "deploy" &&
      (serviceRelease.status !== "deploying" || !serviceRelease.imageTag)
    ) {
      throw Object.assign(new Error("Service release deploy phase is not ready"), {
        statusCode: 409,
      });
    }

    const settings = await settingsService.getDeploymentSettingsRecord();
    const imageTag =
      serviceRelease.imageTag ??
      imageTagForServiceRelease({
        registryHost: settings.registryHost,
        registryNamespace: settings.registryNamespace,
        projectId: project.id,
        serviceSlug: service.slug,
        serviceReleaseId: serviceRelease.id,
      });
    const registry = registryConfigForSettings(settings);

    if (phase !== "full" && !imageTag) {
      throw Object.assign(
        new Error("Registry settings are required for cross-server deploys"),
        { statusCode: 409 },
      );
    }

    const repositoryUrl = service.repositoryUrl || project.repositoryUrl;
    const credential =
      phase === "deploy" || !repositoryUrl
        ? null
        : await githubService.getCloneCredentialForRepository(repositoryUrl);

    return {
      id: serviceRelease.id,
      releaseGroupId: releaseGroup.id,
      projectId: project.id,
      environmentId: environment.id,
      projectServiceId: service.id,
      kind: "service_release",
      phase,
      buildStrategy: service.buildStrategy,
      repositoryUrl,
      gitRef:
        commitSelectionForService(releaseGroup, service) ??
        (service.gitRef || project.branch || null),
      rootDirectory: service.rootDirectory || project.rootDirectory,
      dockerfilePath: service.dockerfilePath,
      composeServiceName: service.composeServiceName,
      buildCommand: project.buildCommand,
      startCommand: project.startCommand,
      environmentVariables: [
        project.environmentVariables,
        environment.environmentVariables,
      ]
        .filter(Boolean)
        .join("\n"),
      port: service.port ?? project.port,
      healthCheckPath: service.healthCheckPath,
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

  async updateServiceReleaseStatus(
    serviceReleaseId: string,
    workerId: string,
    patch: WorkerServiceReleaseStatusPatch,
  ): Promise<boolean> {
    const context = await serviceReleaseContext(serviceReleaseId);

    if (!context) {
      return false;
    }

    const { releaseGroup, serviceRelease } = context;

    if (!workerIsAssignedToServiceRelease(releaseGroup, workerId)) {
      throw Object.assign(
        new Error("Service release is not assigned to this worker"),
        { statusCode: 403 },
      );
    }

    if (["build_failed", "failed", "stopped"].includes(serviceRelease.status)) {
      throw Object.assign(new Error("Service release is already closed"), {
        statusCode: 409,
      });
    }

    const placement = releasePlacement(releaseGroup);
    const deployNode = placement.deployServerId
      ? await serverNodeService.getRecord(placement.deployServerId)
      : null;
    const normalizedPatch: WorkerServiceReleaseStatusPatch = {
      ...patch,
      ...(patch.status === "running" || patch.status === "healthy"
        ? {
            runtimeHost:
              patch.runtimeHost ??
              deployNode?.routingHost ??
              env.caddyUpstreamHost,
          }
        : {}),
    };

    await projectReleaseRepository.updateServiceRelease(
      serviceReleaseId,
      normalizedPatch,
    );

    if (
      patch.status === "deploying" &&
      patch.imageTag &&
      placement.buildServerId &&
      placement.deployServerId &&
      placement.buildServerId !== placement.deployServerId &&
      workerId === placement.buildServerId
    ) {
      const node = await serverNodeService.getRecord(placement.deployServerId);

      if (node) {
        await projectReleaseRepository.appendServiceReleaseLogs(
          serviceReleaseId,
          `\nDispatching service runtime deployment to ${node.name}\n`,
        );
        void workerClient
          .sendRunJobRequest(serviceReleaseId, node)
          .catch((error) => {
            logger.error("failed to dispatch service deploy worker", {
              serviceReleaseId,
              deployServerId: node.id,
              error,
            });
          });
      }
    }

    const recomputed = await projectReleaseService.recomputeReleaseGroupStatus(
      releaseGroup.id,
    );

    if (recomputed?.status === "healthy") {
      await projectReleaseService.promoteReleaseGroup(
        recomputed.projectId,
        recomputed.environmentId,
        recomputed.id,
        false,
      );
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

  async appendServiceReleaseLogs(
    serviceReleaseId: string,
    workerId: string,
    chunk: string,
  ): Promise<boolean> {
    const context = await serviceReleaseContext(serviceReleaseId);

    if (!context) {
      return false;
    }

    if (!workerIsAssignedToServiceRelease(context.releaseGroup, workerId)) {
      throw Object.assign(
        new Error("Service release is not assigned to this worker"),
        { statusCode: 403 },
      );
    }

    await projectReleaseRepository.appendServiceReleaseLogs(
      serviceReleaseId,
      chunk,
    );
    logBus.publish(serviceReleaseId, chunk);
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

  async isServiceReleaseCancelled(
    serviceReleaseId: string,
    workerId: string,
  ): Promise<boolean | null> {
    const context = await serviceReleaseContext(serviceReleaseId);

    if (!context) {
      return null;
    }

    if (!workerIsAssignedToServiceRelease(context.releaseGroup, workerId)) {
      throw Object.assign(
        new Error("Service release is not assigned to this worker"),
        { statusCode: 403 },
      );
    }

    return (
      context.releaseGroup.status === "discarded" ||
      context.serviceRelease.status === "stopped"
    );
  },
};
