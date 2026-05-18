// TODO: MOVE TO WORKER

import dns from "node:dns/promises";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { publicIpService } from "./public-ip.service.js";

export type DnsVerificationResult = {
  verified: boolean;
  expectedIp: string;
  aRecords: string[];
  cnameRecords: string[];
};

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timeout: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(() => reject(new Error("DNS lookup timed out")), ms);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
  }
}

export const dnsService = {
  async verifyDomain(domain: string): Promise<DnsVerificationResult> {
    const expectedIp = await publicIpService.getServerPublicIp();

    const [aRecordsResult, cnameRecordsResult] = await Promise.allSettled([
      withTimeout(dns.resolve4(domain), env.dnsTimeoutMs),
      withTimeout(dns.resolveCname(domain), env.dnsTimeoutMs)
    ]);

    const aRecords =
      aRecordsResult.status === "fulfilled" ? aRecordsResult.value : [];
    const cnameRecords =
      cnameRecordsResult.status === "fulfilled" ? cnameRecordsResult.value : [];
    const verified = aRecords.includes(expectedIp);

    if (verified) {
      logger.info("domain DNS verified", {
        domain,
        expectedIp,
        aRecords,
        cnameRecords
      });
    } else {
      logger.warn("domain DNS does not point to this server", {
        domain,
        expectedIp,
        aRecords,
        cnameRecords
      });
    }

    return {
      verified,
      expectedIp,
      aRecords,
      cnameRecords
    };
  }
};
