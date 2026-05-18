// TODO: MOVE TO WORKER

import net from "node:net";
import { env } from "../../config/env.js";

let cachedPublicIp: string | null = null;

export const publicIpService = {
  async getServerPublicIp(): Promise<string> {
    if (env.serverPublicIp && net.isIP(env.serverPublicIp)) {
      return env.serverPublicIp;
    }

    if (cachedPublicIp) {
      return cachedPublicIp;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    try {
      const response = await fetch(env.publicIpLookupUrl, {
        signal: controller.signal
      });
      const ip = (await response.text()).trim();

      if (!net.isIP(ip)) {
        throw new Error(`Public IP lookup returned invalid IP: ${ip}`);
      }

      cachedPublicIp = ip;
      return ip;
    } finally {
      clearTimeout(timeout);
    }
  }
};
