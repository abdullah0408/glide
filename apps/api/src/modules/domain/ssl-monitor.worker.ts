// TODO: MOVE TO WORKER

import https from "node:https";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { domainRepository } from "./domain.repository.js";
import type { DomainRecord } from "./domain.types.js";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function checkHttps(domain: string): Promise<boolean> {
  return new Promise((resolve) => {
    const request = https.request(
      {
        hostname: domain,
        method: "GET",
        path: "/",
        port: 443,
        timeout: 5000
      },
      (response) => {
        response.resume();
        resolve(Boolean(response.statusCode && response.statusCode < 500));
      }
    );

    request.on("timeout", () => {
      request.destroy();
      resolve(false);
    });
    request.on("error", () => resolve(false));
    request.end();
  });
}

export const sslMonitorWorker = {
  async waitForSsl(record: DomainRecord): Promise<void> {
    logger.info("started SSL monitoring", {
      domain: record.domain,
      id: record.id
    });

    for (let attempt = 1; attempt <= env.sslMaxAttempts; attempt += 1) {
      const reachable = await checkHttps(record.domain);

      if (reachable) {
        await domainRepository.updateProvisioning(record.id, {
          httpsReachable: true,
          sslStatus: "active",
          status: "active",
          lastError: null
        });
        logger.info("SSL active for domain", {
          domain: record.domain,
          attempt
        });
        return;
      }

      logger.info("HTTPS not ready yet", {
        domain: record.domain,
        attempt
      });
      await sleep(env.sslPollIntervalMs);
    }

    await domainRepository.updateProvisioning(record.id, {
      httpsReachable: false,
      sslStatus: "failed",
      status: "failed",
      lastError: "SSL provisioning timed out"
    });
    logger.error("SSL provisioning timed out", {
      domain: record.domain,
      id: record.id
    });
  }
};
