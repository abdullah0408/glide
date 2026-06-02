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
  defaultBuildServerId: string | null;
  defaultBuildServerName: string | null;
  defaultDeployServerId: string | null;
  defaultDeployServerName: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type DeploymentRecord = {
  id: string;
  projectId: string;
  triggeredByUserId: string | null;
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
  defaultBuildServerId: string | null;
  defaultDeployServerId: string | null;
};

export type CreateComposeProjectInput = {
  kind: "compose";
  name: string;
  domain: string;
  environmentVariables: string;
  composeFile: string;
  templateSlug: string | null;
  port: number;
  defaultBuildServerId: string | null;
  defaultDeployServerId: string | null;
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
  defaultBuildServerId: string | null;
  defaultDeployServerId: string | null;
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
    | "runtimeHost"
    | "runtimePort"
    | "resolvedCompose"
    | "logs"
    | "error"
    | "cancellationRequestedAt"
  >
> & {
  finishedAt?: Date | null;
};
