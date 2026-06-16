import type { ProjectKind } from "./marketplace.js";

export const DEPLOYMENT_STATUSES = [
  "queued",
  "cloning",
  "building",
  "deploying",
  "running",
  "failed",
  "stopped",
] as const;

export type DeploymentStatus = (typeof DEPLOYMENT_STATUSES)[number];

export type Deployment = {
  id: string;
  projectId: string;
  buildServerId: string | null;
  buildServerName: string | null;
  deployServerId: string | null;
  deployServerName: string | null;
  gitRef: string | null;
  rollbackFromDeploymentId: string | null;
  status: DeploymentStatus;
  commitSha: string | null;
  imageTag: string | null;
  containerName: string | null;
  hostPort: number | null;
  hostPorts: number[];
  runtimeHost: string | null;
  runtimePort: number | null;
  resolvedCompose: string;
  url: string | null;
  logs: string;
  logsPrunedAt: string | null;
  error: string | null;
  cancellationRequestedAt: string | null;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
};

export type ProjectDeploymentSummary = Pick<
  Deployment,
  | "id"
  | "buildServerId"
  | "buildServerName"
  | "deployServerId"
  | "deployServerName"
  | "status"
  | "gitRef"
  | "rollbackFromDeploymentId"
  | "commitSha"
  | "imageTag"
  | "containerName"
  | "hostPort"
  | "hostPorts"
  | "runtimeHost"
  | "runtimePort"
  | "url"
  | "error"
  | "cancellationRequestedAt"
  | "createdAt"
  | "updatedAt"
  | "finishedAt"
>;

export type Project = {
  id: string;
  name: string;
  kind: ProjectKind;
  repositoryUrl: string;
  branch: string;
  rootDirectory: string;
  buildCommand: string;
  startCommand: string;
  environmentVariables: string;
  port: number;
  domain: string | null;
  webhookSecret: string;
  composeFile: string;
  templateSlug: string | null;
  defaultBuildServerId: string | null;
  defaultBuildServerName: string | null;
  defaultDeployServerId: string | null;
  defaultDeployServerName: string | null;
  url: string | null;
  latestDeployment: ProjectDeploymentSummary | null;
  createdAt: string;
  updatedAt: string;
};

export type ServerNodeStatus = "online" | "offline" | "unknown";

export type ServerNodeCapability =
  | "build"
  | "deploy"
  | "swarm"
  | "caddy"
  | "registry"
  | "backup";

export type ServerNode = {
  id: string;
  name: string;
  workerUrl: string;
  routingHost: string;
  status: ServerNodeStatus;
  lastHeartbeatAt: string | null;
  capabilities: ServerNodeCapability[];
  workerSigningSecretSet: boolean;
  workerApiTokenSet: boolean;
  allowInsecureWorkerHttp: boolean;
  version: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ServerRegistrationToken = {
  id: string;
  token: string;
  command: string;
  expiresAt: string;
  createdAt: string;
};

export type DeploymentSettings = {
  defaultBuildServerId: string | null;
  defaultDeployServerId: string | null;
  registryHost: string;
  registryNamespace: string;
  registryUsername: string;
  registryPasswordSet: boolean;
  workerImage: string;
};

export type FrameworkDetectionSlug =
  | "angular"
  | "astro"
  | "express"
  | "fastify"
  | "gatsby"
  | "nestjs"
  | "nextjs"
  | "nuxt"
  | "react"
  | "remix"
  | "sveltekit"
  | "vite"
  | "vite-react"
  | "vite-svelte"
  | "vite-vue"
  | "vue";

export type FrameworkDetectionConfidence = "high" | "medium" | "low";

export type FrameworkDetectionPackageManager =
  | "bun"
  | "npm"
  | "pnpm"
  | "unknown"
  | "yarn";

export type FrameworkDetectionResult = {
  repository: {
    owner: string;
    name: string;
    defaultBranch: string;
  };
  rootDirectory: ".";
  framework: {
    slug: FrameworkDetectionSlug;
    name: string;
    confidence: FrameworkDetectionConfidence;
    detectedBy: string[];
  } | null;
  packageManager: FrameworkDetectionPackageManager;
  defaults: {
    installCommand: string | null;
    buildCommand: string | null;
    startCommand: string | null;
  };
  detectedFiles: string[];
  warnings: string[];
};

export { createLogger } from "./logger.js";
export { DOMAIN_STATUSES, SSL_STATUSES } from "./domain.js";
export {
  isMarketplaceCategory,
  isProjectKind,
  MARKETPLACE_CATEGORIES,
  PROJECT_KINDS,
} from "./marketplace.js";
export {
  isPermission,
  isProjectPermission,
  isUserRole,
  PERMISSIONS,
  PROJECT_PERMISSIONS,
  USER_ASSIGNABLE_PERMISSIONS,
  USER_ROLES,
} from "./permissions.js";
export type {
  Domain,
  DomainDnsInstructions,
  DomainDnsRecord,
  DomainStatus,
  DomainStatusResponse,
  SslStatus,
} from "./domain.js";
export type { LogContext, Logger, LoggerOptions, LogLevel } from "./logger.js";
export type {
  MarketplaceCategory,
  MarketplaceEnvSpec,
  MarketplacePortSpec,
  MarketplaceTemplate,
  MarketplaceTemplateSummary,
  ProjectKind,
} from "./marketplace.js";
export type {
  Permission,
  ProjectPermission,
  UserAssignablePermission,
  UserRole,
} from "./permissions.js";
