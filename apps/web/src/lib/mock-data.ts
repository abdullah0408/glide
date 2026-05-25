import type { DeploymentStatus, Domain, Project } from "@glide/shared";

export type DeploymentRow = {
  id: string;
  projectName: string;
  branch: string;
  commitSha: string;
  status: DeploymentStatus;
  updatedAt: string;
};

export type DomainSummary = Pick<
  Domain,
  "id" | "domain" | "status" | "sslStatus" | "projectName"
>;

export type ProjectSummary = Pick<Project, "id" | "name"> & {
  repository: string;
  branch: string;
  domain: string;
  status: DeploymentStatus;
  updatedAt: string;
};

export const mockProjects: ProjectSummary[] = [
  {
    id: "p_01",
    name: "api-gateway",
    repository: "acme/api-gateway",
    branch: "main",
    domain: "api.glide.app",
    status: "running",
    updatedAt: "2m ago",
  },
  {
    id: "p_02",
    name: "frontend-web",
    repository: "acme/frontend-web",
    branch: "feat/onboarding",
    domain: "app.glide.app",
    status: "building",
    updatedAt: "15m ago",
  },
  {
    id: "p_03",
    name: "auth-service",
    repository: "acme/auth-service",
    branch: "main",
    domain: "auth.glide.app",
    status: "failed",
    updatedAt: "1h ago",
  },
  {
    id: "p_04",
    name: "billing-worker",
    repository: "acme/billing-worker",
    branch: "chore/upgrade-pg",
    domain: "billing.glide.app",
    status: "running",
    updatedAt: "3h ago",
  },
  {
    id: "p_05",
    name: "marketing-site",
    repository: "acme/marketing-site",
    branch: "main",
    domain: "glide.app",
    status: "queued",
    updatedAt: "just now",
  },
];

export const mockDeployments: DeploymentRow[] = [
  {
    id: "d_01",
    projectName: "api-gateway",
    branch: "main",
    commitSha: "a1b2c3d",
    status: "running",
    updatedAt: "2m ago",
  },
  {
    id: "d_02",
    projectName: "frontend-web",
    branch: "feat/onboarding",
    commitSha: "f4e5d6c",
    status: "building",
    updatedAt: "15m ago",
  },
  {
    id: "d_03",
    projectName: "auth-service",
    branch: "main",
    commitSha: "9876abc",
    status: "failed",
    updatedAt: "1h ago",
  },
  {
    id: "d_04",
    projectName: "billing-worker",
    branch: "chore/upgrade-pg",
    commitSha: "1d2e3f4",
    status: "running",
    updatedAt: "3h ago",
  },
  {
    id: "d_05",
    projectName: "marketing-site",
    branch: "main",
    commitSha: "8a7b6c5",
    status: "queued",
    updatedAt: "just now",
  },
  {
    id: "d_06",
    projectName: "api-gateway",
    branch: "main",
    commitSha: "00ff112",
    status: "running",
    updatedAt: "yesterday",
  },
  {
    id: "d_07",
    projectName: "auth-service",
    branch: "main",
    commitSha: "5544abc",
    status: "stopped",
    updatedAt: "yesterday",
  },
];

export const mockDomains: DomainSummary[] = [
  {
    id: "dm_01",
    domain: "api.glide.app",
    status: "active",
    sslStatus: "active",
    projectName: "api-gateway",
  },
  {
    id: "dm_02",
    domain: "app.glide.app",
    status: "active",
    sslStatus: "active",
    projectName: "frontend-web",
  },
  {
    id: "dm_03",
    domain: "auth.glide.app",
    status: "generating_ssl",
    sslStatus: "requesting",
    projectName: "auth-service",
  },
  {
    id: "dm_04",
    domain: "billing.glide.app",
    status: "validating_dns",
    sslStatus: "pending",
    projectName: "billing-worker",
  },
  {
    id: "dm_05",
    domain: "preview.glide.app",
    status: "domain_not_found",
    sslStatus: "failed",
    projectName: null,
  },
];
