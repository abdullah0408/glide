import type { DomainRecord, DomainResponse } from "./domain.types.js";
import { domainProvisioningWorker } from "./domain-provisioning.worker.js";
import { domainRepository } from "./domain.repository.js";

function toDomainResponse(domain: DomainRecord): DomainResponse {
  return {
    id: domain.id,
    domain: domain.domain,
    status: domain.status,
    sslStatus: domain.sslStatus,
    dnsResolved: domain.dnsResolved,
    httpsReachable: domain.httpsReachable,
    lastError: domain.lastError,
    createdAt: domain.createdAt.toISOString(),
    updatedAt: domain.updatedAt.toISOString()
  };
}

export const domainService = {
  async createDomain(domain: string): Promise<DomainResponse | null> {
    const existingDomain = await domainRepository.findByDomain(domain);

    if (existingDomain) {
      return null;
    }

    const createdDomain = await domainRepository.create(domain);
    domainProvisioningWorker.start(createdDomain);

    return toDomainResponse(createdDomain);
  },

  async getDomainStatus(id: string): Promise<DomainResponse | null> {
    const domain = await domainRepository.findById(id);
    return domain ? toDomainResponse(domain) : null;
  },

  async getDomains(): Promise<DomainResponse[]> {
    const domains = await domainRepository.findMany();
    return domains.map(toDomainResponse);
  },

  async retryProvisioning(id: string): Promise<DomainResponse | null> {
    const domain = await domainRepository.resetProvisioning(id);

    if (domain) {
      domainProvisioningWorker.start(domain);
    }

    return domain ? toDomainResponse(domain) : null;
  }
};
