import { createHmac, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { env } from "../../config/env.js";
import type { ServerNodeRecord } from "../server-node/server-node.types.js";

const runJobPath = "/jobs/run";
const cleanupPath = "/jobs/cleanup";
const pruneImagesPath = "/images/prune";
const caddyDomainPath = "/caddy/domain";
const caddyReverseProxyPath = "/caddy/reverse-proxy";
const caddyDashboardDomainPath = "/caddy/dashboard-domain";
const caddyRemoveDomainPath = "/caddy/remove-domain";
const publicIpPath = "/network/public-ip";

function createSignature(input: {
  secret: string;
  method: string;
  path: string;
  timestamp: string;
  nonce: string;
  body: string;
}): string {
  const canonical = [
    input.method.toUpperCase(),
    input.path,
    input.timestamp,
    input.nonce,
    input.body,
  ].join("\n");

  return `sha256=${createHmac("sha256", input.secret)
    .update(canonical)
    .digest("hex")}`;
}

function assertWorkerConfig(node: ServerNodeRecord): void {
  if (!node.workerSigningSecret) {
    throw new Error(`Worker signing secret is missing for ${node.name}`);
  }

  const url = new URL(node.workerUrl);

  if (
    url.protocol !== "https:" &&
    !node.allowInsecureWorkerHttp &&
    !isPrivateWorkerHost(url.hostname)
  ) {
    throw new Error("Worker URL must use HTTPS outside trusted networks");
  }
}

function isPrivateWorkerHost(hostname: string): boolean {
  const normalized = hostname.replace(/^\[|\]$/g, "").toLowerCase();

  if (["localhost", "127.0.0.1", "::1"].includes(normalized)) {
    return true;
  }

  if (!normalized.includes(".") && isIP(normalized) === 0) {
    return true;
  }

  if (
    [".local", ".internal", ".lan"].some((suffix) =>
      normalized.endsWith(suffix),
    )
  ) {
    return true;
  }

  if (isIP(normalized) === 4) {
    const [first, second] = normalized.split(".").map(Number);

    return (
      first === 10 ||
      (first === 172 && second !== undefined && second >= 16 && second <= 31) ||
      (first === 192 && second === 168) ||
      (first === 169 && second === 254)
    );
  }

  return (
    isIP(normalized) === 6 &&
    (normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      normalized.startsWith("fe80:"))
  );
}

export const workerClient = {
  async sendRunJobRequest(
    jobId: string,
    node: ServerNodeRecord,
  ): Promise<void> {
    await sendSignedWorkerRequest({
      node,
      path: runJobPath,
      body: { jobId },
    });
  },

  async sendCleanupRequest(
    projectId: string,
    node: ServerNodeRecord,
  ): Promise<void> {
    await sendSignedWorkerRequest({
      node,
      path: cleanupPath,
      body: { projectId },
    });
  },

  async sendPruneImagesRequest(
    imageTags: string[],
    node: ServerNodeRecord,
  ): Promise<void> {
    await sendSignedWorkerRequest({
      node,
      path: pruneImagesPath,
      body: { imageTags },
    });
  },

  async sendApplyCaddyDomainRequest(
    domain: string,
    node: ServerNodeRecord,
  ): Promise<void> {
    await sendSignedWorkerRequest({
      node,
      path: caddyDomainPath,
      body: { domain },
    });
  },

  async sendApplyCaddyReverseProxyRequest(
    input: {
      domain: string;
      upstream: string;
      projectId?: string;
    },
    node: ServerNodeRecord,
  ): Promise<void> {
    await sendSignedWorkerRequest({
      node,
      path: caddyReverseProxyPath,
      body: input,
    });
  },

  async sendApplyCaddyDashboardDomainRequest(
    input: {
      domain: string;
      wildcardDomains: string[];
      apiUpstream: string;
      dashboardUpstream: string;
    },
    node: ServerNodeRecord,
  ): Promise<void> {
    await sendSignedWorkerRequest({
      node,
      path: caddyDashboardDomainPath,
      body: input,
    });
  },

  async sendRemoveCaddyDomainRequest(
    domain: string,
    node: ServerNodeRecord,
  ): Promise<void> {
    await sendSignedWorkerRequest({
      node,
      path: caddyRemoveDomainPath,
      body: { domain },
    });
  },

  async sendGetPublicIpRequest(
    node: ServerNodeRecord,
  ): Promise<{ ip: string }> {
    return sendSignedWorkerRequest<{ ip: string }>({
      node,
      path: publicIpPath,
      body: {},
    });
  },
};

async function sendSignedWorkerRequest(input: {
  node: ServerNodeRecord;
  path: string;
  body: Record<string, unknown>;
}): Promise<void>;
async function sendSignedWorkerRequest<T>(input: {
  node: ServerNodeRecord;
  path: string;
  body: Record<string, unknown>;
}): Promise<T>;
async function sendSignedWorkerRequest<T = void>(input: {
  node: ServerNodeRecord;
  path: string;
  body: Record<string, unknown>;
}): Promise<T> {
  assertWorkerConfig(input.node);

  const method = "POST";
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = randomUUID();
  const body = JSON.stringify(input.body);
  const signature = createSignature({
    secret: input.node.workerSigningSecret,
    method,
    path: input.path,
    timestamp,
    nonce,
    body,
  });

  const response = await fetch(new URL(input.path, input.node.workerUrl), {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Glide-Worker-Id": input.node.id,
      "X-Glide-Timestamp": timestamp,
      "X-Glide-Nonce": nonce,
      "X-Glide-Signature": signature,
    },
    body,
    signal: AbortSignal.timeout(env.workerRequestTimeoutMs),
  });

  if (!response.ok) {
    const details = await response.text().catch(() => "");
    throw new Error(
      `Worker ${input.node.name} rejected request: ${response.status}${
        details ? ` ${details}` : ""
      }`,
    );
  }

  const text = await response.text();

  if (!text) {
    return undefined as T;
  }

  const payload = JSON.parse(text) as { success?: boolean; data?: T };

  if (payload.success === true) {
    return payload.data as T;
  }

  return undefined as T;
}
