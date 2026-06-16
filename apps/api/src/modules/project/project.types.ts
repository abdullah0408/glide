import type { DeploymentStatus, ProjectKind } from "@glide/shared";

export type BuildStrategy =
  | "auto"
  | "dockerfile"
  | "compose-service"
  | "nixpacks"
  | "buildpack";

export type ReleaseGroupStatus =
  | "queued"
  | "building"
  | "deploying"
  | "partially_healthy"
  | "healthy"
  | "partial_failed"
  | "failed"
  | "active"
  | "superseded"
  | "discarded";

export type ServiceReleaseStatus =
  | "queued"
  | "building"
  | "build_failed"
  | "deploying"
  | "health_checking"
  | "healthy"
  | "failed"
  | "running"
  | "stopped";

export type RouteKind = "primary" | "custom" | "preview" | "dashboard";

export type RouteTargetType = "service_release" | "static_response";

export type MarketplaceResourceKind =
  | "postgres"
  | "mysql"
  | "redis"
  | "mongo"
  | "minio"
  | "custom";

export type BackupProvider = "local" | "s3" | "r2" | "google_drive";

export type ProjectEnvironmentRecord = {
  id: string;
  projectId: string;
  name: string;
  slug: string;
  environmentVariables: string;
  releaseRetentionCount: number;
  imageRetentionCount: number;
  logRetentionDays: number;
  createdAt: Date;
  updatedAt: Date;
};

export type ProjectServiceRecord = {
  id: string;
  projectId: string;
  name: string;
  slug: string;
  repositoryUrl: string;
  gitRef: string;
  rootDirectory: string;
  buildStrategy: BuildStrategy;
  dockerfilePath: string | null;
  composeServiceName: string | null;
  port: number | null;
  healthCheckPath: string | null;
  requiredForPromotion: boolean;
  isPublic: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type CreateProjectServiceInput = {
  projectId: string;
  name: string;
  slug: string;
  repositoryUrl: string;
  gitRef: string;
  rootDirectory: string;
  buildStrategy: BuildStrategy;
  dockerfilePath: string | null;
  composeServiceName: string | null;
  port: number | null;
  healthCheckPath: string | null;
  requiredForPromotion: boolean;
  isPublic: boolean;
};

export type CreateProjectEnvironmentInput = {
  projectId: string;
  name: string;
  slug: string;
  environmentVariables: string;
  releaseRetentionCount: number;
  imageRetentionCount: number;
  logRetentionDays: number;
};

export type UpdateProjectEnvironmentInput = Partial<{
  name: string;
  environmentVariables: string;
  releaseRetentionCount: number;
  imageRetentionCount: number;
  logRetentionDays: number;
}>;

export type CreateServiceInput = Omit<CreateProjectServiceInput, "projectId">;

export type UpdateProjectServiceInput = Partial<{
  name: string;
  repositoryUrl: string;
  gitRef: string;
  rootDirectory: string;
  buildStrategy: BuildStrategy;
  dockerfilePath: string | null;
  composeServiceName: string | null;
  port: number | null;
  healthCheckPath: string | null;
  requiredForPromotion: boolean;
  isPublic: boolean;
}>;

export type ReleaseGroupRecord = {
  id: string;
  projectId: string;
  environmentId: string;
  status: ReleaseGroupStatus;
  triggeredByUserId: string | null;
  commitSelection: string;
  environmentSnapshot: string;
  manualPromotionWarningAcceptedAt: Date | null;
  activatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type ServiceReleaseRecord = {
  id: string;
  releaseGroupId: string;
  projectServiceId: string;
  status: ServiceReleaseStatus;
  imageTag: string | null;
  commitSha: string | null;
  swarmServiceName: string | null;
  runtimeHost: string | null;
  runtimePort: number | null;
  previewDomain: string | null;
  logs: string;
  logsPrunedAt: Date | null;
  error: string | null;
  createdAt: Date;
  updatedAt: Date;
  finishedAt: Date | null;
};

export type ServiceReleaseWithServiceRecord = ServiceReleaseRecord & {
  serviceName: string;
  serviceSlug: string;
  requiredForPromotion: boolean;
  isPublic: boolean;
};

export type ReleaseGroupWithServiceReleasesRecord = ReleaseGroupRecord & {
  serviceReleases: ServiceReleaseWithServiceRecord[];
};

export type RouteRecord = {
  id: string;
  projectId: string | null;
  environmentId: string | null;
  projectServiceId: string | null;
  serviceReleaseId: string | null;
  hostname: string;
  kind: RouteKind;
  targetType: RouteTargetType;
  targetHost: string | null;
  targetPort: number | null;
  staticResponse: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type MarketplaceResourceRecord = {
  id: string;
  projectId: string;
  environmentId: string;
  kind: MarketplaceResourceKind;
  name: string;
  status: string;
  internalHost: string | null;
  internalPort: number | null;
  config: string;
  backupEnabled: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type BackupTargetRecord = {
  id: string;
  provider: BackupProvider;
  name: string;
  config: string;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type BackupPolicyRecord = {
  id: string;
  resourceId: string;
  targetId: string | null;
  schedule: string;
  timezone: string;
  retentionCount: number;
  retentionDays: number;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type BackupRunRecord = {
  id: string;
  policyId: string;
  status: string;
  storagePath: string | null;
  sizeBytes: string | number | null;
  checksum: string | null;
  error: string | null;
  startedAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
};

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
  domain: string | null;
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
  logsPrunedAt: Date | null;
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
  domain: string | null;
  defaultBuildServerId: string | null;
  defaultDeployServerId: string | null;
};

export type CreateComposeProjectInput = {
  kind: "compose";
  name: string;
  domain: string | null;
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
