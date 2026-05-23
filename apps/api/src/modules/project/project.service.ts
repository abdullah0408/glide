import type {
  Deployment,
  Project,
  ProjectDeploymentSummary,
} from "@glide/shared";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { workerClient } from "../worker/worker-client.js";
import { projectRepository } from "./project.repository.js";
import type {
  CreateProjectInput,
  DeploymentRecord,
  ProjectRecord,
} from "./project.types.js";

function caddyUrl(domain: string): string {
  const port =
    env.deploymentPublicPort === 80 ? "" : `:${env.deploymentPublicPort}`;
  return `http://${domain}${port}`;
}

function localhostUrl(hostPort: number | null): string | null {
  return hostPort ? `http://localhost:${hostPort}` : null;
}

function toDeploymentSummary(
  deployment: DeploymentRecord | null,
): ProjectDeploymentSummary | null {
  if (!deployment) {
    return null;
  }

  return {
    id: deployment.id,
    status: deployment.status,
    commitSha: deployment.commitSha,
    imageTag: deployment.imageTag,
    containerName: deployment.containerName,
    hostPort: deployment.hostPort,
    url: localhostUrl(deployment.hostPort),
    error: deployment.error,
    createdAt: deployment.createdAt.toISOString(),
    updatedAt: deployment.updatedAt.toISOString(),
    finishedAt: deployment.finishedAt?.toISOString() ?? null,
  };
}

function toDeploymentResponse(deployment: DeploymentRecord): Deployment {
  return {
    id: deployment.id,
    projectId: deployment.projectId,
    status: deployment.status,
    commitSha: deployment.commitSha,
    imageTag: deployment.imageTag,
    containerName: deployment.containerName,
    hostPort: deployment.hostPort,
    url: localhostUrl(deployment.hostPort),
    logs: deployment.logs,
    error: deployment.error,
    createdAt: deployment.createdAt.toISOString(),
    updatedAt: deployment.updatedAt.toISOString(),
    finishedAt: deployment.finishedAt?.toISOString() ?? null,
  };
}

function toProjectResponse(
  project: ProjectRecord,
  latestDeployment: DeploymentRecord | null,
): Project {
  const activeUrl = localhostUrl(latestDeployment?.hostPort ?? null);

  return {
    id: project.id,
    name: project.name,
    repositoryUrl: project.repositoryUrl,
    rootDirectory: project.rootDirectory,
    buildCommand: project.buildCommand,
    startCommand: project.startCommand,
    environmentVariables: project.environmentVariables,
    port: project.port,
    domain: activeUrl ? activeUrl.replace(/^https?:\/\//, "") : project.domain,
    url: activeUrl ?? caddyUrl(project.domain),
    latestDeployment: toDeploymentSummary(latestDeployment),
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };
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

  await projectRepository.updateDeployment(deploymentId, {
    status: "failed",
    error: message,
    finishedAt: new Date(),
  });
}

export const projectService = {
  async createProject(input: CreateProjectInput): Promise<Project | null> {
    const existing = await projectRepository.findProjectByDomain(input.domain);

    if (existing) {
      return null;
    }

    const project = await projectRepository.createProject(input);
    const deployment = await projectRepository.createDeployment(project.id);
    this.startDeployment(deployment);

    return toProjectResponse(project, deployment);
  },

  async getProjects(): Promise<Project[]> {
    const [projects, latestDeployments] = await Promise.all([
      projectRepository.findProjects(),
      projectRepository.findLatestDeployments(),
    ]);

    return projects.map((project) =>
      toProjectResponse(project, latestDeployments.get(project.id) ?? null),
    );
  },

  async getDeployments(projectId: string): Promise<Deployment[]> {
    const deployments =
      await projectRepository.findDeploymentsByProject(projectId);
    return deployments.map(toDeploymentResponse);
  },

  async getDeployment(id: string): Promise<Deployment | null> {
    const deployment = await projectRepository.findDeploymentById(id);
    return deployment ? toDeploymentResponse(deployment) : null;
  },

  async deployProject(projectId: string): Promise<Deployment | null> {
    const project = await projectRepository.findProjectById(projectId);

    if (!project) {
      return null;
    }

    const deployment = await projectRepository.createDeployment(project.id);
    this.startDeployment(deployment);

    return toDeploymentResponse(deployment);
  },

  startDeployment(deployment: DeploymentRecord): void {
    void this.dispatchDeployment(deployment).catch((error) =>
      failDeployment(deployment.id, error),
    );
  },

  async dispatchDeployment(deployment: DeploymentRecord): Promise<void> {
    await projectRepository.appendDeploymentLogs(
      deployment.id,
      `Queued deployment ${deployment.id} for worker ${env.workerId}\n`,
    );
    await workerClient.sendRunJobRequest(deployment.id);
  },
};
