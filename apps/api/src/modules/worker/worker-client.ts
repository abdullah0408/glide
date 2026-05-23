import { createHmac, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { env } from "../../config/env.js";

const runJobPath = "/jobs/run";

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

function assertWorkerConfig(): void {
  if (!env.workerSigningSecret) {
    throw new Error("GLIDE_WORKER_SIGNING_SECRET is required");
  }

  if (!env.workerId) {
    throw new Error("GLIDE_WORKER_ID is required");
  }

  if (!env.workerApiToken) {
    throw new Error("GLIDE_WORKER_API_TOKEN is required");
  }

  const url = new URL(env.workerUrl);

  if (url.protocol !== "https:" && !isPrivateWorkerHost(url.hostname)) {
    throw new Error("GLIDE_WORKER_URL must use HTTPS outside local networks");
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
  async sendRunJobRequest(jobId: string): Promise<void> {
    assertWorkerConfig();

    const method = "POST";
    const timestamp = String(Math.floor(Date.now() / 1000));
    const nonce = randomUUID();
    const body = JSON.stringify({ jobId });
    const signature = createSignature({
      secret: env.workerSigningSecret,
      method,
      path: runJobPath,
      timestamp,
      nonce,
      body,
    });

    const response = await fetch(new URL(runJobPath, env.workerUrl), {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-Glide-Worker-Id": env.workerId,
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
        `Worker rejected job request: ${response.status}${
          details ? ` ${details}` : ""
        }`,
      );
    }
  },
};
