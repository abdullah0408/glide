import {
  ArrowUpRight,
  CaretRight,
  Cloud,
  CircleNotch,
  Database,
  FolderSimple,
  GitBranch,
  GitCommit,
  Globe,
  PlusCircle,
  ShieldCheck,
  Storefront,
  Terminal,
  Warning,
  Pulse,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";
import { Link } from "react-router";
import { useMemo } from "react";

import { CpuCard } from "@/components/ui/cpu-card";
import { DeploymentStatusBadge } from "@/components/ui/deployment-status-badge";
import { DomainStatusPill } from "@/components/ui/domain-status-pill";
import { MetricCard } from "@/components/ui/metric-card";
import { PageHeading } from "@/components/ui/page-heading";
import { Th } from "@/components/ui/table-header";
import {
  mockDeployments,
  mockDomains,
  mockProjects,
  type DeploymentRow,
  type DomainSummary,
} from "@/lib/mock-data";
import { cn } from "@/lib/utils";

const quickActions: { label: string; icon: PhosphorIcon; to: string }[] = [
  { label: "Create new project", icon: PlusCircle, to: "/projects" },
  { label: "Install marketplace", icon: Storefront, to: "/projects" },
  { label: "Add domain", icon: Globe, to: "/domains" },
  { label: "View logs", icon: Terminal, to: "/logs" },
  { label: "System health", icon: Pulse, to: "/dashboard" },
];

export function DashboardPage() {
  const stats = useMemo(() => {
    const running = mockDeployments.filter((d) => d.status === "running").length;
    const building = mockDeployments.filter((d) =>
      ["queued", "cloning", "building", "deploying"].includes(d.status),
    ).length;
    const failed = mockDeployments.filter((d) => d.status === "failed").length;
    const stopped = mockDeployments.filter((d) => d.status === "stopped").length;
    const sslActive = mockDomains.filter((d) => d.sslStatus === "active").length;

    return {
      projects: mockProjects.length,
      running,
      building,
      failed,
      stopped,
      domains: mockDomains.length,
      sslActive,
      cpu: 38,
    };
  }, []);

  return (
    <>
      <PageHeading
        eyebrow="Overview"
        title="Deployment console"
        description="A bird's-eye view of every project, container, and domain Glide is currently orchestrating."
        endpoint="api.glide.app"
      />

      <section className="flex flex-wrap items-center gap-3">
        {quickActions.map(({ label, icon: Icon, to }) => (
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
          hint="Healthy"
          accent="positive"
          icon={Cloud}
        />
        <MetricCard
          label="Building"
          value={stats.building}
          hint="Provisioning"
          accent="info"
          icon={CircleNotch}
          spinning
        />
        <MetricCard
          label="Failed deployments"
          value={stats.failed}
          hint="Check logs →"
          accent="negative"
          icon={Warning}
        />
        <MetricCard
          label="Projects"
          value={stats.projects}
          hint={`${stats.stopped} stopped`}
          icon={FolderSimple}
        />
        <MetricCard
          label="Active domains"
          value={stats.domains}
          hint={`${stats.sslActive} SSL valid`}
          icon={Globe}
        />
        <CpuCard cpu={stats.cpu} />
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <RecentDeployments rows={mockDeployments.slice(0, 5)} />
        </div>
        <div className="flex flex-col gap-6">
          <SystemStatus />
          <RecentErrors />
        </div>
      </div>

      <DomainsPreview domains={mockDomains.slice(0, 4)} />
    </>
  );
}

function RecentDeployments({ rows }: { rows: DeploymentRow[] }) {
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

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-border">
              <Th>Project</Th>
              <Th>Branch</Th>
              <Th>Commit</Th>
              <Th>Status</Th>
              <Th align="right">Updated</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                className="group h-11 cursor-pointer border-b border-border transition-colors last:border-b-0 hover:bg-secondary/40"
              >
                <td className="px-4 py-2">
                  <span className="text-sm font-medium text-foreground">
                    {row.projectName}
                  </span>
                </td>
                <td className="px-4 py-2">
                  <span className="font-mono text-xs text-muted-foreground">
                    {row.branch}
                  </span>
                </td>
                <td className="px-4 py-2">
                  <span className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground">
                    <GitCommit size={12} />
                    {row.commitSha}
                  </span>
                </td>
                <td className="px-4 py-2">
                  <DeploymentStatusBadge status={row.status} />
                </td>
                <td className="px-4 py-2 text-right">
                  <span className="font-mono text-xs text-muted-foreground">
                    {row.updatedAt}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function SystemStatus() {
  return (
    <section className="flex flex-col gap-4 rounded-md border border-border bg-background p-4">
      <header className="flex items-center gap-2">
        <Database size={16} className="text-muted-foreground" />
        <h2 className="text-xs font-semibold text-foreground">System status</h2>
      </header>

      <ul className="flex flex-col gap-3">
        <StatusRow label="Docker engine" detail="v24.0.5" healthy />
        <StatusRow label="API process" detail="3001" healthy />
        <StatusRow label="Worker" detail="3002" healthy />
        <StatusRow label="Caddy gateway" detail="reload ok" healthy />
        <StatusRow label="Storage" detail="85% full" warning />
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
    <li className="flex items-center justify-between">
      <div className="flex items-center gap-2">
        <span className={cn("h-2 w-2 rounded-full", dot)} />
        <span className="text-xs text-foreground">{label}</span>
      </div>
      <span className={cn("font-mono text-[11px]", detailColor)}>{detail}</span>
    </li>
  );
}

function RecentErrors() {
  return (
    <section className="flex flex-col overflow-hidden rounded-md border border-border bg-background">
      <header className="flex items-center gap-2 border-b border-border px-4 py-3">
        <Warning size={14} className="text-destructive" />
        <h2 className="text-xs font-semibold text-foreground">Recent errors</h2>
      </header>

      <ul className="flex flex-col">
        <ErrorEntry
          source="auth-service"
          severity="error"
          message="Connection refused to redis:6379"
          time="10m ago"
        />
        <ErrorEntry
          source="system"
          severity="warning"
          message="High memory usage detected"
          time="2h ago"
        />
        <ErrorEntry
          source="frontend-web"
          severity="error"
          message="Build exited with code 1: missing module 'react-dom/client'"
          time="3h ago"
        />
      </ul>
    </section>
  );
}

function ErrorEntry({
  source,
  severity,
  message,
  time,
}: {
  source: string;
  severity: "error" | "warning";
  message: string;
  time: string;
}) {
  const sourceColor =
    severity === "error" ? "text-destructive" : "text-yellow-500";

  return (
    <li className="flex cursor-pointer flex-col gap-1.5 border-b border-border px-4 py-3 transition-colors last:border-b-0 hover:bg-secondary/40">
      <div className="flex items-center justify-between">
        <span className={cn("text-xs font-medium", sourceColor)}>{source}</span>
        <span className="font-mono text-[10px] text-muted-foreground">
          {time}
        </span>
      </div>
      <p className="truncate font-mono text-[11px] text-muted-foreground">
        {message}
      </p>
    </li>
  );
}

function DomainsPreview({ domains }: { domains: DomainSummary[] }) {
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

      <ul className="flex flex-col">
        {domains.map((domain) => (
          <li
            key={domain.id}
            className="grid cursor-pointer grid-cols-[1fr_auto_auto_auto] items-center gap-6 border-b border-border px-4 py-3 transition-colors last:border-b-0 hover:bg-secondary/40"
          >
            <div className="flex flex-col">
              <span className="font-mono text-sm text-foreground">
                {domain.domain}
              </span>
              <span className="text-xs text-muted-foreground">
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
    </section>
  );
}
