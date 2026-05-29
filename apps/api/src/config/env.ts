import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";

const currentDir = dirname(fileURLToPath(import.meta.url));
const apiDir = resolve(currentDir, "../..");
const rootDir = resolve(apiDir, "../..");
const apiEnvPath = resolve(apiDir, ".env");
const rootEnvPath = resolve(rootDir, ".env");

config({
  path: existsSync(apiEnvPath) ? apiEnvPath : rootEnvPath,
});

function numberFromEnv(name: string, fallback: number): number {
  const value = process.env[name];

  if (!value) {
    return fallback;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function listFromEnv(name: string): string[] {
  return (process.env[name] ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

export const env = {
  host: process.env.API_HOST ?? "0.0.0.0",
  port: Number(process.env.API_PORT ?? 3001),
  databaseUrl: process.env.DATABASE_URL,
  serverPublicIp: process.env.SERVER_PUBLIC_IP,
  publicIpLookupUrl:
    process.env.PUBLIC_IP_LOOKUP_URL ?? "https://api.ipify.org",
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
  caddyUpstreamHost: process.env.CADDY_UPSTREAM_HOST ?? "host.docker.internal",
  dashboardUpstreamHost:
    process.env.DASHBOARD_UPSTREAM_HOST ??
    process.env.CADDY_UPSTREAM_HOST ??
    "host.docker.internal",
  dashboardWebPort: numberFromEnv("DASHBOARD_WEB_PORT", 5173),
  deploymentReposDir:
    process.env.DEPLOYMENT_REPOS_DIR ?? resolve(rootDir, "storage/repos"),
  deploymentDockerNetwork:
    process.env.DEPLOYMENT_DOCKER_NETWORK ?? "glide_default",
  deploymentNodeImage: process.env.DEPLOYMENT_NODE_IMAGE ?? "node:22-alpine",
  deploymentHostPortStart: numberFromEnv("DEPLOYMENT_HOST_PORT_START", 3001),
  deploymentBaseDomain: process.env.DEPLOYMENT_BASE_DOMAIN ?? "localhost",
  deploymentPublicPort: numberFromEnv("DEPLOYMENT_PUBLIC_PORT", 80),
  sslPollIntervalMs: numberFromEnv("SSL_POLL_INTERVAL_MS", 5000),
  sslMaxAttempts: numberFromEnv("SSL_MAX_ATTEMPTS", 24),
  dnsTimeoutMs: numberFromEnv("DNS_TIMEOUT_MS", 5000),
  githubToken: process.env.GITHUB_TOKEN ?? "",
  githubConnectorUrl: process.env.GITHUB_CONNECTOR_URL ?? "",
  githubConnectorStateSecret: process.env.GITHUB_CONNECTOR_STATE_SECRET ?? "",
  githubApiTimeoutMs: numberFromEnv("GITHUB_API_TIMEOUT_MS", 5000),
  authSessionDays: numberFromEnv("AUTH_SESSION_DAYS", 7),
  corsOrigins: listFromEnv("CORS_ORIGINS"),
  workerUrl: process.env.GLIDE_WORKER_URL ?? "http://localhost:3002",
  workerId: process.env.GLIDE_WORKER_ID ?? "worker_local",
  workerSigningSecret: process.env.GLIDE_WORKER_SIGNING_SECRET ?? "",
  workerApiToken: process.env.GLIDE_WORKER_API_TOKEN ?? "",
  workerRequestTimeoutMs: numberFromEnv(
    "GLIDE_WORKER_REQUEST_TIMEOUT_MS",
    5000,
  ),
};
