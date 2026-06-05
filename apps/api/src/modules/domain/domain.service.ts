import { withTransaction } from "../../database/query.js";
import { logger } from "../../config/logger.js";
import { emailDispatcher } from "../email/email.dispatcher.js";
import { projectRepository } from "../project/project.repository.js";
import type { DeploymentRecord } from "../project/project.types.js";
import type { User } from "../user/user.types.js";
import { caddyService } from "./caddy.service.js";
import { domainProvisioningWorker } from "./domain-provisioning.worker.js";
import { domainRepository } from "./domain.repository.js";
import { publicIpService } from "./public-ip.service.js";
import type {
  CreateDomainInput,
  DomainDnsInstructionsResponse,
  DomainRecord,
  DomainResponse,
  UpdateDomainInput,
} from "./domain.types.js";

type DomainMutationResult =
  | {
      ok: true;
      domain: DomainResponse;
    }
  | {
      ok: false;
      reason:
        | "domain_exists"
        | "domain_not_found"
        | "project_not_found"
        | "routing_sync_failed"
        | "route_delete_failed";
    };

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

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "23505"
  );
}

function deploymentUpstream(deployment: DeploymentRecord): string | null {
  if (!deployment.runtimeHost || !deployment.runtimePort) {
    return null;
  }

  return `${deployment.runtimeHost}:${deployment.runtimePort}`;
}

async function syncDomainRouting(domain: DomainRecord): Promise<void> {
  if (!domain.projectId) {
    await caddyService.removeDomain(domain.domain);
    return;
  }

  const deployment = await projectRepository.findLatestRunningDeployment(
    domain.projectId,
  );
  const upstream = deployment ? deploymentUpstream(deployment) : null;

  if (!upstream) {
    logger.info("domain assignment saved without active deployment", {
      domain: domain.domain,
      projectId: domain.projectId,
    });
    return;
  }

  await caddyService.applyReverseProxy(domain.domain, upstream, domain.projectId);
}

export const domainService = {
  async createDomain(
    input: CreateDomainInput,
    actor: User,
  ): Promise<DomainMutationResult> {
    const existingDomain = await domainRepository.findByDomain(input.domain);

    if (existingDomain) {
      return { ok: false, reason: "domain_exists" };
    }

    let createdDomain: DomainRecord;

    try {
      createdDomain = await domainRepository.create(
        input.domain,
        null,
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        return { ok: false, reason: "domain_exists" };
      }

      throw error;
    }

    domainProvisioningWorker.start(createdDomain, actor);

    void emailDispatcher.dispatch({
      type: "domain.created",
      domain: createdDomain,
      actor,
    });

    return { ok: true, domain: toDomainResponse(createdDomain) };
  },

  async getDnsInstructions(
    id: string,
  ): Promise<DomainDnsInstructionsResponse | null> {
    const domain = await domainRepository.findById(id);

    if (!domain) {
      return null;
    }

    const expectedIp = await publicIpService.getServerPublicIp();

    return {
      domain: domain.domain,
      expectedIp,
      records: [
        {
          type: "A",
          name: domain.domain,
          value: expectedIp,
        },
      ],
      verified: domain.dnsResolved,
    };
  },

  async getDomainStatus(id: string): Promise<DomainResponse | null> {
    const domain = await domainRepository.findById(id);
    return domain ? toDomainResponse(domain) : null;
  },

  async getDomains(): Promise<DomainResponse[]> {
    const domains = await domainRepository.findMany();
    return domains.map(toDomainResponse);
  },

  async updateDomain(
    id: string,
    input: UpdateDomainInput,
  ): Promise<DomainMutationResult> {
    if (input.projectId) {
      const project = await projectRepository.findProjectById(input.projectId);

      if (!project) {
        return { ok: false, reason: "project_not_found" };
      }
    }

    let domain: DomainRecord | null;
    let routingSyncError: unknown;

    try {
      domain = await withTransaction(async (query) => {
        const assignedDomain = await domainRepository.assignProject(
          id,
          input.projectId,
          query,
        );

        if (!assignedDomain) {
          return null;
        }

        try {
          await syncDomainRouting(assignedDomain);
        } catch (error) {
          routingSyncError = error;
          throw error;
        }

        return assignedDomain;
      });
    } catch (error) {
      if (!routingSyncError) {
        throw error;
      }

      logger.warn("failed to sync domain routing", {
        domainId: id,
        projectId: input.projectId,
        error: routingSyncError,
      });
      return { ok: false, reason: "routing_sync_failed" };
    }

    if (!domain) {
      return { ok: false, reason: "domain_not_found" };
    }

    return { ok: true, domain: toDomainResponse(domain) };
  },

  async deleteDomain(id: string, actor: User): Promise<DomainMutationResult> {
    let domain: DomainRecord | null;
    let routeDeleteError: unknown;

    try {
      domain = await withTransaction(async (query) => {
        const deletedDomain = await domainRepository.delete(id, query);

        if (!deletedDomain) {
          return null;
        }

        try {
          await caddyService.removeDomain(deletedDomain.domain);
        } catch (error) {
          routeDeleteError = error;
          throw error;
        }

        return deletedDomain;
      });
    } catch (error) {
      if (!routeDeleteError) {
        throw error;
      }

      logger.warn("failed to remove domain route during delete", {
        domainId: id,
        error: routeDeleteError,
      });
      return { ok: false, reason: "route_delete_failed" };
    }

    if (!domain) {
      return { ok: false, reason: "domain_not_found" };
    }

    void emailDispatcher.dispatch({
      type: "domain.deleted",
      domain,
      actor,
    });

    return { ok: true, domain: toDomainResponse(domain) };
  },

  async retryProvisioning(
    id: string,
    actor: User,
  ): Promise<DomainResponse | null> {
    const domain = await domainRepository.resetProvisioning(id);

    if (domain) {
      domainProvisioningWorker.start(domain, actor);
    }

    return domain ? toDomainResponse(domain) : null;
  },
};
