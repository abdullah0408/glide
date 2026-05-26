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

export { createLogger } from "./logger.js";
export { DOMAIN_STATUSES, SSL_STATUSES } from "./domain.js";
export type {
  Domain,
  DomainDnsInstructions,
  DomainDnsRecord,
  DomainStatus,
  DomainStatusResponse,
  SslStatus,
} from "./domain.js";
export type { LogContext, Logger, LoggerOptions, LogLevel } from "./logger.js";
