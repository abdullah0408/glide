import { logger } from "../../config/logger.js";
import { serverNodeService } from "../server-node/server-node.service.js";
import type { ServerNodeRecord } from "../server-node/server-node.types.js";
import { settingsService } from "../settings/settings.service.js";
import { workerClient } from "../worker/worker-client.js";
import { projectRepository } from "./project.repository.js";
import { projectReleaseRepository } from "./project-release.repository.js";
import type { CreateReleaseGroupInput } from "./project-release.validation.js";
import {
  decidePromotion,
  evaluateReleaseGroupStatus,
} from "./release-promotion.js";
import type {
  ProjectRecord,
  ProjectServiceRecord,
  ReleaseGroupStatus,
  ReleaseGroupWithServiceReleasesRecord,
  ServiceReleaseStatus,
  ServiceReleaseWithServiceRecord,
} from "./project.types.js";

const CLOSED_RELEASE_GROUP_STATUSES = new Set<ReleaseGroupStatus>([
  "active",
  "superseded",
  "discarded",
]);

const FAILED_SERVICE_RELEASE_STATUSES = new Set<ServiceReleaseStatus>([
  "build_failed",
  "failed",
  "stopped",
]);

type ReleasePlacement = {
  buildServer: ServerNodeRecord;
  deployServer: ServerNodeRecord;
};

type ReleaseMutationResult =
  | { ok: true; releaseGroup: ReleaseGroupWithServiceReleasesRecord }
  | {
      ok: false;
      reason:
        | "project_not_found"
        | "environment_not_found"
        | "release_group_not_found"
        | "service_not_found"
        | "no_services"
        | "active_release"
        | "not_retryable";
    };

type PromoteReleaseResult =
  | { ok: true; releaseGroup: ReleaseGroupWithServiceReleasesRecord }
  | {
      ok: false;
      reason:
        | "release_group_not_found"
        | "no_services"
        | "required_services_pending"
        | "required_services_failed";
      warning?: string;
    };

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

async function resolveReleasePlacement(
  project: ProjectRecord,
  options: {
    buildServerId?: string | null;
    deployServerId?: string | null;
  },
): Promise<ReleasePlacement> {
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
    requireServerNode(
      buildServerId,
      project.kind === "compose" ? "deploy" : "build",
    ),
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

function selectedServices(
  services: ProjectServiceRecord[],
  serviceIds: string[] | null,
): ProjectServiceRecord[] | null {
  if (!serviceIds) {
    return services;
  }

  const selected = services.filter((service) => serviceIds.includes(service.id));
  return selected.length === serviceIds.length ? selected : null;
}

function releaseGroupPromotionState(
  releaseGroup: ReleaseGroupWithServiceReleasesRecord,
) {
  return releaseGroup.serviceReleases.map((serviceRelease) => ({
    serviceId: serviceRelease.projectServiceId,
    status: serviceRelease.status,
    requiredForPromotion: serviceRelease.requiredForPromotion,
  }));
}

function environmentSnapshot(input: {
  project: ProjectRecord;
  environment: Awaited<
    ReturnType<typeof projectRepository.findProjectEnvironmentById>
  >;
  services: ProjectServiceRecord[];
  placement: ReleasePlacement;
}): string {
  return JSON.stringify({
    project: {
      id: input.project.id,
      kind: input.project.kind,
      repositoryUrl: input.project.repositoryUrl,
      branch: input.project.branch,
      rootDirectory: input.project.rootDirectory,
      buildCommand: input.project.buildCommand,
      startCommand: input.project.startCommand,
      environmentVariables: input.project.environmentVariables,
      port: input.project.port,
    },
    environment: input.environment,
    services: input.services,
    placement: {
      buildServerId: input.placement.buildServer.id,
      deployServerId: input.placement.deployServer.id,
    },
  });
}

async function dispatchServiceRelease(
  serviceRelease: ServiceReleaseWithServiceRecord,
  buildServer: ServerNodeRecord,
): Promise<void> {
  await projectReleaseRepository.appendServiceReleaseLogs(
    serviceRelease.id,
    `Queued service release ${serviceRelease.id} for build server ${buildServer.name}\n`,
  );
  await workerClient.sendRunJobRequest(serviceRelease.id, buildServer);
}

async function dispatchReleaseGroup(
  releaseGroup: ReleaseGroupWithServiceReleasesRecord,
  placement: ReleasePlacement,
): Promise<void> {
  for (const serviceRelease of releaseGroup.serviceReleases) {
    await dispatchServiceRelease(serviceRelease, placement.buildServer).catch(
      async (error) => {
        const message =
          error instanceof Error ? error.message : "Failed to dispatch worker job";
        logger.error("failed to dispatch service release", {
          serviceReleaseId: serviceRelease.id,
          releaseGroupId: releaseGroup.id,
          error,
        });
        await projectReleaseRepository.appendServiceReleaseLogs(
          serviceRelease.id,
          `\nService release dispatch failed: ${message}\n`,
        );
        await projectReleaseRepository.updateServiceRelease(serviceRelease.id, {
          status: "failed",
          error: message,
          finishedAt: new Date(),
        });
      },
    );
  }

  await projectReleaseService.recomputeReleaseGroupStatus(releaseGroup.id);
}

export const projectReleaseService = {
  async listReleaseGroups(
    projectId: string,
    environmentId: string,
  ): Promise<ReleaseGroupWithServiceReleasesRecord[] | null> {
    const environment = await projectRepository.findProjectEnvironmentById(
      projectId,
      environmentId,
    );

    if (!environment) {
      return null;
    }

    return projectReleaseRepository.listReleaseGroups(projectId, environmentId);
  },

  getReleaseGroup(
    projectId: string,
    environmentId: string,
    releaseGroupId: string,
  ): Promise<ReleaseGroupWithServiceReleasesRecord | null> {
    return projectReleaseRepository.findReleaseGroup(
      projectId,
      environmentId,
      releaseGroupId,
    );
  },

  async createReleaseGroup(
    projectId: string,
    environmentId: string,
    triggeredByUserId: string | null,
    input: CreateReleaseGroupInput,
  ): Promise<ReleaseMutationResult> {
    const [project, environment, services] = await Promise.all([
      projectRepository.findProjectById(projectId),
      projectRepository.findProjectEnvironmentById(projectId, environmentId),
      projectRepository.findProjectServices(projectId),
    ]);

    if (!project) {
      return { ok: false, reason: "project_not_found" };
    }

    if (!environment) {
      return { ok: false, reason: "environment_not_found" };
    }

    const releaseServices = selectedServices(services, input.serviceIds);

    if (!releaseServices) {
      return { ok: false, reason: "service_not_found" };
    }

    if (releaseServices.length === 0) {
      return { ok: false, reason: "no_services" };
    }

    const placement = await resolveReleasePlacement(project, input);
    const releaseGroup = await projectReleaseRepository.createReleaseGroup({
      projectId,
      environmentId,
      triggeredByUserId,
      commitSelection: JSON.stringify(input.commitSelection),
      environmentSnapshot: environmentSnapshot({
        project,
        environment,
        services: releaseServices,
        placement,
      }),
      serviceIds: releaseServices.map((service) => service.id),
    });

    await dispatchReleaseGroup(releaseGroup, placement);
    const updated = await projectReleaseRepository.findReleaseGroup(
      projectId,
      environmentId,
      releaseGroup.id,
    );

    return {
      ok: true,
      releaseGroup: updated ?? releaseGroup,
    };
  },

  async recomputeReleaseGroupStatus(
    releaseGroupId: string,
  ): Promise<ReleaseGroupWithServiceReleasesRecord | null> {
    const group = await projectReleaseRepository.findReleaseGroupById(
      releaseGroupId,
    );

    if (!group) {
      return null;
    }

    if (CLOSED_RELEASE_GROUP_STATUSES.has(group.status)) {
      return group;
    }

    const nextStatus = evaluateReleaseGroupStatus(
      releaseGroupPromotionState(group),
    );
    await projectReleaseRepository.updateReleaseGroupStatus(
      group.id,
      nextStatus,
    );

    return this.findReleaseGroupByIdWithoutPath(group.id);
  },

  async findReleaseGroupByIdWithoutPath(
    releaseGroupId: string,
  ): Promise<ReleaseGroupWithServiceReleasesRecord | null> {
    return projectReleaseRepository.findReleaseGroupById(releaseGroupId);
  },

  async promoteReleaseGroup(
    projectId: string,
    environmentId: string,
    releaseGroupId: string,
    acceptPartialPromotionWarning: boolean,
  ): Promise<PromoteReleaseResult> {
    const releaseGroup = await projectReleaseRepository.findReleaseGroup(
      projectId,
      environmentId,
      releaseGroupId,
    );

    if (!releaseGroup) {
      return { ok: false, reason: "release_group_not_found" };
    }

    const decision = decidePromotion({
      services: releaseGroupPromotionState(releaseGroup),
      manualPartialWarningAccepted: acceptPartialPromotionWarning,
    });

    if (!decision.canPromote) {
      return { ok: false, reason: decision.reason };
    }

    const promoted = await projectReleaseRepository.promoteReleaseGroup({
      projectId,
      environmentId,
      releaseGroupId,
      warningAcceptedAt: decision.manualWarningRequired ? new Date() : null,
    });

    if (!promoted) {
      return { ok: false, reason: "release_group_not_found" };
    }

    return { ok: true, releaseGroup: promoted };
  },

  async discardReleaseGroup(
    projectId: string,
    environmentId: string,
    releaseGroupId: string,
  ): Promise<ReleaseMutationResult> {
    const releaseGroup = await projectReleaseRepository.findReleaseGroup(
      projectId,
      environmentId,
      releaseGroupId,
    );

    if (!releaseGroup) {
      return { ok: false, reason: "release_group_not_found" };
    }

    if (releaseGroup.status === "active") {
      return { ok: false, reason: "active_release" };
    }

    await projectReleaseRepository.stopPendingServiceReleases(releaseGroup.id);
    const discarded = await projectReleaseRepository.discardReleaseGroup(
      projectId,
      environmentId,
      releaseGroupId,
    );

    return {
      ok: true,
      releaseGroup: discarded ?? releaseGroup,
    };
  },

  async cancelReleaseGroup(
    projectId: string,
    environmentId: string,
    releaseGroupId: string,
  ): Promise<ReleaseMutationResult> {
    return this.discardReleaseGroup(projectId, environmentId, releaseGroupId);
  },

  async listServiceReleases(
    projectId: string,
    environmentId: string,
    releaseGroupId: string,
  ): Promise<ServiceReleaseWithServiceRecord[] | null> {
    const releaseGroup = await projectReleaseRepository.findReleaseGroup(
      projectId,
      environmentId,
      releaseGroupId,
    );

    return releaseGroup?.serviceReleases ?? null;
  },

  getServiceRelease(
    projectId: string,
    environmentId: string,
    releaseGroupId: string,
    serviceReleaseId: string,
  ): Promise<ServiceReleaseWithServiceRecord | null> {
    return projectReleaseRepository.findServiceRelease(
      projectId,
      environmentId,
      releaseGroupId,
      serviceReleaseId,
    );
  },

  async retryServiceRelease(
    projectId: string,
    environmentId: string,
    releaseGroupId: string,
    serviceReleaseId: string,
  ): Promise<ReleaseMutationResult> {
    const releaseGroup = await projectReleaseRepository.findReleaseGroup(
      projectId,
      environmentId,
      releaseGroupId,
    );

    if (!releaseGroup) {
      return { ok: false, reason: "release_group_not_found" };
    }

    const serviceRelease = releaseGroup.serviceReleases.find(
      (item) => item.id === serviceReleaseId,
    );

    if (!serviceRelease) {
      return { ok: false, reason: "service_not_found" };
    }

    if (!FAILED_SERVICE_RELEASE_STATUSES.has(serviceRelease.status)) {
      return { ok: false, reason: "not_retryable" };
    }

    const project = await projectRepository.findProjectById(projectId);

    if (!project) {
      return { ok: false, reason: "project_not_found" };
    }

    const retried =
      await projectReleaseRepository.retryServiceRelease(serviceRelease.id);
    const placement = await resolveReleasePlacement(project, {});

    if (retried) {
      await dispatchServiceRelease(retried, placement.buildServer).catch(
        async (error) => {
          const message =
            error instanceof Error
              ? error.message
              : "Failed to dispatch worker job";
          await projectReleaseRepository.appendServiceReleaseLogs(
            retried.id,
            `\nService release retry dispatch failed: ${message}\n`,
          );
          await projectReleaseRepository.updateServiceRelease(retried.id, {
            status: "failed",
            error: message,
            finishedAt: new Date(),
          });
        },
      );
    }

    const updated = await projectReleaseRepository.findReleaseGroup(
      projectId,
      environmentId,
      releaseGroupId,
    );
    return { ok: true, releaseGroup: updated ?? releaseGroup };
  },

  async stopServiceRelease(
    projectId: string,
    environmentId: string,
    releaseGroupId: string,
    serviceReleaseId: string,
  ): Promise<ReleaseMutationResult> {
    const serviceRelease = await projectReleaseRepository.findServiceRelease(
      projectId,
      environmentId,
      releaseGroupId,
      serviceReleaseId,
    );

    if (!serviceRelease) {
      return { ok: false, reason: "service_not_found" };
    }

    await projectReleaseRepository.stopServiceRelease(
      serviceRelease.id,
      "Service release stopped by user",
    );
    const releaseGroup = await this.recomputeReleaseGroupStatus(releaseGroupId);

    if (!releaseGroup) {
      return { ok: false, reason: "release_group_not_found" };
    }

    return { ok: true, releaseGroup };
  },

  async serviceReleaseLogs(
    projectId: string,
    environmentId: string,
    releaseGroupId: string,
    serviceReleaseId: string,
  ): Promise<{ logs: string; logsPrunedAt: string | null } | null> {
    const serviceRelease = await projectReleaseRepository.findServiceRelease(
      projectId,
      environmentId,
      releaseGroupId,
      serviceReleaseId,
    );

    if (!serviceRelease) {
      return null;
    }

    return {
      logs: serviceRelease.logs,
      logsPrunedAt: serviceRelease.logsPrunedAt?.toISOString() ?? null,
    };
  },
};
