export type DashboardDomainSettings = {
  dashboardDomain: string | null;
  wildcardDomains: string[];
  wildcardChecks: Record<string, string[]>;
};

export type UpdateDashboardDomainSettingsInput = {
  dashboardDomain: string | null;
  wildcardDomains: string[];
};
