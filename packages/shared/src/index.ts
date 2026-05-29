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
  status: DeploymentStatus;
  commitSha: string | null;
  imageTag: string | null;
  containerName: string | null;
  hostPort: number | null;
  url: string | null;
  logs: string;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
};

export type ProjectDeploymentSummary = Pick<
  Deployment,
  | "id"
  | "status"
  | "commitSha"
  | "imageTag"
  | "containerName"
  | "hostPort"
  | "url"
  | "error"
  | "createdAt"
  | "updatedAt"
  | "finishedAt"
>;

export type Project = {
  id: string;
  name: string;
  repositoryUrl: string;
  rootDirectory: string;
  buildCommand: string;
  startCommand: string;
  environmentVariables: string;
  port: number;
  domain: string;
  url: string;
  latestDeployment: ProjectDeploymentSummary | null;
  createdAt: string;
  updatedAt: string;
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
  isPermission,
  isUserRole,
  PERMISSIONS,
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
  Permission,
  UserAssignablePermission,
  UserRole,
} from "./permissions.js";
