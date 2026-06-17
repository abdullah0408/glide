import type { Project } from "@glide/shared";
import {
  ArrowUpRight,
  CircleNotch,
  GitCommit,
  MagnifyingGlass,
  Terminal,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";

import { DeploymentStatusBadge } from "@/components/ui/deployment-status-badge";
import { FormAlert } from "@/components/ui/form-alert";
import { PageHeading } from "@/components/ui/page-heading";
import { Th } from "@/components/ui/table-header";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useDeploymentLogs } from "@/lib/use-deployment-logs";
import {
  deploymentUrl,
  errorMessage,
  fetchDeploymentsForProjects,
  formatDateTime,
  formatRelativeTime,
  POLL_INTERVAL_MS,
  shortId,
  shortSha,
  type DeploymentWithProject,
} from "@/lib/project-helpers";

export function DeploymentsPage() {
  const { hasPermission } = useAuth();
  const [deployments, setDeployments] = useState<DeploymentWithProject[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadDeployments = useCallback(async () => {
    if (!hasPermission("logs:view")) {
      setDeployments([]);
      setError("You do not have permission to view deployment logs.");
      setIsLoading(false);
      return;
    }

    try {
      const projects = await apiFetch<Project[]>("/projects");
      const nextDeployments = await fetchDeploymentsForProjects(projects);

      setDeployments(nextDeployments);
      setSelectedId((current) => {
        if (current && nextDeployments.some((item) => item.id === current)) {
          return current;
        }

        return nextDeployments[0]?.id ?? null;
      });
      setError(null);
    } catch (err) {
      setError(errorMessage(err, "Unable to load deployments."));
    } finally {
      setIsLoading(false);
    }
  }, [hasPermission]);

  useEffect(() => {
    void loadDeployments();
    const intervalId = window.setInterval(
      () => void loadDeployments(),
      POLL_INTERVAL_MS,
    );
    return () => window.clearInterval(intervalId);
  }, [loadDeployments]);

  const filteredDeployments = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) {
      return deployments;
    }

    return deployments.filter((deployment) =>
      [
        deployment.projectName,
        deployment.status,
        deployment.commitSha ?? "",
        deployment.id,
        deployment.projectDomain,
      ]
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
  }, [deployments, search]);

  const selectedDeployment = useMemo(
    () => deployments.find((deployment) => deployment.id === selectedId) ?? null,
    [deployments, selectedId],
  );

  return (
    <>
      <PageHeading
        eyebrow="History"
        title="Deployments"
        description="Every clone, build, and runtime container Glide has produced."
      />

      {error ? <FormAlert message={error} /> : null}

      <section className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-md">
          <MagnifyingGlass
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="text"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Filter by project, commit, or status..."
            className="w-full rounded-md border border-border bg-background py-1.5 pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-foreground focus:outline-none focus:ring-1 focus:ring-foreground"
          />
        </div>
        <div className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
          <span>{filteredDeployments.length} / {deployments.length} entries</span>
        </div>
      </section>

      {isLoading && deployments.length === 0 ? (
        <LoadingState />
      ) : (
        <section className="grid grid-cols-1 gap-5 xl:grid-cols-[1fr_420px]">
          <DeploymentTable
            deployments={filteredDeployments}
            selectedId={selectedId}
            onSelect={setSelectedId}
          />
          <DeploymentDetail deployment={selectedDeployment} />
        </section>
      )}
    </>
  );
}

function DeploymentTable({
  deployments,
  selectedId,
  onSelect,
}: {
  deployments: DeploymentWithProject[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <section className="overflow-hidden rounded-md border border-border bg-background">
      {deployments.length === 0 ? (
        <div className="flex min-h-[320px] items-center justify-center p-8 text-center text-sm text-muted-foreground">
          No deployments found.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-border">
                <Th>Project</Th>
                <Th>Deployment</Th>
                <Th>Commit</Th>
                <Th>Status</Th>
                <Th>Runtime</Th>
                <Th align="right">Updated</Th>
              </tr>
            </thead>
            <tbody>
              {deployments.map((deployment) => (
                <tr
                  key={deployment.id}
                  onClick={() => onSelect(deployment.id)}
                  className={[
                    "group h-11 cursor-pointer border-b border-border transition-colors last:border-b-0 hover:bg-secondary/40",
                    selectedId === deployment.id ? "bg-secondary/70" : "",
                  ].join(" ")}
                >
                  <td className="px-4 py-2 text-sm font-medium text-foreground">
                    <Link
                      to={`/projects/${deployment.projectId}`}
                      className="hover:underline"
                      onClick={(event) => event.stopPropagation()}
                    >
                      {deployment.projectName}
                    </Link>
                  </td>
                  <td className="px-4 py-2 font-mono text-[11px] text-muted-foreground">
                    {shortId(deployment.id)}
                  </td>
                  <td className="px-4 py-2">
                    <span className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground">
                      <GitCommit size={12} />
                      {shortSha(deployment.commitSha)}
                    </span>
                  </td>
                  <td className="px-4 py-2">
                    <DeploymentStatusBadge status={deployment.status} />
                  </td>
                  <td className="px-4 py-2 font-mono text-xs text-muted-foreground">
                    {deployment.hostPort ? `:${deployment.hostPort}` : "pending"}
                  </td>
                  <td className="px-4 py-2 text-right font-mono text-xs text-muted-foreground">
                    {formatRelativeTime(deployment.updatedAt)}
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

function DeploymentDetail({
  deployment,
}: {
  deployment: DeploymentWithProject | null;
}) {
  const logRef = useRef<HTMLPreElement>(null);
  const [streamedChunks, setStreamedChunks] = useState<Record<string, string>>({});

  const subscriptionIds = useMemo(
    () => (deployment ? [deployment.id] : []),
    [deployment?.id],
  );

  useDeploymentLogs(subscriptionIds, (deploymentId, chunk) => {
    setStreamedChunks((prev) => ({
      ...prev,
      [deploymentId]: (prev[deploymentId] ?? "") + chunk,
    }));
    // Auto-scroll to bottom
    requestAnimationFrame(() => {
      if (logRef.current) {
        logRef.current.scrollTop = logRef.current.scrollHeight;
      }
    });
  });

  const displayLogs = deployment
    ? (deployment.logs || "") + (streamedChunks[deployment.id] ?? "")
    : "";

  if (!deployment) {
    return (
      <aside className="flex min-h-[320px] items-center justify-center rounded-md border border-border bg-background p-8 text-center text-sm text-muted-foreground">
        Select a deployment to inspect logs.
      </aside>
    );
  }

  const url = deploymentUrl(deployment);

  return (
    <aside className="flex flex-col overflow-hidden rounded-md border border-border bg-background">
      <header className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <Terminal size={14} className="text-muted-foreground" />
          <h2 className="text-xs font-semibold text-foreground">
            Deployment detail
          </h2>
        </div>
        <DeploymentStatusBadge status={deployment.status} />
      </header>

      <div className="flex flex-col gap-3 border-b border-border p-4">
        <DetailRow label="Project" value={deployment.projectName} />
        <DetailRow label="Deployment" value={deployment.id} />
        <DetailRow label="Commit" value={deployment.commitSha ?? "pending"} />
        <DetailRow label="Created" value={formatDateTime(deployment.createdAt)} />
        <DetailRow label="Updated" value={formatDateTime(deployment.updatedAt)} />
        {url ? (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-w-0 items-center gap-1 font-mono text-xs text-foreground hover:underline"
          >
            <span className="truncate">{url}</span>
            <ArrowUpRight size={10} className="shrink-0" />
          </a>
        ) : null}
      </div>

      <pre
        ref={logRef}
        className="max-h-[520px] min-h-80 overflow-auto bg-black p-4 font-mono text-[11px] leading-relaxed text-green-400"
      >
        {displayLogs ||
          (deployment.logsPrunedAt
            ? "Logs were pruned by retention policy."
            : "No logs yet.")}
      </pre>
    </aside>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-3">
      <span className="shrink-0 text-[11px] text-muted-foreground">{label}</span>
      <span className="truncate font-mono text-xs text-foreground">{value}</span>
    </div>
  );
}

function LoadingState() {
  return (
    <section className="flex min-h-[360px] items-center justify-center rounded-md border border-border bg-background">
      <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
        <CircleNotch size={14} className="animate-spin" />
        Loading deployments
      </span>
    </section>
  );
}
