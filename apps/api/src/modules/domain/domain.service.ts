import { logger } from "../../config/logger.js";
import { emailDispatcher } from "../email/email.dispatcher.js";
import { projectRepository } from "../project/project.repository.js";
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
      reason: "domain_exists" | "domain_not_found" | "project_not_found";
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

export const domainService = {
  async createDomain(
    input: CreateDomainInput,
    actor: User,
  ): Promise<DomainMutationResult> {
    const existingDomain = await domainRepository.findByDomain(input.domain);

    if (existingDomain) {
      return { ok: false, reason: "domain_exists" };
    }

    const existingProjectDomain = await projectRepository.findProjectByDomain(
      input.domain,
    );

    if (existingProjectDomain) {
      return { ok: false, reason: "domain_exists" };
    }

    if (input.projectId) {
      const project = await projectRepository.findProjectById(input.projectId);

      if (!project) {
        return { ok: false, reason: "project_not_found" };
      }
    }

    let createdDomain: DomainRecord;

    try {
      createdDomain = await domainRepository.create(
        input.domain,
        input.projectId,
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
    _actor: User,
  ): Promise<DomainMutationResult> {
    if (input.projectId) {
      const project = await projectRepository.findProjectById(input.projectId);

      if (!project) {
        return { ok: false, reason: "project_not_found" };
      }
    }

    const domain = await domainRepository.assignProject(id, input.projectId);

    if (!domain) {
      return { ok: false, reason: "domain_not_found" };
    }

    return { ok: true, domain: toDomainResponse(domain) };
  },

  async deleteDomain(id: string, actor: User): Promise<DomainResponse | null> {
    const domain = await domainRepository.delete(id);

    if (!domain) {
      return null;
    }

    await caddyService.removeDomain(domain.domain).catch((error) => {
      logger.warn("failed to remove caddy domain config", {
        domain: domain.domain,
        error,
      });
    });

    void emailDispatcher.dispatch({
      type: "domain.deleted",
      domain,
      actor,
    });

    return toDomainResponse(domain);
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
