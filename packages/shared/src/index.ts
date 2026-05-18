export const DEPLOYMENT_STATUSES = [
  "queued",
  "cloning",
  "building",
  "deploying",
  "running",
  "failed",
  "stopped"
] as const;

export type DeploymentStatus = (typeof DEPLOYMENT_STATUSES)[number];

export type Project = {
  id: string;
  name: string;
  repositoryUrl: string;
  domain?: string;
  createdAt: string;
};

export type Deployment = {
  id: string;
  projectId: string;
  status: DeploymentStatus;
  commitSha: string;
  createdAt: string;
  finishedAt?: string;
};

export { createLogger } from "./logger.js";
export { DOMAIN_STATUSES, SSL_STATUSES } from "./domain.js";
export type {
  Domain,
  DomainStatus,
  DomainStatusResponse,
  SslStatus,
} from "./domain.js";
export type { LogContext, Logger, LoggerOptions, LogLevel } from "./logger.js";
