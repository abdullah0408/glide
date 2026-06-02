export type DashboardDomainSettings = {
  dashboardDomain: string | null;
  wildcardDomains: string[];
  wildcardChecks: Record<string, string[]>;
};

export type UpdateDashboardDomainSettingsInput = {
  dashboardDomain: string | null;
  wildcardDomains: string[];
};

export type DeploymentSettingsRecord = {
  defaultBuildServerId: string | null;
  defaultDeployServerId: string | null;
  registryHost: string;
  registryNamespace: string;
  registryUsername: string;
  registryPassword: string;
  workerImage: string;
};

export type DeploymentSettingsResponse = Omit<
  DeploymentSettingsRecord,
  "registryPassword"
> & {
  registryPasswordSet: boolean;
};

export type UpdateDeploymentSettingsInput = {
  defaultBuildServerId: string | null;
  defaultDeployServerId: string | null;
  registryHost: string;
  registryNamespace: string;
  registryUsername: string;
  registryPassword?: string | null;
  workerImage: string;
};
