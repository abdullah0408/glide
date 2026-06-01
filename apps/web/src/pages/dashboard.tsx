import type { Domain, Permission, Project, UserRole } from "@glide/shared";
import {
  ArrowUpRight,
  CaretRight,
  CheckCircle,
  CircleNotch,
  Cloud,
  FolderSimple,
  GitBranch,
  GitCommit,
  Globe,
  PlusCircle,
  Pulse,
  ShieldCheck,
  Storefront,
  Terminal,
  Warning,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";

import { DeploymentStatusBadge } from "@/components/ui/deployment-status-badge";
import { DomainStatusPill } from "@/components/ui/domain-status-pill";
import { MetricCard } from "@/components/ui/metric-card";
import { PageHeading } from "@/components/ui/page-heading";
import { Th } from "@/components/ui/table-header";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { cn } from "@/lib/utils";
import {
  activeDeploymentCount,
  activeDomainCount,
  buildingDeploymentCount,
  errorMessage,
  failedDeploymentCount,
  fetchDeploymentsForProjects,
  formatRelativeTime,
  POLL_INTERVAL_MS,
  shortSha,
  type DeploymentWithProject,
} from "@/lib/project-helpers";

type Health = {
  service: string;
  status: string;
};

type ManagedUser = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
  updatedAt: string;
};

type RecentIssue = {
  id: string;
  source: string;
  severity: "error" | "warning";
  message: string;
  time: string;
};

type ActivityItem = {
  id: string;
  icon: PhosphorIcon;
  title: string;
  detail: string;
  time: string;
  timestamp: string;
  to: string;
  tone?: "positive" | "negative" | "warning";
};

const quickActions: {
  label: string;
  icon: PhosphorIcon;
  to: string;
  permission?: Permission;
}[] = [
  {
    label: "Create new project",
    icon: PlusCircle,
    to: "/projects",
    permission: "projects:create",
  },
  { label: "Install marketplace", icon: Storefront, to: "/marketplace" },
  {
    label: "Add domain",
    icon: Globe,
    to: "/domains",
    permission: "domains:create",
  },
  { label: "View logs", icon: Terminal, to: "/logs", permission: "logs:view" },
  { label: "System health", icon: Pulse, to: "/dashboard" },
];

export function DashboardPage() {
  const { hasPermission } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [domains, setDomains] = useState<Domain[]>([]);
  const [deployments, setDeployments] = useState<DeploymentWithProject[]>([]);
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadData = useCallback(async () => {
    try {
      const canViewProjects = hasPermission("projects:view");
      const canViewDomains = hasPermission("domains:view");
      const canViewLogs = hasPermission("logs:view");
      const canViewUsers = hasPermission("users:view");
      const [nextProjects, nextDomains, nextUsers, nextHealth] = await Promise.all([
        canViewProjects
          ? apiFetch<Project[]>("/projects")
          : Promise.resolve([]),
        canViewDomains ? apiFetch<Domain[]>("/domains") : Promise.resolve([]),
        canViewUsers ? apiFetch<ManagedUser[]>("/users") : Promise.resolve([]),
        apiFetch<Health>("/health").catch(() => null),
      ]);

      const nextDeployments = canViewLogs
        ? await fetchDeploymentsForProjects(nextProjects)
        : [];

      setProjects(nextProjects);
      setDomains(nextDomains);
      setDeployments(nextDeployments);
      setUsers(nextUsers);
      setHealth(nextHealth);
      setError(null);
    } catch (err) {
      setError(errorMessage(err, "Unable to load dashboard data."));
    } finally {
      setIsLoading(false);
    }
  }, [hasPermission]);

  useEffect(() => {
    void loadData();
    const intervalId = window.setInterval(
      () => void loadData(),
      POLL_INTERVAL_MS,
    );
    return () => window.clearInterval(intervalId);
  }, [loadData]);

  const stats = useMemo(
    () => ({
      running: activeDeploymentCount(projects),
      building: buildingDeploymentCount(projects),
      failed: failedDeploymentCount(projects),
      projects: projects.length,
      domains: domains.length,
      sslActive: activeDomainCount(domains),
    }),
    [domains, projects],
  );

  const recentIssues = useMemo(
    () => buildRecentIssues(deployments, domains).slice(0, 5),
    [deployments, domains],
  );
  const activityItems = useMemo(
    () => buildActivityFeed({ deployments, domains, projects, users }).slice(0, 8),
    [deployments, domains, projects, users],
  );

  return (
    <>
      <PageHeading
        eyebrow="Overview"
        title="Deployment console"
        description="A live view of the projects, containers, domains, and deployment logs Glide is orchestrating."
        {...(health ? { endpoint: `${health.service}:${health.status}` } : {})}
      />

      {error ? (
        <section className="flex items-start gap-3 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-destructive">
          <Warning size={15} className="mt-0.5 shrink-0" />
          <p className="text-sm">{error}</p>
        </section>
      ) : null}

      <section className="flex flex-wrap items-center gap-3">
        {quickActions
          .filter((item) => !item.permission || hasPermission(item.permission))
          .map(({ label, icon: Icon, to }) => (
            <Link
              key={label}
              to={to}
              className="flex items-center gap-2 rounded-md border border-border bg-background px-4 py-2 text-xs text-foreground transition-colors hover:bg-secondary"
            >
              <Icon size={14} className="text-muted-foreground" />
              {label}
            </Link>
          ))}
      </section>

      <section className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        <MetricCard
          label="Running deployments"
          value={stats.running}
          hint="Current live projects"
          accent="positive"
          icon={Cloud}
        />
        <MetricCard
          label="Building"
          value={stats.building}
          hint="Queued or in progress"
          accent="info"
          icon={CircleNotch}
          spinning={stats.building > 0}
        />
        <MetricCard
          label="Failed deployments"
          value={stats.failed}
          hint="Needs attention"
          accent={stats.failed > 0 ? "negative" : "neutral"}
          icon={Warning}
        />
        <MetricCard
          label="Projects"
          value={stats.projects}
          hint={isLoading ? "Loading" : "Tracked repositories"}
          icon={FolderSimple}
        />
        <MetricCard
          label="Domains"
          value={stats.domains}
          hint={`${stats.sslActive} active SSL`}
          icon={Globe}
        />
        <MetricCard
          label="API"
          value={health?.status === "ok" ? "OK" : "Check"}
          hint={health?.service ?? "Health endpoint"}
          accent={health?.status === "ok" ? "positive" : "neutral"}
          icon={CheckCircle}
        />
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <RecentDeployments rows={deployments.slice(0, 6)} />
        </div>
        <div className="flex flex-col gap-6">
          <ActivityFeed rows={activityItems} />
          <SystemStatus
            health={health}
            projects={projects.length}
            deployments={deployments.length}
            domains={domains.length}
          />
          <RecentIssues rows={recentIssues} />
        </div>
      </div>

      <DomainsPreview domains={domains.slice(0, 5)} />
    </>
  );
}

function ActivityFeed({ rows }: { rows: ActivityItem[] }) {
  return (
    <section className="flex flex-col overflow-hidden rounded-md border border-border bg-background">
      <header className="flex items-center gap-2 border-b border-border px-4 py-3">
        <Pulse size={14} className="text-muted-foreground" />
        <h2 className="text-xs font-semibold text-foreground">Activity feed</h2>
      </header>

      {rows.length === 0 ? (
        <EmptyState message="No activity yet." />
      ) : (
        <ul className="flex flex-col">
          {rows.map((row) => (
            <ActivityEntry key={row.id} row={row} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ActivityEntry({ row }: { row: ActivityItem }) {
  const Icon = row.icon;
  const toneClass =
    row.tone === "positive"
      ? "bg-chart-2/10 text-chart-2"
      : row.tone === "negative"
        ? "bg-destructive/10 text-destructive"
        : row.tone === "warning"
          ? "bg-yellow-500/10 text-yellow-500"
          : "bg-secondary text-muted-foreground";

  return (
    <li className="border-b border-border last:border-b-0">
      <Link
        to={row.to}
        className="grid grid-cols-[auto_1fr_auto] gap-3 px-4 py-3 transition-colors hover:bg-secondary/40"
      >
        <span
          className={cn(
            "mt-0.5 flex size-7 items-center justify-center rounded-md",
            toneClass,
          )}
        >
          <Icon size={14} />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-xs font-medium text-foreground">
            {row.title}
          </span>
          <span className="mt-0.5 block truncate font-mono text-[11px] text-muted-foreground">
            {row.detail}
          </span>
        </span>
        <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
          {row.time}
        </span>
      </Link>
    </li>
  );
}

function RecentDeployments({ rows }: { rows: DeploymentWithProject[] }) {
  return (
    <section className="flex flex-col overflow-hidden rounded-md border border-border bg-background">
      <header className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <GitBranch size={16} className="text-muted-foreground" />
          <h2 className="text-xs font-semibold text-foreground">
            Recent deployments
          </h2>
        </div>
        <Link
          to="/deployments"
          className="flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          View all
          <CaretRight size={12} />
        </Link>
      </header>

      {rows.length === 0 ? (
        <EmptyState message="No deployments yet." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-border">
                <Th>Project</Th>
                <Th>Commit</Th>
                <Th>Status</Th>
                <Th align="right">Updated</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.id}
                  className="group h-11 border-b border-border transition-colors last:border-b-0 hover:bg-secondary/40"
                >
                  <td className="px-4 py-2">
                    <Link
                      to={`/projects/${row.projectId}`}
                      className="text-sm font-medium text-foreground hover:underline"
                    >
                      {row.projectName}
                    </Link>
                  </td>
                  <td className="px-4 py-2">
                    <span className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground">
                      <GitCommit size={12} />
                      {shortSha(row.commitSha)}
                    </span>
                  </td>
                  <td className="px-4 py-2">
                    <DeploymentStatusBadge status={row.status} />
                  </td>
                  <td className="px-4 py-2 text-right">
                    <span className="font-mono text-xs text-muted-foreground">
                      {formatRelativeTime(row.updatedAt)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function SystemStatus({
  health,
  projects,
  deployments,
  domains,
}: {
  health: Health | null;
  projects: number;
  deployments: number;
  domains: number;
}) {
  return (
    <section className="flex flex-col gap-4 rounded-md border border-border bg-background p-4">
      <header className="flex items-center gap-2">
        <Pulse size={16} className="text-muted-foreground" />
        <h2 className="text-xs font-semibold text-foreground">System status</h2>
      </header>

      <ul className="flex flex-col gap-3">
        <StatusRow
          label="API process"
          detail={health?.status ?? "unknown"}
          healthy={health?.status === "ok"}
          warning={!health}
        />
        <StatusRow label="Projects API" detail={`${projects} projects`} healthy />
        <StatusRow
          label="Deployment history"
          detail={`${deployments} entries`}
          healthy
        />
        <StatusRow label="Domain records" detail={`${domains} domains`} healthy />
      </ul>
    </section>
  );
}

function StatusRow({
  label,
  detail,
  healthy,
  warning,
}: {
  label: string;
  detail: string;
  healthy?: boolean;
  warning?: boolean;
}) {
  const dot = healthy
    ? "bg-chart-2"
    : warning
      ? "bg-yellow-500"
      : "bg-destructive";
  const detailColor = warning ? "text-yellow-500" : "text-muted-foreground";

  return (
    <li className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <span className={cn("h-2 w-2 rounded-full", dot)} />
        <span className="text-xs text-foreground">{label}</span>
      </div>
      <span className={cn("font-mono text-[11px]", detailColor)}>{detail}</span>
    </li>
  );
}

function RecentIssues({ rows }: { rows: RecentIssue[] }) {
  return (
    <section className="flex flex-col overflow-hidden rounded-md border border-border bg-background">
      <header className="flex items-center gap-2 border-b border-border px-4 py-3">
        <Warning size={14} className="text-destructive" />
        <h2 className="text-xs font-semibold text-foreground">Recent issues</h2>
      </header>

      {rows.length === 0 ? (
        <EmptyState message="No failed deployments or domain errors." />
      ) : (
        <ul className="flex flex-col">
          {rows.map((row) => (
            <IssueEntry key={row.id} row={row} />
          ))}
        </ul>
      )}
    </section>
  );
}

function IssueEntry({ row }: { row: RecentIssue }) {
  const sourceColor =
    row.severity === "error" ? "text-destructive" : "text-yellow-500";

  return (
    <li className="flex flex-col gap-1.5 border-b border-border px-4 py-3 transition-colors last:border-b-0 hover:bg-secondary/40">
      <div className="flex items-center justify-between gap-3">
        <span className={cn("truncate text-xs font-medium", sourceColor)}>
          {row.source}
        </span>
        <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
          {row.time}
        </span>
      </div>
      <p className="truncate font-mono text-[11px] text-muted-foreground">
        {row.message}
      </p>
    </li>
  );
}

function DomainsPreview({ domains }: { domains: Domain[] }) {
  return (
    <section className="flex flex-col overflow-hidden rounded-md border border-border bg-background">
      <header className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <Globe size={16} className="text-muted-foreground" />
          <h2 className="text-xs font-semibold text-foreground">Domains</h2>
        </div>
        <Link
          to="/domains"
          className="flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          Manage
          <ArrowUpRight size={12} />
        </Link>
      </header>

      {domains.length === 0 ? (
        <EmptyState message="No custom domains yet." />
      ) : (
        <ul className="flex flex-col">
          {domains.map((domain) => (
            <li
              key={domain.id}
              className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-6 border-b border-border px-4 py-3 transition-colors last:border-b-0 hover:bg-secondary/40"
            >
              <div className="flex min-w-0 flex-col">
                <span className="truncate font-mono text-sm text-foreground">
                  {domain.domain}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {domain.projectName ?? "Unassigned"}
                </span>
              </div>

              <DomainStatusPill status={domain.status} />

              <div className="flex items-center gap-1.5">
                <ShieldCheck
                  size={12}
                  weight={domain.sslStatus === "active" ? "fill" : "regular"}
                  className={cn(
                    domain.sslStatus === "active"
                      ? "text-chart-2"
                      : "text-muted-foreground",
                  )}
                />
                <span className="font-mono text-[11px] text-muted-foreground">
                  {domain.sslStatus}
                </span>
              </div>

              <CaretRight size={14} className="text-muted-foreground" />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="flex min-h-32 items-center justify-center px-4 py-8 text-center text-sm text-muted-foreground">
      {message}
    </div>
  );
}

function buildRecentIssues(
  deployments: DeploymentWithProject[],
  domains: Domain[],
): RecentIssue[] {
  const failedDeployments = deployments
    .filter((deployment) => deployment.status === "failed")
    .map((deployment) => ({
      id: deployment.id,
      source: deployment.projectName,
      severity: "error" as const,
      message: deployment.error ?? "Deployment failed",
      time: formatRelativeTime(deployment.updatedAt),
    }));

  const domainIssues = domains
    .filter((domain) => domain.lastError)
    .map((domain) => ({
      id: domain.id,
      source: domain.domain,
      severity: domain.status === "failed" ? ("error" as const) : ("warning" as const),
      message: domain.lastError ?? "Domain needs attention",
      time: formatRelativeTime(domain.updatedAt),
    }));

  return [...failedDeployments, ...domainIssues];
}

function buildActivityFeed({
  deployments,
  domains,
  projects,
  users,
}: {
  deployments: DeploymentWithProject[];
  domains: Domain[];
  projects: Project[];
  users: ManagedUser[];
}): ActivityItem[] {
  const projectCreated = projects.map((project) => ({
    id: `project:${project.id}`,
    icon: FolderSimple,
    title: "Project created",
    detail: project.name,
    time: formatRelativeTime(project.createdAt),
    timestamp: project.createdAt,
    to: `/projects/${project.id}`,
  }));
  const marketplaceInstalled = projects
    .filter((project) => project.templateSlug)
    .map((project) => ({
      id: `marketplace:${project.id}`,
      icon: Storefront,
      title: "Marketplace app installed",
      detail: `${project.templateSlug} / ${project.name}`,
      time: formatRelativeTime(project.createdAt),
      timestamp: project.createdAt,
      to: `/projects/${project.id}`,
      tone: "positive" as const,
    }));
  const deploymentEvents = deployments
    .filter((deployment) =>
      ["running", "failed", "stopped"].includes(deployment.status),
    )
    .map((deployment) => ({
      id: `deployment:${deployment.id}:${deployment.status}`,
      icon: deployment.status === "failed" ? Warning : Cloud,
      title:
        deployment.status === "running"
          ? "Deployment succeeded"
          : deployment.status === "failed"
            ? "Deployment failed"
            : "Deployment stopped",
      detail: deployment.projectName,
      time: formatRelativeTime(deployment.updatedAt),
      timestamp: deployment.updatedAt,
      to: `/projects/${deployment.projectId}`,
      tone:
        deployment.status === "running"
          ? ("positive" as const)
          : deployment.status === "failed"
            ? ("negative" as const)
            : ("warning" as const),
    }));
  const domainEvents = domains
    .filter((domain) => domain.status === "active")
    .map((domain) => ({
      id: `domain:${domain.id}`,
      icon: Globe,
      title: "Domain activated",
      detail: domain.domain,
      time: formatRelativeTime(domain.updatedAt),
      timestamp: domain.updatedAt,
      to: "/domains",
      tone: "positive" as const,
    }));
  const userEvents = users.map((user) => ({
    id: `user:${user.id}`,
    icon: ShieldCheck,
    title: "User created",
    detail: `${user.name} / ${user.role}`,
    time: formatRelativeTime(user.createdAt),
    timestamp: user.createdAt,
    to: "/settings",
  }));

  return [
    ...projectCreated,
    ...marketplaceInstalled,
    ...deploymentEvents,
    ...domainEvents,
    ...userEvents,
  ].sort(
    (left, right) =>
      new Date(right.timestamp).getTime() - new Date(left.timestamp).getTime(),
  );
}
