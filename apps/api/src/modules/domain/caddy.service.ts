import path from "node:path";
import { env } from "../../config/env.js";
import { workerClient } from "../worker/worker-client.js";
import type { ServerNodeRecord } from "../server-node/server-node.types.js";

function safeLogFilename(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_.-]+/g, "-");
}

function caddyNode(): ServerNodeRecord {
  return {
    id: env.workerId,
    name: "Local Caddy worker",
    workerUrl: env.workerUrl,
    routingHost: env.caddyUpstreamHost,
    status: "online",
    lastHeartbeatAt: null,
    capabilities: ["caddy"],
    workerSigningSecret: env.workerSigningSecret,
    workerApiToken: env.workerApiToken,
    allowInsecureWorkerHttp: true,
    version: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };
}

export const caddyService = {
  async applyDomain(domain: string): Promise<void> {
    await workerClient.sendApplyCaddyDomainRequest(domain, caddyNode());
  },

  async applyReverseProxy(
    domain: string,
    upstream: string,
    projectId?: string,
  ): Promise<void> {
    await workerClient.sendApplyCaddyReverseProxyRequest(
      {
        domain,
        upstream,
        ...(projectId ? { projectId } : {}),
      },
      caddyNode(),
    );
  },

  accessLogPath(projectId: string): string {
    return path.join(env.caddyAccessLogsDir, `${safeLogFilename(projectId)}.jsonl`);
  },

  async applyDashboardDomain(
    domain: string,
    wildcardDomains: string[],
  ): Promise<void> {
    await workerClient.sendApplyCaddyDashboardDomainRequest(
      {
        domain,
        wildcardDomains,
        apiUpstream: `${env.caddyUpstreamHost}:${env.port}`,
        dashboardUpstream: `${env.dashboardUpstreamHost}:${env.dashboardWebPort}`,
      },
      caddyNode(),
    );
  },

  async removeDomain(domain: string): Promise<boolean> {
    await workerClient.sendRemoveCaddyDomainRequest(domain, caddyNode());
    return true;
  },
};
