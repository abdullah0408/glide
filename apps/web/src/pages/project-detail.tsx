import type {
  Deployment,
  DeploymentStatus,
  Project,
  ServerNode,
} from "@glide/shared";
import {
  ArrowClockwise,
  ArrowLeft,
  ArrowUpRight,
  ChartLine,
  CheckCircle,
  CircleNotch,
  Copy,
  GitCommit,
  Globe,
  PencilSimple,
  Play,
  Terminal,
  Trash,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { DeploymentStatusBadge } from "@/components/ui/deployment-status-badge";
import { EnvVarEditor } from "@/components/ui/env-var-editor";
import { FormAlert } from "@/components/ui/form-alert";
import { FormField } from "@/components/ui/form-field";
import { PageHeading } from "@/components/ui/page-heading";
import { ServerSelect } from "@/components/ui/server-select";
import { Th } from "@/components/ui/table-header";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useDeploymentLogs } from "@/lib/use-deployment-logs";
import {
  deploymentUrl,
  errorMessage,
  formatDateTime,
  formatRelativeTime,
  POLL_INTERVAL_MS,
  projectUrl,
  shortId,
  shortSha,
} from "@/lib/project-helpers";

type ProjectFormState = {
  name: string;
  repositoryUrl: string;
  branch: string;
  rootDirectory: string;
  buildCommand: string;
  startCommand: string;
  environmentVariables: string;
  port: string;
  domain: string;
  defaultBuildServerId: string;
  defaultDeployServerId: string;
};

type ProjectAnalyticsEntry = {
  host: string;
  path: string;
  status: number | null;
  latency: number | null;
  ip: string | null;
  userAgent: string | null;
  timestamp: string;
};

type ProjectEnvironment = {
  id: string;
  projectId: string;
  name: string;
  slug: string;
  environmentVariables: string;
  releaseRetentionCount: number;
  imageRetentionCount: number;
  logRetentionDays: number;
  createdAt: string;
  updatedAt: string;
};

type ProjectService = {
  id: string;
  projectId: string;
  name: string;
  slug: string;
  repositoryUrl: string;
  gitRef: string;
  rootDirectory: string;
  buildStrategy: string;
  dockerfilePath: string | null;
  composeServiceName: string | null;
  port: number | null;
  healthCheckPath: string | null;
  requiredForPromotion: boolean;
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
};

type DeploymentTimelineStepId =
  | "queued"
  | "cloning"
  | "building"
  | "deploying"
  | "running"
  | "terminal";

const DEPLOYMENT_TIMELINE_STEPS: Array<{
  id: DeploymentTimelineStepId;
  label: string;
  description: string;
}> = [
  {
    id: "queued",
    label: "Queued",
    description: "Deployment accepted and waiting for a worker.",
  },
  {
    id: "cloning",
    label: "Cloning",
    description: "Repository source is being fetched.",
  },
  {
    id: "building",
    label: "Building",
    description: "Image, dependencies, and build command are running.",
  },
  {
    id: "deploying",
    label: "Deploying",
    description: "Runtime container and routing are being updated.",
  },
  {
    id: "running",
    label: "Running",
    description: "The latest deployment is serving traffic.",
  },
  {
    id: "terminal",
    label: "Failed/stopped",
    description: "Deployment ended before becoming active.",
  },
];

export function ProjectDetailPage() {
  const { hasPermission } = useAuth();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [project, setProject] = useState<Project | null>(null);
  const [environments, setEnvironments] = useState<ProjectEnvironment[]>([]);
  const [services, setServices] = useState<ProjectService[]>([]);
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [serverNodes, setServerNodes] = useState<ServerNode[]>([]);
  const [manualBuildServerId, setManualBuildServerId] = useState("");
  const [manualDeployServerId, setManualDeployServerId] = useState("");
  const [analytics, setAnalytics] = useState<ProjectAnalyticsEntry[]>([]);
  const [activeDeploymentId, setActiveDeploymentId] = useState<string | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isDeploying, setIsDeploying] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [busyDeploymentId, setBusyDeploymentId] = useState<string | null>(null);
  const [showEdit, setShowEdit] = useState(false);
  const canDeployProject = hasPermission("projects:deploy");
  const canEditProject = hasPermission("projects:edit");
  const canDeleteProject = hasPermission("projects:delete");
  const canViewLogs = hasPermission("logs:view");

  const loadData = useCallback(async () => {
    if (!id) {
      return;
    }

    try {
      const [nextProject, nextEnvironments, nextServices, nextDeployments] =
        await Promise.all([
          apiFetch<Project>(`/projects/${id}`),
          apiFetch<ProjectEnvironment[]>(`/projects/${id}/environments`),
          apiFetch<ProjectService[]>(`/projects/${id}/services`),
          canViewLogs
            ? apiFetch<Deployment[]>(`/projects/${id}/deployments`)
            : Promise.resolve([]),
        ]);

      setProject(nextProject);
      setEnvironments(nextEnvironments);
      setServices(nextServices);
      setDeployments(nextDeployments);
      setActiveDeploymentId((current) => {
        if (current && nextDeployments.some((item) => item.id === current)) {
          return current;
        }

        return nextDeployments[0]?.id ?? null;
      });
      setError(null);
    } catch (err) {
      setError(errorMessage(err, "Unable to load project."));
      setProject(null);
      setEnvironments([]);
      setServices([]);
    } finally {
      setIsLoading(false);
    }
  }, [canViewLogs, id]);

  const loadAnalytics = useCallback(async () => {
    if (!id) {
      return;
    }

    if (!canViewLogs) {
      setAnalytics([]);
      return;
    }

    try {
      const entries = await apiFetch<ProjectAnalyticsEntry[]>(
        `/projects/${id}/analytics?limit=100`,
      );
      setAnalytics(entries);
    } catch {
      setAnalytics([]);
    }
  }, [canViewLogs, id]);

  useEffect(() => {
    if (!id) {
      navigate("/projects", { replace: true });
      return;
    }

    void loadData();
    void loadAnalytics();
    const intervalId = window.setInterval(() => void loadData(), POLL_INTERVAL_MS);
    const analyticsIntervalId = window.setInterval(
      () => void loadAnalytics(),
      POLL_INTERVAL_MS * 5,
    );
    return () => {
      window.clearInterval(intervalId);
      window.clearInterval(analyticsIntervalId);
    };
  }, [id, loadAnalytics, loadData, navigate]);

  useEffect(() => {
    if (!canDeployProject && !canEditProject) {
      setServerNodes([]);
      return;
    }

    let cancelled = false;

    apiFetch<ServerNode[]>("/server-nodes")
      .then((nodes) => {
        if (!cancelled) {
          setServerNodes(nodes);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setServerNodes([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [canDeployProject, canEditProject]);

  useEffect(() => {
    setManualBuildServerId(project?.defaultBuildServerId ?? "");
    setManualDeployServerId(project?.defaultDeployServerId ?? "");
  }, [project?.defaultBuildServerId, project?.defaultDeployServerId]);

  const activeDeployment = useMemo(
    () =>
      deployments.find((deployment) => deployment.id === activeDeploymentId) ??
      null,
    [activeDeploymentId, deployments],
  );

  async function deployProject(options: {
    buildServerId?: string | null;
    deployServerId?: string | null;
  } = {}) {
    if (!id || isDeploying || !canDeployProject) {
      return;
    }

    setIsDeploying(true);
    setError(null);

    try {
      const deployment = await apiFetch<Deployment>(`/projects/${id}/deployments`, {
        method: "POST",
        body: JSON.stringify({
          buildServerId: options.buildServerId || undefined,
          deployServerId: options.deployServerId || undefined,
        }),
      });
      setActiveDeploymentId(deployment.id);
      await loadData();
    } catch (err) {
      setError(errorMessage(err, "Unable to start deployment."));
    } finally {
      setIsDeploying(false);
    }
  }

  async function deleteProject() {
    if (!id || !project || !canDeleteProject) {
      return;
    }

    if (!window.confirm(`Delete "${project.name}"? This stops its containers.`)) {
      return;
    }

    setIsDeleting(true);
    setError(null);

    try {
      await apiFetch(`/projects/${id}`, { method: "DELETE" });
      navigate("/projects", { replace: true });
    } catch (err) {
      setError(errorMessage(err, "Unable to delete project."));
      setIsDeleting(false);
    }
  }

  async function cancelDeployment(deployment: Deployment) {
    if (!id || busyDeploymentId || !canDeployProject) {
      return;
    }

    setBusyDeploymentId(deployment.id);
    setError(null);

    try {
      await apiFetch<Deployment>(
        `/projects/${id}/deployments/${deployment.id}/cancel`,
        { method: "POST" },
      );
      await loadData();
    } catch (err) {
      setError(errorMessage(err, "Unable to cancel deployment."));
    } finally {
      setBusyDeploymentId(null);
    }
  }

  async function rollbackDeployment(deployment: Deployment) {
    if (!id || isDeploying || !canDeployProject) {
      return;
    }

    setIsDeploying(true);
    setError(null);

    try {
      const nextDeployment = await apiFetch<Deployment>(
        `/projects/${id}/deployments/rollback`,
        {
          method: "POST",
          body: JSON.stringify({ deploymentId: deployment.id }),
        },
      );
      setActiveDeploymentId(nextDeployment.id);
      await loadData();
    } catch (err) {
      setError(errorMessage(err, "Unable to rollback deployment."));
    } finally {
      setIsDeploying(false);
    }
  }

  if (isLoading) {
    return <LoadingState />;
  }

  if (!project) {
    return (
      <>
        <PageHeading
          eyebrow="Project"
          title="Project not found"
          description="The project may have been deleted or the API could not return it."
        />
        {error ? <FormAlert message={error} /> : null}
        <Link
          to="/projects"
          className="inline-flex w-fit items-center gap-2 rounded-md border border-border bg-background px-4 py-2 text-sm text-foreground transition-colors hover:bg-secondary"
        >
          <ArrowLeft size={14} />
          Back to projects
        </Link>
      </>
    );
  }

  const status: DeploymentStatus = project.latestDeployment?.status ?? "stopped";
  const endpoint = projectUrl(project);
  const currentDeployment = activeDeployment ?? deployments[0] ?? null;
  const rollbackCandidate =
    project.kind === "git"
      ? deployments.find(
          (deployment) =>
            deployment.status === "running" &&
            Boolean(deployment.commitSha) &&
            deployment.id !== project.latestDeployment?.id,
        ) ?? null
      : null;

  return (
    <>
      <PageHeading
        eyebrow="Project"
        title={project.name}
        description={project.repositoryUrl}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {canDeployProject ? (
              <button
                type="button"
                onClick={() => void deployProject()}
                disabled={isDeploying || isDeleting}
                className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-foreground px-4 text-xs font-medium text-background transition-all hover:opacity-90 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isDeploying ? (
                  <CircleNotch size={13} className="animate-spin" />
                ) : (
                  <Play size={13} weight="fill" />
                )}
                Deploy
              </button>
            ) : null}
            {canEditProject ? (
              <button
                type="button"
                onClick={() => setShowEdit(true)}
                disabled={isDeleting}
                className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border bg-background px-4 text-xs font-medium text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
              >
                <PencilSimple size={13} />
                Edit
              </button>
            ) : null}
            {canDeleteProject ? (
              <button
                type="button"
                onClick={() => void deleteProject()}
                disabled={isDeleting}
                className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-destructive/40 bg-background px-4 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isDeleting ? (
                  <CircleNotch size={13} className="animate-spin" />
                ) : (
                  <Trash size={13} />
                )}
                Delete
              </button>
            ) : null}
          </div>
        }
      />

      {error ? <FormAlert message={error} /> : null}

      <ProjectControlCenter
        canDeploy={canDeployProject}
        currentDeployment={currentDeployment}
        endpoint={endpoint}
        isDeploying={isDeploying}
        manualBuildServerId={manualBuildServerId}
        manualDeployServerId={manualDeployServerId}
        project={project}
        rollbackCandidate={rollbackCandidate}
        serverNodes={serverNodes}
        onBuildServerChange={setManualBuildServerId}
        onDeploy={() =>
          void deployProject({
            buildServerId: manualBuildServerId || null,
            deployServerId: manualDeployServerId || null,
          })
        }
        onDeployServerChange={setManualDeployServerId}
        onRollback={(deployment) => void rollbackDeployment(deployment)}
      />

      <section className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_360px]">
        <div className="flex flex-col gap-4">
          <ProjectSettings project={project} />
          <ProjectArchitecture
            environments={environments}
            services={services}
          />
          {canViewLogs ? (
            <>
              <DeploymentTimeline deployment={activeDeployment} />
              <DeploymentHistory
                activeDeploymentId={activeDeploymentId}
                busyDeploymentId={busyDeploymentId}
                canDeploy={canDeployProject}
                deployments={deployments}
                projectKind={project.kind}
                onCancel={(deployment) => void cancelDeployment(deployment)}
                onRollback={(deployment) => void rollbackDeployment(deployment)}
                onSelect={setActiveDeploymentId}
              />
              <ProjectAnalytics entries={analytics} />
              <DeploymentLogs deployment={activeDeployment} />
            </>
          ) : null}
        </div>

        <aside className="flex flex-col gap-4">
          <StatusPanel
            endpoint={endpoint}
            project={project}
            status={status}
          />
          <RuntimePanel deployment={activeDeployment} project={project} />
        </aside>
      </section>

      {showEdit && canEditProject ? (
        <EditProjectDialog
          project={project}
          serverNodes={serverNodes}
          onClose={() => setShowEdit(false)}
          onSaved={() => void loadData()}
        />
      ) : null}
    </>
  );
}

function ProjectControlCenter({
  canDeploy,
  currentDeployment,
  endpoint,
  isDeploying,
  manualBuildServerId,
  manualDeployServerId,
  project,
  rollbackCandidate,
  serverNodes,
  onBuildServerChange,
  onDeploy,
  onDeployServerChange,
  onRollback,
}: {
  canDeploy: boolean;
  currentDeployment: Deployment | null;
  endpoint: string | null;
  isDeploying: boolean;
  manualBuildServerId: string;
  manualDeployServerId: string;
  project: Project;
  rollbackCandidate: Deployment | null;
  serverNodes: ServerNode[];
  onBuildServerChange: (value: string) => void;
  onDeploy: () => void;
  onDeployServerChange: (value: string) => void;
  onRollback: (deployment: Deployment) => void;
}) {
  const webhookUrl = projectWebhookUrl(project.id);

  return (
    <section className="rounded-md border border-border bg-background">
      <div className="grid grid-cols-1 divide-y divide-border lg:grid-cols-[1.35fr_1fr] lg:divide-x lg:divide-y-0">
        <div className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <DeploymentStatusBadge
                  status={currentDeployment?.status ?? "stopped"}
                />
                <span className="font-mono text-[11px] text-muted-foreground">
                  {currentDeployment
                    ? shortId(currentDeployment.id)
                    : "no deployment"}
                </span>
              </div>
              {endpoint ? (
                <a
                  href={endpoint}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 flex min-w-0 items-center gap-2 font-mono text-lg font-semibold text-foreground hover:underline"
                >
                  <span className="truncate">{endpoint}</span>
                  <ArrowUpRight size={14} className="shrink-0" />
                </a>
              ) : (
                <p className="mt-3 font-mono text-lg font-semibold text-muted-foreground">
                  No runtime URL
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canDeploy ? (
                <button
                  type="button"
                  onClick={onDeploy}
                  disabled={isDeploying}
                  className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-foreground px-4 text-xs font-medium text-background transition-all hover:opacity-90 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isDeploying ? (
                    <CircleNotch size={13} className="animate-spin" />
                  ) : (
                    <Play size={13} weight="fill" />
                  )}
                  Deploy
                </button>
              ) : null}
              {canDeploy ? (
                <button
                  type="button"
                  onClick={() =>
                    rollbackCandidate ? onRollback(rollbackCandidate) : undefined
                  }
                  disabled={!rollbackCandidate || isDeploying}
                  className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border bg-background px-4 text-xs font-medium text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <ArrowClockwise size={13} />
                  Rollback
                </button>
              ) : null}
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <OverviewMetric
              label="Branch/ref"
              value={(currentDeployment?.gitRef ?? project.branch) || "default"}
            />
            <OverviewMetric
              label="Last commit"
              value={shortSha(currentDeployment?.commitSha ?? null)}
            />
            <OverviewMetric
              label="Runtime"
              value={
                currentDeployment?.hostPort
                  ? `:${currentDeployment.hostPort}`
                  : `:${project.port}`
              }
            />
            <OverviewMetric
              label="Updated"
              value={formatRelativeTime(
                currentDeployment?.updatedAt ?? project.updatedAt,
              )}
            />
            <OverviewMetric
              label="Built on"
              value={
                currentDeployment?.buildServerName ??
                project.defaultBuildServerName ??
                "Workspace default"
              }
            />
            <OverviewMetric
              label="Deployed on"
              value={
                currentDeployment?.deployServerName ??
                project.defaultDeployServerName ??
                "Workspace default"
              }
            />
          </div>

          {canDeploy ? (
            <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2">
              <ServerSelect
                label="Build server"
                nodes={serverNodes.filter((node) =>
                  node.capabilities.includes("build"),
                )}
                value={manualBuildServerId}
                onChange={onBuildServerChange}
              />
              <ServerSelect
                label="Deploy server"
                nodes={serverNodes.filter((node) =>
                  node.capabilities.includes("deploy"),
                )}
                value={manualDeployServerId}
                onChange={onDeployServerChange}
              />
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-1 divide-y divide-border sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-1 lg:divide-x-0 lg:divide-y">
          <ControlValue
            label="Webhook setup"
            value={webhookUrl}
            copyValue={webhookUrl}
          />
          <ControlValue
            label="Domain"
            value={project.domain ?? "No domain connected"}
            copyValue={endpoint ?? undefined}
          />
        </div>
      </div>
    </section>
  );
}

function OverviewMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-md border border-border bg-secondary/20 p-3">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="mt-1 truncate font-mono text-xs font-medium text-foreground">
        {value}
      </p>
    </div>
  );
}

function ControlValue({
  copyValue,
  label,
  value,
}: {
  copyValue?: string;
  label: string;
  value: string;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (!copyValue) {
      return;
    }

    await navigator.clipboard.writeText(copyValue);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  }

  return (
    <div className="min-w-0 p-5">
      <div className="flex items-center gap-2">
        <p className="text-[11px] text-muted-foreground">{label}</p>
        <button
          type="button"
          onClick={() => void copy()}
          disabled={!copyValue}
          className="ml-auto rounded-sm p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
          aria-label={`Copy ${label}`}
        >
          <Copy size={12} weight={copied ? "fill" : "regular"} />
        </button>
      </div>
      <p className="mt-2 truncate font-mono text-xs text-foreground">{value}</p>
    </div>
  );
}

function DeploymentTimeline({
  deployment,
}: {
  deployment: Deployment | null;
}) {
  const [expandedStep, setExpandedStep] =
    useState<DeploymentTimelineStepId | null>(null);
  const activeStep = deployment ? timelineActiveStep(deployment.status) : null;

  useEffect(() => {
    setExpandedStep(activeStep);
  }, [activeStep, deployment?.id]);

  return (
    <section className="overflow-hidden rounded-md border border-border bg-background">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-xs font-semibold text-foreground">
            Deployment timeline
          </h2>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {deployment
              ? `${shortId(deployment.id)} updated ${formatRelativeTime(deployment.updatedAt)}`
              : "Select a deployment to inspect its progress."}
          </p>
        </div>
        {deployment ? <DeploymentStatusBadge status={deployment.status} /> : null}
      </header>

      <div className="divide-y divide-border">
        {DEPLOYMENT_TIMELINE_STEPS.map((step) => {
          const state = deployment
            ? timelineStepState(deployment.status, step.id)
            : "pending";
          const isExpanded = expandedStep === step.id;
          const logs = deployment ? logsForTimelineStep(deployment, step.id) : "";

          return (
            <div key={step.id}>
              <button
                type="button"
                onClick={() => setExpandedStep(isExpanded ? null : step.id)}
                className="grid w-full grid-cols-[auto_1fr_auto] items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-secondary/40"
              >
                <TimelineStepDot state={state} />
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-foreground">
                      {step.label}
                    </span>
                    <span className={timelineStateClassName(state)}>
                      {timelineStateLabel(state)}
                    </span>
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {step.description}
                  </span>
                </span>
                <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                  {isExpanded ? "Hide" : "Logs"}
                </span>
              </button>
              {isExpanded ? (
                <pre className="max-h-44 overflow-auto border-t border-border bg-black px-4 py-3 font-mono text-[11px] leading-relaxed text-green-400">
                  {logs || "No logs for this step yet."}
                </pre>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function TimelineStepDot({
  state,
}: {
  state: "complete" | "active" | "failed" | "stopped" | "pending";
}) {
  if (state === "complete") {
    return (
      <span className="mt-0.5 flex size-6 items-center justify-center rounded-full bg-chart-2/10 text-chart-2">
        <CheckCircle size={15} weight="fill" />
      </span>
    );
  }

  if (state === "failed") {
    return (
      <span className="mt-0.5 flex size-6 items-center justify-center rounded-full bg-destructive/10 text-destructive">
        <WarningCircle size={15} weight="fill" />
      </span>
    );
  }

  if (state === "active") {
    return (
      <span className="mt-0.5 flex size-6 items-center justify-center rounded-full bg-primary/10 text-primary">
        <CircleNotch size={15} className="animate-spin" />
      </span>
    );
  }

  return (
    <span className="mt-0.5 flex size-6 items-center justify-center rounded-full border border-border text-muted-foreground">
      <span className="size-2 rounded-full bg-current" />
    </span>
  );
}

function timelineActiveStep(
  status: DeploymentStatus,
): DeploymentTimelineStepId {
  if (status === "failed" || status === "stopped") {
    return "terminal";
  }

  return status;
}

function timelineStepState(
  status: DeploymentStatus,
  step: DeploymentTimelineStepId,
): "complete" | "active" | "failed" | "stopped" | "pending" {
  if (step === "terminal") {
    if (status === "failed") return "failed";
    if (status === "stopped") return "stopped";
    return "pending";
  }

  if (status === "failed" || status === "stopped") {
    return "complete";
  }

  const currentIndex = DEPLOYMENT_TIMELINE_STEPS.findIndex(
    (item) => item.id === status,
  );
  const stepIndex = DEPLOYMENT_TIMELINE_STEPS.findIndex(
    (item) => item.id === step,
  );

  if (stepIndex < currentIndex) return "complete";
  if (stepIndex === currentIndex) return "active";
  return "pending";
}

function timelineStateLabel(
  state: "complete" | "active" | "failed" | "stopped" | "pending",
): string {
  if (state === "complete") return "Done";
  if (state === "active") return "Active";
  if (state === "failed") return "Failed";
  if (state === "stopped") return "Stopped";
  return "Waiting";
}

function timelineStateClassName(
  state: "complete" | "active" | "failed" | "stopped" | "pending",
): string {
  const base = "rounded-sm border px-1.5 py-0.5 font-mono text-[10px] uppercase";

  if (state === "complete") {
    return `${base} border-chart-2/30 bg-chart-2/10 text-chart-2`;
  }

  if (state === "active") {
    return `${base} border-primary/30 bg-primary/10 text-primary`;
  }

  if (state === "failed") {
    return `${base} border-destructive/30 bg-destructive/10 text-destructive`;
  }

  return `${base} border-border text-muted-foreground`;
}

function logsForTimelineStep(
  deployment: Deployment,
  step: DeploymentTimelineStepId,
): string {
  const lines = deployment.logs.split(/\r?\n/).filter((line) => line.trim());

  if (step === "terminal") {
    return [deployment.error, ...lines.slice(-16)].filter(Boolean).join("\n");
  }

  const keywords: Record<Exclude<DeploymentTimelineStepId, "terminal">, string[]> =
    {
      queued: ["queued", "job"],
      cloning: ["clone", "repository", "git"],
      building: ["build", "install", "docker", "image"],
      deploying: ["deploy", "container", "caddy", "route", "port"],
      running: ["running", "ready", "started", "listening"],
    };
  const matching = lines.filter((line) =>
    keywords[step].some((keyword) =>
      line.toLowerCase().includes(keyword.toLowerCase()),
    ),
  );

  return (matching.length > 0 ? matching : lines).slice(-16).join("\n");
}

function ProjectSettings({ project }: { project: Project }) {
  const webhookUrl = projectWebhookUrl(project.id);

  return (
    <section className="rounded-md border border-border bg-background p-5">
      <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
        Settings
      </h2>
      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field label="Repository" value={project.repositoryUrl} />
        <Field label="Branch/ref" value={project.branch || "default branch"} />
        <Field label="Root directory" value={project.rootDirectory} />
        <Field label="Build command" value={project.buildCommand} />
        <Field label="Start command" value={project.startCommand} />
        <Field label="Container port" value={String(project.port)} />
        <Field label="Domain" value={project.domain ?? "No domain connected"} />
        <Field
          label="Default build server"
          value={project.defaultBuildServerName ?? "Workspace default"}
        />
        <Field
          label="Default deploy server"
          value={project.defaultDeployServerName ?? "Workspace default"}
        />
        <Field label="Webhook URL" value={webhookUrl} />
        <Field label="Webhook secret" value={project.webhookSecret} />
      </div>
      {project.environmentVariables ? (
        <div className="mt-4">
          <EnvVarEditor
            id="project-settings-env"
            readOnly
            value={project.environmentVariables}
          />
        </div>
      ) : null}
    </section>
  );
}

function ProjectArchitecture({
  environments,
  services,
}: {
  environments: ProjectEnvironment[];
  services: ProjectService[];
}) {
  return (
    <section className="rounded-md border border-border bg-background p-5">
      <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
        Architecture
      </h2>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div>
          <h3 className="text-xs font-semibold text-foreground">Environments</h3>
          <div className="mt-2 overflow-hidden rounded-md border border-border">
            {environments.length > 0 ? (
              environments.map((environment) => (
                <div
                  key={environment.id}
                  className="grid grid-cols-[1fr_auto] gap-3 border-b border-border px-3 py-2 last:border-b-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-foreground">
                      {environment.name}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      releases {environment.releaseRetentionCount} / images{" "}
                      {environment.imageRetentionCount} / logs{" "}
                      {environment.logRetentionDays}d
                    </p>
                  </div>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {environment.slug}
                  </span>
                </div>
              ))
            ) : (
              <p className="px-3 py-3 text-xs text-muted-foreground">
                No environments.
              </p>
            )}
          </div>
        </div>

        <div>
          <h3 className="text-xs font-semibold text-foreground">Services</h3>
          <div className="mt-2 overflow-hidden rounded-md border border-border">
            {services.length > 0 ? (
              services.map((service) => (
                <div
                  key={service.id}
                  className="border-b border-border px-3 py-2 last:border-b-0"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <p className="truncate text-xs font-medium text-foreground">
                      {service.name}
                    </p>
                    <span className="rounded-sm border border-border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                      {service.buildStrategy}
                    </span>
                  </div>
                  <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
                    {service.repositoryUrl || "compose service"} /{" "}
                    {service.rootDirectory}
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    port {service.port ?? "none"} /{" "}
                    {service.requiredForPromotion ? "required" : "optional"} /{" "}
                    {service.healthCheckPath ?? "tcp health check"}
                  </p>
                </div>
              ))
            ) : (
              <p className="px-3 py-3 text-xs text-muted-foreground">
                No services.
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function projectWebhookUrl(projectId: string): string {
  if (typeof window === "undefined") {
    return `/api/projects/${projectId}/webhooks/github`;
  }

  return `${window.location.origin}/api/projects/${projectId}/webhooks/github`;
}

function DeploymentHistory({
  activeDeploymentId,
  busyDeploymentId,
  canDeploy,
  deployments,
  projectKind,
  onCancel,
  onRollback,
  onSelect,
}: {
  activeDeploymentId: string | null;
  busyDeploymentId: string | null;
  canDeploy: boolean;
  deployments: Deployment[];
  projectKind: string;
  onCancel: (deployment: Deployment) => void;
  onRollback: (deployment: Deployment) => void;
  onSelect: (id: string) => void;
}) {
  return (
    <section className="overflow-hidden rounded-md border border-border bg-background">
      <header className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <ArrowClockwise size={14} className="text-muted-foreground" />
          <h2 className="text-xs font-semibold text-foreground">
            Deployment history
          </h2>
        </div>
        <span className="font-mono text-[10px] text-muted-foreground">
          {deployments.length} entries
        </span>
      </header>

      {deployments.length === 0 ? (
        <div className="px-4 py-8 text-center text-sm text-muted-foreground">
          No deployments yet.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-border">
                <Th>ID</Th>
                <Th>Commit</Th>
                <Th>Status</Th>
                <Th>Runtime</Th>
                <Th>Ref</Th>
                <Th align="right">Actions</Th>
                <Th align="right">Updated</Th>
              </tr>
            </thead>
            <tbody>
              {deployments.map((deployment) => (
                <tr
                  key={deployment.id}
                  onClick={() => onSelect(deployment.id)}
                  className={[
                    "h-11 cursor-pointer border-b border-border transition-colors last:border-b-0 hover:bg-secondary/40",
                    activeDeploymentId === deployment.id ? "bg-secondary/70" : "",
                  ].join(" ")}
                >
                  <td className="px-4 py-2 font-mono text-[11px] text-muted-foreground">
                    {shortId(deployment.id)}
                  </td>
                  <td className="px-4 py-2">
                    <span className="inline-flex items-center gap-1 font-mono text-xs text-foreground">
                      <GitCommit size={12} />
                      {shortSha(deployment.commitSha)}
                    </span>
                  </td>
                  <td className="px-4 py-2">
                    <DeploymentStatusBadge status={deployment.status} />
                  </td>
                  <td className="px-4 py-2 font-mono text-xs text-muted-foreground">
                    {deployment.deployServerName
                      ? `${deployment.deployServerName} / `
                      : ""}
                    {deployment.hostPort ? `:${deployment.hostPort}` : "pending"}
                  </td>
                  <td className="max-w-32 truncate px-4 py-2 font-mono text-xs text-muted-foreground">
                    {deployment.gitRef ?? "default"}
                  </td>
                  <td
                    className="px-4 py-2 text-right"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <div className="inline-flex items-center gap-1">
                      {canDeploy && isCancelable(deployment) ? (
                        <button
                          type="button"
                          onClick={() => onCancel(deployment)}
                          disabled={busyDeploymentId === deployment.id}
                          className="rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {busyDeploymentId === deployment.id
                            ? "Canceling"
                            : "Cancel"}
                        </button>
                      ) : null}
                      {canDeploy &&
                      projectKind === "git" &&
                      deployment.status === "running" &&
                      deployment.commitSha ? (
                        <button
                          type="button"
                          onClick={() => onRollback(deployment)}
                          className="rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                        >
                          Rollback
                        </button>
                      ) : null}
                    </div>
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

function isCancelable(deployment: Deployment): boolean {
  return (
    !deployment.cancellationRequestedAt &&
    ["queued", "cloning", "building", "deploying"].includes(deployment.status)
  );
}

function ProjectAnalytics({ entries }: { entries: ProjectAnalyticsEntry[] }) {
  const total = entries.length;
  const success = entries.filter(
    (entry) => entry.status !== null && entry.status < 400,
  ).length;
  const errors = entries.filter(
    (entry) => entry.status !== null && entry.status >= 400,
  ).length;
  const latencyEntries = entries.filter((entry) => entry.latency !== null);
  const averageLatency =
    latencyEntries.length > 0
      ? latencyEntries.reduce((sum, entry) => sum + (entry.latency ?? 0), 0) /
        latencyEntries.length
      : null;

  return (
    <section className="overflow-hidden rounded-md border border-border bg-background">
      <header className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <ChartLine size={14} className="text-muted-foreground" />
          <h2 className="text-xs font-semibold text-foreground">
            Edge analytics
          </h2>
        </div>
        <span className="font-mono text-[10px] text-muted-foreground">
          {total} requests
        </span>
      </header>

      <div className="grid grid-cols-1 border-b border-border sm:grid-cols-4">
        <AnalyticsMetric label="Requests" value={String(total)} />
        <AnalyticsMetric label="Success" value={String(success)} />
        <AnalyticsMetric label="Errors" value={String(errors)} />
        <AnalyticsMetric
          label="Avg latency"
          value={averageLatency === null ? "n/a" : formatLatency(averageLatency)}
        />
      </div>

      {entries.length === 0 ? (
        <div className="px-4 py-8 text-center text-sm text-muted-foreground">
          No Caddy access logs yet. New requests appear after the next running
          deployment wires the project domain.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-border">
                <Th>Time</Th>
                <Th>Host</Th>
                <Th>Path</Th>
                <Th>Status</Th>
                <Th>Latency</Th>
                <Th>IP</Th>
                <Th>User agent</Th>
              </tr>
            </thead>
            <tbody>
              {entries.slice(0, 25).map((entry, index) => (
                <tr
                  key={`${entry.timestamp}-${index}`}
                  className="border-b border-border last:border-b-0"
                >
                  <td className="whitespace-nowrap px-4 py-2 font-mono text-[11px] text-muted-foreground">
                    {formatRelativeTime(entry.timestamp)}
                  </td>
                  <td className="max-w-36 truncate px-4 py-2 font-mono text-xs text-foreground">
                    {entry.host}
                  </td>
                  <td className="max-w-48 truncate px-4 py-2 font-mono text-xs text-foreground">
                    {entry.path}
                  </td>
                  <td className="px-4 py-2">
                    <StatusCode value={entry.status} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-2 font-mono text-xs text-muted-foreground">
                    {entry.latency === null ? "n/a" : formatLatency(entry.latency)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2 font-mono text-xs text-muted-foreground">
                    {entry.ip ?? "unknown"}
                  </td>
                  <td className="max-w-64 truncate px-4 py-2 text-xs text-muted-foreground">
                    {entry.userAgent ?? "unknown"}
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

function AnalyticsMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-border px-4 py-3 sm:border-r sm:last:border-r-0">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="mt-1 font-mono text-lg font-semibold text-foreground">
        {value}
      </p>
    </div>
  );
}

function StatusCode({ value }: { value: number | null }) {
  const isError = value !== null && value >= 400;

  return (
    <span
      className={[
        "inline-flex rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium",
        isError
          ? "border-destructive/30 bg-destructive/10 text-destructive"
          : "border-chart-2/30 bg-chart-2/10 text-chart-2",
      ].join(" ")}
    >
      {value ?? "n/a"}
    </span>
  );
}

function formatLatency(seconds: number): string {
  if (seconds < 1) {
    return `${Math.round(seconds * 1000)}ms`;
  }

  return `${seconds.toFixed(2)}s`;
}

function DeploymentLogs({ deployment }: { deployment: Deployment | null }) {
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
    requestAnimationFrame(() => {
      if (logRef.current) {
        logRef.current.scrollTop = logRef.current.scrollHeight;
      }
    });
  });

  const displayLogs = deployment
    ? (deployment.logs || "") + (streamedChunks[deployment.id] ?? "")
    : "";

  return (
    <section className="overflow-hidden rounded-md border border-border bg-background">
      <header className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <Terminal size={14} className="text-muted-foreground" />
          <h2 className="text-xs font-semibold text-foreground">
            Deployment logs
          </h2>
        </div>
        <span className="font-mono text-[10px] text-muted-foreground">
          {deployment ? shortId(deployment.id) : "none"}
        </span>
      </header>
      <pre
        ref={logRef}
        className="max-h-[460px] min-h-64 overflow-auto bg-black p-4 font-mono text-[11px] leading-relaxed text-green-400"
      >
        {displayLogs || "No logs yet."}
      </pre>
    </section>
  );
}

function StatusPanel({
  endpoint,
  project,
  status,
}: {
  endpoint: string | null;
  project: Project;
  status: DeploymentStatus;
}) {
  return (
    <section className="rounded-md border border-border bg-background p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
          Current state
        </h2>
        <DeploymentStatusBadge status={status} />
      </div>

      <div className="mt-4 flex flex-col gap-3">
        {endpoint ? <EndpointRow label="Primary URL" url={endpoint} /> : null}
        <Field label="Project created" value={formatDateTime(project.createdAt)} />
        <Field label="Last updated" value={formatDateTime(project.updatedAt)} />
      </div>
    </section>
  );
}

function RuntimePanel({
  deployment,
  project,
}: {
  deployment: Deployment | null;
  project: Project;
}) {
  const directUrl = deployment ? deploymentUrl(deployment) : null;

  return (
    <section className="rounded-md border border-border bg-background p-5">
      <div className="flex items-center gap-2">
        <Globe size={14} className="text-muted-foreground" />
        <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
          Runtime
        </h2>
      </div>
      <div className="mt-4 flex flex-col gap-3">
        {directUrl ? <EndpointRow label="Direct runtime" url={directUrl} /> : null}
        {project.url ? <EndpointRow label="Project domain" url={project.url} /> : null}
        <Field
          label="Container"
          value={deployment?.containerName ?? "Not running yet"}
        />
        <Field
          label="Build server"
          value={deployment?.buildServerName ?? project.defaultBuildServerName ?? "Default"}
        />
        <Field
          label="Deploy server"
          value={deployment?.deployServerName ?? project.defaultDeployServerName ?? "Default"}
        />
        <Field label="Image" value={deployment?.imageTag ?? "Pending"} />
      </div>
    </section>
  );
}

function EndpointRow({ label, url }: { label: string; url: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  }

  return (
    <div className="rounded-md border border-border bg-secondary/20 p-3">
      <div className="flex items-center gap-2">
        <span className="text-[11px] font-medium text-muted-foreground">
          {label}
        </span>
        <button
          type="button"
          onClick={() => void copy()}
          className="ml-auto rounded-sm p-1 text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
          aria-label={`Copy ${label}`}
        >
          <Copy size={12} weight={copied ? "fill" : "regular"} />
        </button>
      </div>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-1 flex min-w-0 items-center gap-1 font-mono text-xs text-foreground hover:underline"
      >
        <span className="truncate">{url}</span>
        <ArrowUpRight size={10} className="shrink-0" />
      </a>
    </div>
  );
}

function EditProjectDialog({
  project,
  serverNodes,
  onClose,
  onSaved,
}: {
  project: Project;
  serverNodes: ServerNode[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<ProjectFormState>(() => ({
    name: project.name,
    repositoryUrl: project.repositoryUrl,
    branch: project.branch,
    rootDirectory: project.rootDirectory,
    buildCommand: project.buildCommand,
    startCommand: project.startCommand,
    environmentVariables: project.environmentVariables,
    port: String(project.port),
    domain: project.domain ?? "",
    defaultBuildServerId: project.defaultBuildServerId ?? "",
    defaultDeployServerId: project.defaultDeployServerId ?? "",
  }));
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  function updateField(field: keyof ProjectFormState, value: string) {
    setForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  async function saveProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      await apiFetch<Project>(`/projects/${project.id}`, {
        method: "PATCH",
        body: JSON.stringify(projectPayload(form)),
      });

      onSaved();
      onClose();
    } catch (err) {
      setError(errorMessage(err, "Unable to update project."));
      setIsSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-background/80 px-4 py-10 backdrop-blur-sm">
      <form
        onSubmit={saveProject}
        className="flex w-full max-w-2xl flex-col gap-5 rounded-md border border-border bg-background p-5 shadow-xl"
      >
        <header className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              Edit Project
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              New settings apply to the next deployment.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-8 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            aria-label="Close"
          >
            <X size={14} />
          </button>
        </header>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <FormField
            label="Name"
            value={form.name}
            onChange={(event) => updateField("name", event.target.value)}
            required
          />
          <FormField
            label="Repository URL"
            value={form.repositoryUrl}
            onChange={(event) =>
              updateField("repositoryUrl", event.target.value)
            }
            required
          />
          <FormField
            label="Root directory"
            value={form.rootDirectory}
            onChange={(event) =>
              updateField("rootDirectory", event.target.value)
            }
          />
          <FormField
            label="Branch or ref"
            value={form.branch}
            onChange={(event) => updateField("branch", event.target.value)}
            placeholder="main"
          />
          <FormField
            label="Domain"
            value={form.domain}
            onChange={(event) => updateField("domain", event.target.value)}
            required
          />
          <FormField
            label="Build command"
            value={form.buildCommand}
            onChange={(event) => updateField("buildCommand", event.target.value)}
            required
          />
          <FormField
            label="Start command"
            value={form.startCommand}
            onChange={(event) => updateField("startCommand", event.target.value)}
            required
          />
          <FormField
            label="Container port"
            type="number"
            min={1}
            max={65535}
            value={form.port}
            onChange={(event) => updateField("port", event.target.value)}
            required
          />
          <ServerSelect
            label="Default build server"
            nodes={serverNodes.filter((node) =>
              node.capabilities.includes("build"),
            )}
            value={form.defaultBuildServerId}
            onChange={(value) => updateField("defaultBuildServerId", value)}
          />
          <ServerSelect
            label="Default deploy server"
            nodes={serverNodes.filter((node) =>
              node.capabilities.includes("deploy"),
            )}
            value={form.defaultDeployServerId}
            onChange={(value) => updateField("defaultDeployServerId", value)}
          />
        </div>

        <EnvVarEditor
          id="edit-env"
          value={form.environmentVariables}
          onChange={(value) => updateField("environmentVariables", value)}
        />

        {error ? <FormAlert message={error} /> : null}

        <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting ? (
              <CircleNotch size={14} className="animate-spin" />
            ) : null}
            Save Changes
          </button>
        </div>
      </form>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <span className="truncate font-mono text-xs text-foreground">{value}</span>
    </div>
  );
}

function LoadingState() {
  return (
    <section className="flex min-h-[520px] items-center justify-center rounded-md border border-border bg-background">
      <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
        <CircleNotch size={14} className="animate-spin" />
        Loading project
      </span>
    </section>
  );
}

function projectPayload(form: ProjectFormState): Record<string, unknown> {
  return {
    name: form.name.trim(),
    repositoryUrl: form.repositoryUrl.trim(),
    branch: form.branch.trim(),
    rootDirectory: form.rootDirectory.trim() || ".",
    buildCommand: form.buildCommand.trim(),
    startCommand: form.startCommand.trim(),
    environmentVariables: form.environmentVariables,
    port: Number(form.port),
    domain: form.domain.trim(),
    defaultBuildServerId: form.defaultBuildServerId.trim() || null,
    defaultDeployServerId: form.defaultDeployServerId.trim() || null,
  };
}
