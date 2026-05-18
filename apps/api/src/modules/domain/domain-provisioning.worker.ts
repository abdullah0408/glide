// TODO: MOVE TO WORKER

import { logger } from "../../config/logger.js";
import { caddyService } from "./caddy.service.js";
import { dnsService } from "./dns.service.js";
import { domainRepository } from "./domain.repository.js";
import type { DomainRecord } from "./domain.types.js";
import { sslMonitorWorker } from "./ssl-monitor.worker.js";

export const domainProvisioningWorker = {
  start(record: DomainRecord): void {
    void this.provision(record).catch((error) => {
      logger.error("unhandled domain provisioning failure", {
        id: record.id,
        domain: record.domain,
        error
      });

      void domainRepository.updateProvisioning(record.id, {
        status: "failed",
        sslStatus: "failed",
        lastError:
          error instanceof Error ? error.message : "Unknown provisioning error"
      });
    });
  },

  async provision(record: DomainRecord): Promise<void> {
    logger.info("domain provisioning started", {
      id: record.id,
      domain: record.domain
    });

    await domainRepository.updateProvisioning(record.id, {
      status: "validating_dns",
      sslStatus: "pending",
      dnsResolved: false,
      httpsReachable: false,
      lastError: null
    });

    const dnsResult = await dnsService.verifyDomain(record.domain);

    if (!dnsResult.verified) {
      await domainRepository.updateProvisioning(record.id, {
        status: "domain_not_found",
        dnsResolved: false,
        lastError: `DNS A record must point to ${dnsResult.expectedIp}`
      });
      return;
    }

    await domainRepository.updateProvisioning(record.id, {
      dnsResolved: true,
      status: "generating_ssl",
      sslStatus: "requesting",
      lastError: null
    });

    await caddyService.applyDomain(record.domain);

    const latest = await domainRepository.findById(record.id);

    if (!latest) {
      throw new Error(`Domain disappeared during provisioning: ${record.id}`);
    }

    await sslMonitorWorker.waitForSsl(latest);
  }
};
