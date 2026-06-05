import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";

const currentDir = dirname(fileURLToPath(import.meta.url));
const workerDir = resolve(currentDir, "../..");
const rootDir = resolve(workerDir, "../..");
const workerEnvPath = resolve(workerDir, ".env");
const rootEnvPath = resolve(rootDir, ".env");

config({
  path: existsSync(workerEnvPath) ? workerEnvPath : rootEnvPath,
});

function numberFromEnv(name: string, fallback: number): number {
  const value = process.env[name];

  if (!value) {
    return fallback;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const env = {
  host: process.env.WORKER_HOST ?? "0.0.0.0",
  port: numberFromEnv("WORKER_PORT", 3002),
  apiUrl: process.env.GLIDE_API_URL ?? "http://localhost:3001",
  workerId: process.env.GLIDE_WORKER_ID ?? "worker_local",
  workerVersion: process.env.GLIDE_WORKER_VERSION ?? "dev",
  workerSigningSecret: process.env.GLIDE_WORKER_SIGNING_SECRET ?? "",
  workerApiToken: process.env.GLIDE_WORKER_API_TOKEN ?? "",
  workerApiRequestTimeoutMs: numberFromEnv(
    "GLIDE_WORKER_API_REQUEST_TIMEOUT_MS",
    5000,
  ),
  serverPublicIp: process.env.SERVER_PUBLIC_IP,
  publicIpLookupUrl:
    process.env.PUBLIC_IP_LOOKUP_URL ?? "https://api.ipify.org",
  deploymentNodeImage: process.env.DEPLOYMENT_NODE_IMAGE ?? "node:22-alpine",
  deploymentHostPortStart: numberFromEnv("DEPLOYMENT_HOST_PORT_START", 3001),
  caddySitesDir:
    process.env.CADDY_SITES_DIR ?? resolve(rootDir, "infra/gateway/generated"),
  caddyAccessLogsDir:
    process.env.CADDY_ACCESS_LOGS_DIR ??
    resolve(
      process.env.CADDY_SITES_DIR ?? resolve(rootDir, "infra/gateway/generated"),
      "access-logs",
    ),
  caddyContainerName: process.env.CADDY_CONTAINER_NAME ?? "glide-caddy",
  caddyConfigPath: process.env.CADDY_CONFIG_PATH ?? "/etc/caddy/Caddyfile",
};
