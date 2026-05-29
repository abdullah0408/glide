import type { DeploymentStatus, ProjectKind } from "@glide/shared";

export type ProjectRecord = {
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
  domain: string;
  webhookSecret: string;
  composeFile: string;
  templateSlug: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type DeploymentRecord = {
  id: string;
  projectId: string;
  triggeredByUserId: string | null;
  gitRef: string | null;
  rollbackFromDeploymentId: string | null;
  status: DeploymentStatus;
  commitSha: string | null;
  imageTag: string | null;
  containerName: string | null;
  hostPort: number | null;
  hostPorts: number[];
  resolvedCompose: string;
  logs: string;
  error: string | null;
  cancellationRequestedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  finishedAt: Date | null;
};

export type CreateGitProjectInput = {
  kind: "git";
  name: string;
  repositoryUrl: string;
  branch: string;
  rootDirectory: string;
  buildCommand: string;
  startCommand: string;
  environmentVariables: string;
  port: number;
  domain: string;
};

export type CreateComposeProjectInput = {
  kind: "compose";
  name: string;
  domain: string;
  environmentVariables: string;
  composeFile: string;
  templateSlug: string | null;
  port: number;
};

export type CreateProjectInput =
  | CreateGitProjectInput
  | CreateComposeProjectInput;

export type UpdateProjectInput = Partial<{
  name: string;
  repositoryUrl: string;
  branch: string;
  rootDirectory: string;
  buildCommand: string;
  startCommand: string;
  environmentVariables: string;
  port: number;
  domain: string;
  composeFile: string;
}>;

export type DeploymentPatch = Partial<
  Pick<
    DeploymentRecord,
    | "status"
    | "commitSha"
    | "imageTag"
    | "containerName"
    | "hostPort"
    | "hostPorts"
    | "resolvedCompose"
    | "logs"
    | "error"
    | "cancellationRequestedAt"
  >
> & {
  finishedAt?: Date | null;
};
