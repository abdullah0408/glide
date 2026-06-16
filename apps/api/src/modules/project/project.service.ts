import type {
  Deployment,
  Project,
  ProjectDeploymentSummary,
} from "@glide/shared";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { caddyService } from "../domain/caddy.service.js";
import { domainProvisioningWorker } from "../domain/domain-provisioning.worker.js";
import { domainRepository } from "../domain/domain.repository.js";
import type {
  CreateDomainInput,
  DomainRecord,
  DomainResponse,
} from "../domain/domain.types.js";
import { emailDispatcher } from "../email/email.dispatcher.js";
import { serverNodeService } from "../server-node/server-node.service.js";
import type { ServerNodeRecord } from "../server-node/server-node.types.js";
import { settingsService } from "../settings/settings.service.js";
import type { User } from "../user/user.types.js";
import { workerClient } from "../worker/worker-client.js";
import { projectRepository } from "./project.repository.js";
import type {
  CreateProjectEnvironmentInput,
  CreateServiceInput,
  CreateProjectInput,
  DeploymentRecord,
  ProjectEnvironmentRecord,
  ProjectServiceRecord,
  ProjectRecord,
  UpdateProjectEnvironmentInput,
  UpdateProjectInput,
  UpdateProjectServiceInput,
} from "./project.types.js";

const execFileAsync = promisify(execFile);

function caddyUrl(domain: string | null): string | null {
  if (!domain) {
    return null;
  }

  const port =
    env.deploymentPublicPort === 80 ? "" : `:${env.deploymentPublicPort}`;
  return `http://${domain}${port}`;
}

function runtimeUrl(deployment: DeploymentRecord): string | null {
  const host = deployment.runtimeHost ?? "localhost";
  const port = deployment.runtimePort ?? deployment.hostPort;
  return port ? `http://${host}:${port}` : null;
}

function safeDockerName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_.-]+/g, "-");
}

function projectContainerName(projectId: string): string {
  return `glide-app-${safeDockerName(projectId)}`;
}

async function cleanupProjectDockerResources(projectId: string): Promise<void> {
  const containerName = projectContainerName(projectId);

  const containerNames = new Set<string>();
  const containerLookups = await Promise.all([
    execFileAsync(
      "docker",
      ["ps", "-aq", "--filter", `name=^/${containerName}$`],
      {
        timeout: 30000,
      },
    ),
    execFileAsync(
      "docker",
      ["ps", "-aq", "--filter", `label=glide.project-id=${projectId}`],
      {
        timeout: 30000,
      },
    ),
  ]).catch((error) => {
    logger.warn("failed to list project containers", {
      projectId,
      error,
    });
    return [];
  });

  containerLookups
    .flatMap((result) => result.stdout.split("\n"))
    .map((name) => name.trim())
    .filter(Boolean)
    .forEach((name) => containerNames.add(name));

  if (containerNames.size > 0) {
    await execFileAsync("docker", ["rm", "-f", ...containerNames], {
      timeout: 30000,
    }).catch((error) => {
      logger.warn("failed to remove project containers", {
        projectId,
        containerNames: [...containerNames],
        error,
      });
    });
  }

  const volumeList = await execFileAsync(
    "docker",
    ["volume", "ls", "-q", "--filter", `label=glide.project-id=${projectId}`],
    {
      timeout: 30000,
    },
  ).catch((error) => {
    logger.warn("failed to list project volumes", {
      projectId,
      error,
    });
    return null;
  });

  const volumeNames =
    volumeList?.stdout
      .split("\n")
      .map((name) => name.trim())
      .filter(Boolean) ?? [];

  if (volumeNames.length === 0) {
    return;
  }

  await execFileAsync("docker", ["volume", "rm", "-f", ...volumeNames], {
    timeout: 30000,
  }).catch((error) => {
    logger.warn("failed to remove project volumes", {
      projectId,
      volumeNames,
      error,
    });
  });
}

async function cleanupProjectRuntimeResources(projectId: string): Promise<void> {
  const deployments = await projectRepository.findDeploymentsByProject(projectId);
  const deployServerIds = [
    ...new Set(deployments.map((deployment) => deployment.deployServerId)),
  ].filter((id): id is string => Boolean(id));

  await cleanupProjectDockerResources(projectId);

  for (const deployServerId of deployServerIds) {
    const node = await serverNodeService.getRecord(deployServerId);

    if (!node || node.id === env.workerId) {
      continue;
    }

    await workerClient.sendCleanupRequest(projectId, node).catch((error) => {
      logger.warn("failed to remove remote project containers", {
        projectId,
        deployServerId,
        error,
      });
    });
  }
}

async function requireServerNode(
  serverId: string | null,
  capability: "build" | "deploy",
): Promise<ServerNodeRecord> {
  if (!serverId) {
    throw Object.assign(new Error(`${capability} server is required`), {
      statusCode: 400,
    });
  }

  const node = await serverNodeService.getRecord(serverId);

  if (!node) {
    throw Object.assign(new Error(`${capability} server was not found`), {
      statusCode: 400,
    });
  }

  if (!node.capabilities.includes(capability)) {
    throw Object.assign(
      new Error(`${node.name} cannot be used as a ${capability} server`),
      { statusCode: 400 },
    );
  }

  return node;
}

async function resolveDeploymentPlacement(
  project: ProjectRecord,
  options: {
    buildServerId?: string | null;
    deployServerId?: string | null;
  } = {},
): Promise<{ buildServer: ServerNodeRecord; deployServer: ServerNodeRecord }> {
  const settings = await settingsService.getDeploymentSettingsRecord();
  let deployServerId =
    options.deployServerId ??
    project.defaultDeployServerId ??
    settings.defaultDeployServerId;
  let buildServerId =
    options.buildServerId ??
    project.defaultBuildServerId ??
    settings.defaultBuildServerId ??
    deployServerId;

  if (project.kind === "compose") {
    buildServerId = deployServerId;
  }

  const [buildServer, deployServer] = await Promise.all([
    requireServerNode(buildServerId, project.kind === "compose" ? "deploy" : "build"),
    requireServerNode(deployServerId, "deploy"),
  ]);

  if (
    project.kind === "git" &&
    buildServer.id !== deployServer.id &&
    !settings.registryHost
  ) {
    throw Object.assign(
      new Error("Docker registry settings are required for cross-server deploys"),
      { statusCode: 400 },
    );
  }

  return { buildServer, deployServer };
}

function toDeploymentSummary(
  deployment: DeploymentRecord | null,
): ProjectDeploymentSummary | null {
  if (!deployment) {
    return null;
  }

  return {
    id: deployment.id,
    buildServerId: deployment.buildServerId,
    buildServerName: deployment.buildServerName,
    deployServerId: deployment.deployServerId,
    deployServerName: deployment.deployServerName,
    status: deployment.status,
    gitRef: deployment.gitRef,
    rollbackFromDeploymentId: deployment.rollbackFromDeploymentId,
    commitSha: deployment.commitSha,
    imageTag: deployment.imageTag,
    containerName: deployment.containerName,
    hostPort: deployment.hostPort,
    hostPorts: deployment.hostPorts,
    runtimeHost: deployment.runtimeHost,
    runtimePort: deployment.runtimePort,
    url: runtimeUrl(deployment),
    error: deployment.error,
    cancellationRequestedAt:
      deployment.cancellationRequestedAt?.toISOString() ?? null,
    createdAt: deployment.createdAt.toISOString(),
    updatedAt: deployment.updatedAt.toISOString(),
    finishedAt: deployment.finishedAt?.toISOString() ?? null,
  };
}

function toDeploymentResponse(deployment: DeploymentRecord): Deployment {
  return {
    id: deployment.id,
    projectId: deployment.projectId,
    buildServerId: deployment.buildServerId,
    buildServerName: deployment.buildServerName,
    deployServerId: deployment.deployServerId,
    deployServerName: deployment.deployServerName,
    status: deployment.status,
    gitRef: deployment.gitRef,
    rollbackFromDeploymentId: deployment.rollbackFromDeploymentId,
    commitSha: deployment.commitSha,
    imageTag: deployment.imageTag,
    containerName: deployment.containerName,
    hostPort: deployment.hostPort,
    hostPorts: deployment.hostPorts,
    runtimeHost: deployment.runtimeHost,
    runtimePort: deployment.runtimePort,
    resolvedCompose: deployment.resolvedCompose,
    url: runtimeUrl(deployment),
    logs: deployment.logs,
    logsPrunedAt: deployment.logsPrunedAt?.toISOString() ?? null,
    error: deployment.error,
    cancellationRequestedAt:
      deployment.cancellationRequestedAt?.toISOString() ?? null,
    createdAt: deployment.createdAt.toISOString(),
    updatedAt: deployment.updatedAt.toISOString(),
    finishedAt: deployment.finishedAt?.toISOString() ?? null,
  };
}

function toProjectResponse(
  project: ProjectRecord,
  latestDeployment: DeploymentRecord | null,
): Project {
  return {
    id: project.id,
    name: project.name,
    kind: project.kind,
    repositoryUrl: project.repositoryUrl,
    branch: project.branch,
    rootDirectory: project.rootDirectory,
    buildCommand: project.buildCommand,
    startCommand: project.startCommand,
    environmentVariables: project.environmentVariables,
    port: project.port,
    domain: project.domain,
    webhookSecret: project.webhookSecret,
    composeFile: project.composeFile,
    templateSlug: project.templateSlug,
    defaultBuildServerId: project.defaultBuildServerId,
    defaultBuildServerName: project.defaultBuildServerName,
    defaultDeployServerId: project.defaultDeployServerId,
    defaultDeployServerName: project.defaultDeployServerName,
    url: caddyUrl(project.domain),
    latestDeployment: toDeploymentSummary(latestDeployment),
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };
}

function toDomainResponse(domain: DomainRecord): DomainResponse {
  return {
    id: domain.id,
    domain: domain.domain,
    projectId: domain.projectId,
    projectName: domain.projectName,
    status: domain.status,
    sslStatus: domain.sslStatus,
    dnsResolved: domain.dnsResolved,
    httpsReachable: domain.httpsReachable,
    lastError: domain.lastError,
    createdAt: domain.createdAt.toISOString(),
    updatedAt: domain.updatedAt.toISOString(),
  };
}

async function ensureProjectDomainRecord(
  project: ProjectRecord,
  domain: string,
  actor: User,
): Promise<DomainRecord | null> {
  const existingDomain = await domainRepository.findByDomain(domain);

  if (existingDomain) {
    if (existingDomain.projectId && existingDomain.projectId !== project.id) {
      return null;
    }

    if (existingDomain.projectId === project.id) {
      return existingDomain;
    }

    return domainRepository.assignProject(existingDomain.id, project.id);
  }

  const createdDomain = await domainRepository.create(domain, project.id);
  domainProvisioningWorker.start(createdDomain, actor);

  void emailDispatcher.dispatch({
    type: "domain.created",
    domain: createdDomain,
    actor,
  });

  return createdDomain;
}

type UpdateProjectResult =
  | {
      ok: true;
      project: Project;
    }
  | {
      ok: false;
      reason: "project_not_found" | "domain_exists";
    };

type AddProjectDomainResult =
  | {
      ok: true;
      domain: DomainResponse;
      created: boolean;
    }
  | {
      ok: false;
      reason: "project_not_found" | "domain_exists" | "domain_assigned";
    };

type CancelDeploymentResult =
  | { ok: true; deployment: Deployment }
  | { ok: false; reason: "deployment_not_found" | "not_cancelable" };

type RollbackDeploymentResult =
  | { ok: true; deployment: Deployment }
  | {
      ok: false;
      reason:
        | "project_not_found"
        | "source_not_found"
        | "source_not_running"
        | "unsupported_project_kind";
    };

type EnvironmentMutationResult =
  | { ok: true; environment: ProjectEnvironmentRecord }
  | {
      ok: false;
      reason:
        | "project_not_found"
        | "environment_not_found"
        | "environment_exists"
        | "production_environment"
        | "environment_in_use";
    };

type ServiceMutationResult =
  | { ok: true; service: ProjectServiceRecord }
  | {
      ok: false;
      reason:
        | "project_not_found"
        | "service_not_found"
        | "service_exists"
        | "service_in_use";
    };

function isUniqueViolation(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    (error as { code?: unknown }).code === "23505"
  );
}

async function failDeployment(
  deploymentId: string,
  error: unknown,
): Promise<void> {
  const message =
    error instanceof Error ? error.message : "Unknown deployment failure";

  logger.error("deployment failed", {
    deploymentId,
    error,
  });

  await projectRepository.appendDeploymentLogs(
    deploymentId,
    `\nDeployment failed: ${message}\n`,
  );

  const updated = await projectRepository.updateDeployment(deploymentId, {
    status: "failed",
    error: message,
    finishedAt: new Date(),
  });

  const project = await projectRepository.findProjectById(updated.projectId);

  if (project) {
    void emailDispatcher.dispatch({
      type: "deployment.failed",
      deployment: updated,
      project,
      error: message,
    });
  }
}

export const projectService = {
  async createProject(
    input: CreateProjectInput,
    actor: User,
  ): Promise<Project | null> {
    const [existing, existingDomain] = input.domain
      ? await Promise.all([
          projectRepository.findProjectByDomain(input.domain),
          domainRepository.findByDomain(input.domain),
        ])
      : [null, null];

    if (existing || existingDomain?.projectId) {
      return null;
    }

    await Promise.all([
      input.defaultBuildServerId && input.kind !== "compose"
        ? requireServerNode(input.defaultBuildServerId, "build")
        : Promise.resolve(null),
      input.defaultDeployServerId
        ? requireServerNode(input.defaultDeployServerId, "deploy")
        : Promise.resolve(null),
    ]);

    const project = await projectRepository.createProject(input);
    if (project.domain) {
      const projectDomain = await ensureProjectDomainRecord(
        project,
        project.domain,
        actor,
      );

      if (!projectDomain) {
        return null;
      }
    }

    const placement = await resolveDeploymentPlacement(project);
    const deployment = await projectRepository.createDeployment(
      project.id,
      actor.id,
      {
        buildServerId: placement.buildServer.id,
        deployServerId: placement.deployServer.id,
        gitRef: input.kind === "git" ? input.branch || null : null,
      },
    );
    this.startDeployment(deployment);

    void emailDispatcher.dispatch({
      type: "project.created",
      project,
      actor,
    });

    return toProjectResponse(project, deployment);
  },

  async addDomainToProject(
    projectId: string,
    input: CreateDomainInput,
    actor: User,
  ): Promise<AddProjectDomainResult> {
    const project = await projectRepository.findProjectById(projectId);

    if (!project) {
      return { ok: false, reason: "project_not_found" };
    }

    const existingDomain = await domainRepository.findByDomain(input.domain);
    const domain = await ensureProjectDomainRecord(project, input.domain, actor);

    if (!domain) {
      return { ok: false, reason: "domain_assigned" };
    }

    return {
      ok: true,
      domain: toDomainResponse(domain),
      created: !existingDomain,
    };
  },

  toProjectResponse,

  async getProjects(): Promise<Project[]> {
    const [projects, latestDeployments] = await Promise.all([
      projectRepository.findProjects(),
      projectRepository.findLatestDeployments(),
    ]);

    return projects.map((project) =>
      toProjectResponse(project, latestDeployments.get(project.id) ?? null),
    );
  },

  async getProjectById(projectId: string): Promise<Project | null> {
    const [project, latestDeployment] = await Promise.all([
      projectRepository.findProjectById(projectId),
      projectRepository.findLatestDeployment(projectId),
    ]);

    if (!project) {
      return null;
    }

    return toProjectResponse(project, latestDeployment);
  },

  async getProjectEnvironments(projectId: string) {
    const project = await projectRepository.findProjectById(projectId);

    if (!project) {
      return null;
    }

    return projectRepository.findProjectEnvironments(projectId);
  },

  async getProjectServices(projectId: string) {
    const project = await projectRepository.findProjectById(projectId);

    if (!project) {
      return null;
    }

    return projectRepository.findProjectServices(projectId);
  },

  async getProjectEnvironment(
    projectId: string,
    environmentId: string,
  ): Promise<ProjectEnvironmentRecord | null> {
    return projectRepository.findProjectEnvironmentById(
      projectId,
      environmentId,
    );
  },

  async createProjectEnvironment(
    input: CreateProjectEnvironmentInput,
  ): Promise<EnvironmentMutationResult> {
    const project = await projectRepository.findProjectById(input.projectId);

    if (!project) {
      return { ok: false, reason: "project_not_found" };
    }

    try {
      const environment =
        await projectRepository.createProjectEnvironment(input);
      return { ok: true, environment };
    } catch (error) {
      if (isUniqueViolation(error)) {
        return { ok: false, reason: "environment_exists" };
      }

      throw error;
    }
  },

  async updateProjectEnvironment(
    projectId: string,
    environmentId: string,
    input: UpdateProjectEnvironmentInput,
  ): Promise<EnvironmentMutationResult> {
    const project = await projectRepository.findProjectById(projectId);

    if (!project) {
      return { ok: false, reason: "project_not_found" };
    }

    const environment = await projectRepository.updateProjectEnvironment(
      projectId,
      environmentId,
      input,
    );

    if (!environment) {
      return { ok: false, reason: "environment_not_found" };
    }

    return { ok: true, environment };
  },

  async deleteProjectEnvironment(
    projectId: string,
    environmentId: string,
  ): Promise<EnvironmentMutationResult> {
    const environment = await projectRepository.findProjectEnvironmentById(
      projectId,
      environmentId,
    );

    if (!environment) {
      const project = await projectRepository.findProjectById(projectId);
      return {
        ok: false,
        reason: project ? "environment_not_found" : "project_not_found",
      };
    }

    if (environment.slug === "production") {
      return { ok: false, reason: "production_environment" };
    }

    if (await projectRepository.environmentHasRuntimeReferences(environment.id)) {
      return { ok: false, reason: "environment_in_use" };
    }

    const deleted = await projectRepository.deleteProjectEnvironment(
      projectId,
      environmentId,
    );

    if (!deleted) {
      return { ok: false, reason: "environment_not_found" };
    }

    return { ok: true, environment: deleted };
  },

  async getProjectService(
    projectId: string,
    serviceId: string,
  ): Promise<ProjectServiceRecord | null> {
    return projectRepository.findProjectServiceById(projectId, serviceId);
  },

  async createProjectService(
    projectId: string,
    input: CreateServiceInput,
  ): Promise<ServiceMutationResult> {
    const project = await projectRepository.findProjectById(projectId);

    if (!project) {
      return { ok: false, reason: "project_not_found" };
    }

    try {
      const service = await projectRepository.insertProjectService({
        projectId,
        ...input,
      });
      return { ok: true, service };
    } catch (error) {
      if (isUniqueViolation(error)) {
        return { ok: false, reason: "service_exists" };
      }

      throw error;
    }
  },

  async updateProjectService(
    projectId: string,
    serviceId: string,
    input: UpdateProjectServiceInput,
  ): Promise<ServiceMutationResult> {
    const project = await projectRepository.findProjectById(projectId);

    if (!project) {
      return { ok: false, reason: "project_not_found" };
    }

    const service = await projectRepository.updateProjectService(
      projectId,
      serviceId,
      input,
    );

    if (!service) {
      return { ok: false, reason: "service_not_found" };
    }

    return { ok: true, service };
  },

  async deleteProjectService(
    projectId: string,
    serviceId: string,
  ): Promise<ServiceMutationResult> {
    const service = await projectRepository.findProjectServiceById(
      projectId,
      serviceId,
    );

    if (!service) {
      const project = await projectRepository.findProjectById(projectId);
      return {
        ok: false,
        reason: project ? "service_not_found" : "project_not_found",
      };
    }

    if (await projectRepository.projectServiceHasRouteTargets(service.id)) {
      return { ok: false, reason: "service_in_use" };
    }

    const deleted = await projectRepository.deleteProjectService(
      projectId,
      serviceId,
    );

    if (!deleted) {
      return { ok: false, reason: "service_not_found" };
    }

    return { ok: true, service: deleted };
  },

  async getDeployments(projectId: string): Promise<Deployment[] | null> {
    const project = await projectRepository.findProjectById(projectId);

    if (!project) {
      return null;
    }

    const deployments =
      await projectRepository.findDeploymentsByProject(projectId);
    return deployments.map(toDeploymentResponse);
  },

  async getDeployment(
    projectId: string,
    deploymentId: string,
  ): Promise<Deployment | null> {
    const deployment = await projectRepository.findDeploymentByIdAndProject(
      deploymentId,
      projectId,
    );
    return deployment ? toDeploymentResponse(deployment) : null;
  },

  async deployProject(
    projectId: string,
    actor: User,
    options: {
      buildServerId?: string | null;
      deployServerId?: string | null;
      gitRef?: string | null;
    } = {},
  ): Promise<Deployment | null> {
    const project = await projectRepository.findProjectById(projectId);

    if (!project) {
      return null;
    }

    const placement = await resolveDeploymentPlacement(project, options);
    const deployment = await projectRepository.createDeployment(
      project.id,
      actor.id,
      {
        buildServerId: placement.buildServer.id,
        deployServerId: placement.deployServer.id,
        gitRef:
          project.kind === "git"
            ? (options.gitRef ?? project.branch) || null
            : null,
      },
    );
    this.startDeployment(deployment);

    return toDeploymentResponse(deployment);
  },

  async deployProjectFromWebhook(
    projectId: string,
    gitRef: string | null,
  ): Promise<Deployment | null> {
    const project = await projectRepository.findProjectById(projectId);

    if (!project) {
      return null;
    }

    const placement = await resolveDeploymentPlacement(project);
    const deployment = await projectRepository.createDeployment(
      project.id,
      null,
      {
        buildServerId: placement.buildServer.id,
        deployServerId: placement.deployServer.id,
        gitRef:
          project.kind === "git" ? (gitRef ?? project.branch) || null : null,
      },
    );
    this.startDeployment(deployment);

    return toDeploymentResponse(deployment);
  },

  async rollbackProject(
    projectId: string,
    sourceDeploymentId: string | null,
    actor: User,
  ): Promise<RollbackDeploymentResult> {
    const project = await projectRepository.findProjectById(projectId);

    if (!project) {
      return { ok: false, reason: "project_not_found" };
    }

    if (project.kind !== "git") {
      return { ok: false, reason: "unsupported_project_kind" };
    }

    const source = sourceDeploymentId
      ? await projectRepository.findDeploymentByIdAndProject(
          sourceDeploymentId,
          project.id,
        )
      : await projectRepository.findLatestRunningDeployment(project.id);

    if (!source) {
      return { ok: false, reason: "source_not_found" };
    }

    if (source.status !== "running" || !source.commitSha) {
      return { ok: false, reason: "source_not_running" };
    }

    const placement = await resolveDeploymentPlacement(project);
    const deployment = await projectRepository.createDeployment(
      project.id,
      actor.id,
      {
        buildServerId: placement.buildServer.id,
        deployServerId: placement.deployServer.id,
        gitRef: source.commitSha,
        rollbackFromDeploymentId: source.id,
      },
    );
    await projectRepository.appendDeploymentLogs(
      deployment.id,
      `Rollback queued from deployment ${source.id} at commit ${source.commitSha}\n`,
    );
    this.startDeployment(deployment);

    return { ok: true, deployment: toDeploymentResponse(deployment) };
  },

  async cancelDeployment(
    projectId: string,
    deploymentId: string,
  ): Promise<CancelDeploymentResult> {
    const deployment = await projectRepository.findDeploymentByIdAndProject(
      deploymentId,
      projectId,
    );

    if (!deployment) {
      return { ok: false, reason: "deployment_not_found" };
    }

    if (["running", "failed", "stopped"].includes(deployment.status)) {
      return { ok: false, reason: "not_cancelable" };
    }

    const now = new Date();
    await projectRepository.appendDeploymentLogs(
      deployment.id,
      "\nCancellation requested by user\n",
    );
    const updated = await projectRepository.updateDeployment(deployment.id, {
      cancellationRequestedAt: now,
      ...(deployment.status === "queued"
        ? {
            status: "stopped",
            error: "Deployment canceled before worker started",
            finishedAt: now,
          }
        : {}),
    });

    return { ok: true, deployment: toDeploymentResponse(updated) };
  },

  async deleteProject(
    projectId: string,
    actor: User,
  ): Promise<Project | null> {
    const [project, latestDeployment] = await Promise.all([
      projectRepository.findProjectById(projectId),
      projectRepository.findLatestDeployment(projectId),
    ]);

    if (!project) {
      return null;
    }

    await projectRepository.stopDeploymentsByProject(project.id);
    await cleanupProjectRuntimeResources(project.id);

    if (project.domain) {
      await caddyService.removeDomain(project.domain).catch((error) => {
        logger.warn("failed to remove project caddy domain config", {
          projectId: project.id,
          domain: project.domain,
          error,
        });
      });
    }

    const deleted = await projectRepository.deleteProject(project.id);

    if (!deleted) {
      return null;
    }

    void emailDispatcher.dispatch({
      type: "project.deleted",
      project: deleted,
      actor,
    });

    return toProjectResponse(deleted, latestDeployment);
  },

  async updateProject(
    projectId: string,
    input: UpdateProjectInput,
    actor: User,
  ): Promise<UpdateProjectResult> {
    const project = await projectRepository.findProjectById(projectId);

    if (!project) {
      return { ok: false, reason: "project_not_found" };
    }

    if (input.domain && input.domain !== project.domain) {
      const [existingProject, existingDomain] = await Promise.all([
        projectRepository.findProjectByDomain(input.domain),
        domainRepository.findByDomain(input.domain),
      ]);

      if (
        (existingProject && existingProject.id !== project.id) ||
        (existingDomain?.projectId && existingDomain.projectId !== project.id)
      ) {
        return { ok: false, reason: "domain_exists" };
      }
    }

    await Promise.all([
      input.defaultBuildServerId !== undefined
        ? input.defaultBuildServerId && project.kind !== "compose"
          ? requireServerNode(input.defaultBuildServerId, "build")
          : Promise.resolve(null)
        : Promise.resolve(null),
      input.defaultDeployServerId !== undefined
        ? input.defaultDeployServerId
          ? requireServerNode(input.defaultDeployServerId, "deploy")
          : Promise.resolve(null)
        : Promise.resolve(null),
    ]);

    const updated = await projectRepository.updateProject(projectId, input);

    if (!updated) {
      return { ok: false, reason: "project_not_found" };
    }

    if (input.domain) {
      const domain = await ensureProjectDomainRecord(
        updated,
        input.domain,
        actor,
      );

      if (!domain) {
        return { ok: false, reason: "domain_exists" };
      }
    }

    const latestDeployment =
      await projectRepository.findLatestDeployment(projectId);

    void emailDispatcher.dispatch({
      type: "project.updated",
      project: updated,
      actor,
    });

    return {
      ok: true,
      project: toProjectResponse(updated, latestDeployment),
    };
  },

  startDeployment(deployment: DeploymentRecord): void {
    void this.dispatchDeployment(deployment).catch((error) =>
      failDeployment(deployment.id, error),
    );
  },

  async dispatchDeployment(deployment: DeploymentRecord): Promise<void> {
    const current = await projectRepository.findDeploymentById(deployment.id);

    if (!current || current.status !== "queued" || current.cancellationRequestedAt) {
      return;
    }

    await projectRepository.appendDeploymentLogs(
      deployment.id,
      `Queued deployment ${deployment.id} for build server ${current.buildServerName ?? current.buildServerId}\n`,
    );

    const project = await projectRepository.findProjectById(current.projectId);
    const node = await requireServerNode(
      current.buildServerId,
      project?.kind === "compose" ? "deploy" : "build",
    );
    await workerClient.sendRunJobRequest(deployment.id, node);
  },

  async recoverQueuedDeployments(): Promise<void> {
    const deployments = await projectRepository.findRecoverableQueuedDeployments();

    for (const deployment of deployments) {
      this.startDeployment(deployment);
    }
  },
};
