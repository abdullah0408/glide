// TODO: MOVE TO WORKER

import { logger } from "../../config/logger.js";
import { emailDispatcher } from "../email/email.dispatcher.js";
import type { User } from "../user/user.types.js";
import { caddyService } from "./caddy.service.js";
import { dnsService } from "./dns.service.js";
import { domainRepository } from "./domain.repository.js";
import type { DomainRecord } from "./domain.types.js";
import { sslMonitorWorker } from "./ssl-monitor.worker.js";

export const domainProvisioningWorker = {
  start(record: DomainRecord, actor: User | null): void {
    void this.provision(record, actor).catch((error) => {
      logger.error("unhandled domain provisioning failure", {
        id: record.id,
        domain: record.domain,
        error
      });

      const message =
        error instanceof Error ? error.message : "Unknown provisioning error";

      void domainRepository.updateProvisioning(record.id, {
        status: "failed",
        sslStatus: "failed",
        lastError: message
      });

      void emailDispatcher.dispatch({
        type: "domain.failed",
        domain: record,
        error: message,
        actor
      });
    });
  },

  async provision(record: DomainRecord, actor: User | null): Promise<void> {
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
      const message = `DNS A record must point to ${dnsResult.expectedIp}`;

      await domainRepository.updateProvisioning(record.id, {
        status: "domain_not_found",
        dnsResolved: false,
        lastError: message
      });

      void emailDispatcher.dispatch({
        type: "domain.failed",
        domain: record,
        error: message,
        actor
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

    const final = await domainRepository.findById(record.id);

    if (!final) {
      return;
    }

    if (final.status === "active") {
      void emailDispatcher.dispatch({
        type: "domain.activated",
        domain: final,
        actor
      });
    } else if (final.status === "failed") {
      void emailDispatcher.dispatch({
        type: "domain.failed",
        domain: final,
        error: final.lastError ?? "SSL provisioning failed",
        actor
      });
    }
  }
};
