import { env } from "../../config/env.js";
import type { ServerNodeRecord } from "../server-node/server-node.types.js";
import { workerClient } from "../worker/worker-client.js";

function publicIpWorkerNode(): ServerNodeRecord {
  return {
    id: env.workerId,
    name: "Local public IP worker",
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

export const publicIpService = {
  async getServerPublicIp(): Promise<string> {
    const result = await workerClient.sendGetPublicIpRequest(
      publicIpWorkerNode(),
    );
    return result.ip;
  },
};
