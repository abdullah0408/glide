import type { DeploymentStatus } from "@glide/shared";

export type ProjectRecord = {
  id: string;
  name: string;
  repositoryUrl: string;
  rootDirectory: string;
  buildCommand: string;
  startCommand: string;
  environmentVariables: string;
  port: number;
  domain: string;
  createdAt: Date;
  updatedAt: Date;
};

export type DeploymentRecord = {
  id: string;
  projectId: string;
  triggeredByUserId: string | null;
  status: DeploymentStatus;
  commitSha: string | null;
  imageTag: string | null;
  containerName: string | null;
  hostPort: number | null;
  logs: string;
  error: string | null;
  createdAt: Date;
  updatedAt: Date;
  finishedAt: Date | null;
};

export type CreateProjectInput = {
  name: string;
  repositoryUrl: string;
  rootDirectory: string;
  buildCommand: string;
  startCommand: string;
  environmentVariables: string;
  port: number;
  domain: string;
};

export type UpdateProjectInput = Partial<CreateProjectInput>;

export type DeploymentPatch = Partial<
  Pick<
    DeploymentRecord,
    | "status"
    | "commitSha"
    | "imageTag"
    | "containerName"
    | "hostPort"
    | "logs"
    | "error"
  >
> & {
  finishedAt?: Date | null;
};
