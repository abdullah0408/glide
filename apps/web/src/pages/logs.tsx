import type { Project } from "@glide/shared";
import { CircleNotch, Funnel, Terminal } from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";

import { DeploymentStatusBadge } from "@/components/ui/deployment-status-badge";
import { FormAlert } from "@/components/ui/form-alert";
import { PageHeading } from "@/components/ui/page-heading";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { cn } from "@/lib/utils";
import {
  errorMessage,
  fetchDeploymentsForProjects,
  formatRelativeTime,
  POLL_INTERVAL_MS,
  shortId,
  type DeploymentWithProject,
} from "@/lib/project-helpers";

type LogLevel = "info" | "warn" | "error" | "debug";

type LogLine = {
  id: string;
  deploymentId: string;
  projectId: string;
  projectName: string;
  level: LogLevel;
  message: string;
  updatedAt: string;
};

const LEVEL_TONE: Record<LogLevel, string> = {
  info: "text-muted-foreground",
  warn: "text-yellow-500",
  error: "text-destructive",
  debug: "text-chart-2",
};

export function LogsPage() {
  const { hasPermission } = useAuth();
  const [deployments, setDeployments] = useState<DeploymentWithProject[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState("all");
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadLogs = useCallback(async () => {
    if (!hasPermission("logs:view")) {
      setDeployments([]);
      setError("You do not have permission to view logs.");
      setIsLoading(false);
      return;
    }

    try {
      const projects = await apiFetch<Project[]>("/projects");
      const nextDeployments = await fetchDeploymentsForProjects(projects);

      setDeployments(nextDeployments);
      setError(null);
    } catch (err) {
      setError(errorMessage(err, "Unable to load deployment logs."));
    } finally {
      setIsLoading(false);
    }
  }, [hasPermission]);

  useEffect(() => {
    void loadLogs();
    const intervalId = window.setInterval(() => void loadLogs(), POLL_INTERVAL_MS);
    return () => window.clearInterval(intervalId);
  }, [loadLogs]);

  const projects = useMemo(
    () =>
      Array.from(
        new Map(
          deployments.map((deployment) => [
            deployment.projectId,
            {
              id: deployment.projectId,
              name: deployment.projectName,
            },
          ]),
        ).values(),
      ).sort((a, b) => a.name.localeCompare(b.name)),
    [deployments],
  );

  const filteredDeployments = useMemo(
    () =>
      selectedProjectId === "all"
        ? deployments
        : deployments.filter(
            (deployment) => deployment.projectId === selectedProjectId,
          ),
    [deployments, selectedProjectId],
  );

  const lines = useMemo(
    () => buildLogLines(filteredDeployments).slice(0, 500),
    [filteredDeployments],
  );

  return (
    <>
      <PageHeading
        eyebrow="Observability"
        title="Logs"
        description="A live tail assembled from stored deployment output and runtime container logs."
        action={
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 rounded-md border border-border bg-background px-3 py-1.5 text-xs text-foreground">
              <Funnel size={14} className="text-muted-foreground" />
              <select
                value={selectedProjectId}
                onChange={(event) => setSelectedProjectId(event.target.value)}
                className="bg-transparent text-xs text-foreground outline-none"
              >
                <option value="all">All projects</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
            <span className="rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background">
              Live
            </span>
          </div>
        }
      />

      {error ? <FormAlert message={error} /> : null}

      {isLoading && deployments.length === 0 ? (
        <LoadingState />
      ) : (
        <section className="overflow-hidden rounded-md border border-border bg-background">
          <header className="flex items-center justify-between border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <Terminal size={14} className="text-muted-foreground" />
              <h2 className="text-xs font-semibold text-foreground">stdout</h2>
            </div>
            <span className="font-mono text-[10px] text-muted-foreground">
              {lines.length} lines
            </span>
          </header>

          {lines.length === 0 ? (
            <div className="flex min-h-[360px] items-center justify-center p-8 text-center text-sm text-muted-foreground">
              No deployment logs yet.
            </div>
          ) : (
            <div className="max-h-[680px] overflow-auto">
              <table className="w-full border-collapse text-left">
                <tbody>
                  {lines.map((line) => (
                    <tr
                      key={line.id}
                      className="border-b border-border last:border-b-0 hover:bg-secondary/30"
                    >
                      <td className="whitespace-nowrap px-4 py-2 font-mono text-[11px] text-muted-foreground">
                        {formatRelativeTime(line.updatedAt)}
                      </td>
                      <td className="px-4 py-2">
                        <span
                          className={cn(
                            "font-mono text-[11px] font-semibold uppercase",
                            LEVEL_TONE[line.level],
                          )}
                        >
                          {line.level}
                        </span>
                      </td>
                      <td className="px-4 py-2">
                        <Link
                          to={`/projects/${line.projectId}`}
                          className="font-mono text-[11px] text-foreground hover:underline"
                        >
                          {line.projectName}
                        </Link>
                      </td>
                      <td className="px-4 py-2">
                        <span className="inline-flex items-center gap-2">
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {shortId(line.deploymentId)}
                          </span>
                          <DeploymentStatusBadge
                            status={
                              deployments.find(
                                (deployment) =>
                                  deployment.id === line.deploymentId,
                              )?.status ?? "queued"
                            }
                          />
                        </span>
                      </td>
                      <td className="px-4 py-2 font-mono text-xs text-foreground/80">
                        {line.message}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </>
  );
}

function buildLogLines(deployments: DeploymentWithProject[]): LogLine[] {
  return deployments.flatMap((deployment) => {
    const chunks = deployment.logs
      .split("\n")
      .map((line) => line.trimEnd())
      .filter((line) => line.trim());

    if (chunks.length === 0 && deployment.logsPrunedAt) {
      return [
        {
          id: `${deployment.id}-pruned`,
          deploymentId: deployment.id,
          projectId: deployment.projectId,
          projectName: deployment.projectName,
          level: "warn" as const,
          message: "Logs were pruned by retention policy.",
          updatedAt: deployment.logsPrunedAt,
        },
      ];
    }

    return chunks.map((message, index) => ({
      id: `${deployment.id}-${index}`,
      deploymentId: deployment.id,
      projectId: deployment.projectId,
      projectName: deployment.projectName,
      level: levelForMessage(message),
      message,
      updatedAt: deployment.updatedAt,
    }));
  });
}

function levelForMessage(message: string): LogLevel {
  const lower = message.toLowerCase();

  if (lower.includes("error") || lower.includes("failed") || lower.includes("exited")) {
    return "error";
  }

  if (lower.includes("warn")) {
    return "warn";
  }

  if (message.startsWith("$")) {
    return "debug";
  }

  return "info";
}

function LoadingState() {
  return (
    <section className="flex min-h-[360px] items-center justify-center rounded-md border border-border bg-background">
      <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
        <CircleNotch size={14} className="animate-spin" />
        Loading logs
      </span>
    </section>
  );
}
