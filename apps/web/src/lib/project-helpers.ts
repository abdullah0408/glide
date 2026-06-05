import type {
  Deployment,
  DeploymentStatus,
  Domain,
  Project,
} from "@glide/shared";

import { ApiError, apiFetch } from "@/lib/api";

export const POLL_INTERVAL_MS = 5000;

export type DeploymentWithProject = Deployment & {
  projectName: string;
  projectDomain: string | null;
  projectUrl: string | null;
};

export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    return error.message;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return fallback;
}

export async function fetchDeploymentsForProjects(
  projects: Project[],
): Promise<DeploymentWithProject[]> {
  const groups = await Promise.all(
    projects.map(async (project) => {
      const deployments = await apiFetch<Deployment[]>(
        `/projects/${project.id}/deployments`,
      ).catch(() => []);

      return deployments.map((deployment) => ({
        ...deployment,
        projectName: project.name,
        projectDomain: project.domain,
        projectUrl: project.url,
      }));
    }),
  );

  return groups
    .flat()
    .sort((a, b) => timestamp(b.createdAt) - timestamp(a.createdAt));
}

export function runtimeUrl(hostPort: number | null): string | null {
  if (!hostPort) {
    return null;
  }

  if (typeof window === "undefined") {
    return `http://localhost:${hostPort}`;
  }

  return `http://${window.location.hostname}:${hostPort}`;
}

export function projectUrl(project: Project): string | null {
  return runtimeUrl(project.latestDeployment?.hostPort ?? null) ?? project.url;
}

export function deploymentUrl(deployment: Deployment): string | null {
  return runtimeUrl(deployment.hostPort) ?? deployment.url;
}

export function shortSha(value: string | null): string {
  return value ? value.slice(0, 7) : "pending";
}

export function shortId(value: string): string {
  return value.length > 16 ? `${value.slice(0, 16)}...` : value;
}

export function formatDateTime(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatRelativeTime(value: string): string {
  const then = timestamp(value);
  const deltaSeconds = Math.max(0, Math.floor((Date.now() - then) / 1000));

  if (deltaSeconds < 60) {
    return "just now";
  }

  const deltaMinutes = Math.floor(deltaSeconds / 60);
  if (deltaMinutes < 60) {
    return `${deltaMinutes}m ago`;
  }

  const deltaHours = Math.floor(deltaMinutes / 60);
  if (deltaHours < 24) {
    return `${deltaHours}h ago`;
  }

  const deltaDays = Math.floor(deltaHours / 24);
  return `${deltaDays}d ago`;
}

export function activeDeploymentCount(projects: Project[]): number {
  return projects
    .filter((project) => project.latestDeployment?.status === "running")
    .length;
}

export function buildingDeploymentCount(projects: Project[]): number {
  return projects.filter((project) =>
    isProgressStatus(project.latestDeployment?.status),
  ).length;
}

export function failedDeploymentCount(projects: Project[]): number {
  return projects
    .filter((project) => project.latestDeployment?.status === "failed")
    .length;
}

export function activeDomainCount(domains: Domain[]): number {
  return domains.filter((domain) => domain.status === "active").length;
}

export function isProgressStatus(status: DeploymentStatus | undefined): boolean {
  return (
    status === "queued" ||
    status === "cloning" ||
    status === "building" ||
    status === "deploying"
  );
}

function timestamp(value: string): number {
  const date = new Date(value);
  const time = date.getTime();
  return Number.isNaN(time) ? 0 : time;
}
