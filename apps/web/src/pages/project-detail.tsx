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
import {
  useDeploymentLogs,
  useServiceReleaseLogs,
} from "@/lib/use-deployment-logs";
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

type ReleaseGroupStatus =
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

type ServiceReleaseStatus =
  | "queued"
  | "building"
  | "build_failed"
  | "deploying"
  | "health_checking"
  | "healthy"
  | "failed"
  | "running"
  | "stopped";

type ServiceRelease = {
  id: string;
  releaseGroupId: string;
  projectServiceId: string;
  serviceName: string;
  serviceSlug: string;
  requiredForPromotion: boolean;
  isPublic: boolean;
  status: ServiceReleaseStatus;
  imageTag: string | null;
  commitSha: string | null;
  swarmServiceName: string | null;
  runtimeHost: string | null;
  runtimePort: number | null;
  previewDomain: string | null;
  logs: string;
  logsPrunedAt: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
};

type ReleaseGroup = {
  id: string;
  projectId: string;
  environmentId: string;
  status: ReleaseGroupStatus;
  triggeredByUserId: string | null;
  commitSelection: string;
  environmentSnapshot: string;
  manualPromotionWarningAcceptedAt: string | null;
  activatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  serviceReleases: ServiceRelease[];
};

type ServiceReleaseLogsResponse = {
  logs: string;
  logsPrunedAt: string | null;
};

type ProjectRouteKind = "primary" | "custom" | "preview" | "dashboard";
type ProjectRouteTargetType = "service_release" | "static_response";

type ProjectRoute = {
  id: string;
  projectId: string | null;
  environmentId: string | null;
  projectServiceId: string | null;
  serviceReleaseId: string | null;
  hostname: string;
  kind: ProjectRouteKind;
  targetType: ProjectRouteTargetType;
  targetHost: string | null;
  targetPort: number | null;
  staticResponse: string | null;
  createdAt: string;
  updatedAt: string;
};

type MarketplaceResourceKind =
  | "postgres"
  | "mysql"
  | "redis"
  | "mongo"
  | "minio"
  | "custom";

type MarketplaceResource = {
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
  createdAt: string;
  updatedAt: string;
};

type BackupPolicy = {
  id: string;
  resourceId: string;
  targetId: string | null;
  schedule: string;
  timezone: string;
  retentionCount: number;
  retentionDays: number;
  enabled: boolean;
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
  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState<
    string | null
  >(null);
  const [releaseGroups, setReleaseGroups] = useState<ReleaseGroup[]>([]);
  const [routes, setRoutes] = useState<ProjectRoute[]>([]);
  const [resources, setResources] = useState<MarketplaceResource[]>([]);
  const [backupPoliciesByResourceId, setBackupPoliciesByResourceId] = useState<
    Record<string, BackupPolicy[]>
  >({});
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [serverNodes, setServerNodes] = useState<ServerNode[]>([]);
  const [manualBuildServerId, setManualBuildServerId] = useState("");
  const [manualDeployServerId, setManualDeployServerId] = useState("");
  const [analytics, setAnalytics] = useState<ProjectAnalyticsEntry[]>([]);
  const [activeDeploymentId, setActiveDeploymentId] = useState<string | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [releaseGroupError, setReleaseGroupError] = useState<string | null>(
    null,
  );
  const [environmentAssetsError, setEnvironmentAssetsError] = useState<
    string | null
  >(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isReleaseGroupLoading, setIsReleaseGroupLoading] = useState(false);
  const [isEnvironmentAssetsLoading, setIsEnvironmentAssetsLoading] =
    useState(false);
  const [isDeploying, setIsDeploying] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [busyDeploymentId, setBusyDeploymentId] = useState<string | null>(null);
  const [busyReleaseAction, setBusyReleaseAction] = useState<string | null>(
    null,
  );
  const [pendingPartialPromotion, setPendingPartialPromotion] =
    useState<ReleaseGroup | null>(null);
  const [showEdit, setShowEdit] = useState(false);
  const canDeployProject = hasPermission("projects:deploy");
  const canEditProject = hasPermission("projects:edit");
  const canDeleteProject = hasPermission("projects:delete");
  const canViewLogs = hasPermission("logs:view");
  const canViewMarketplace = hasPermission("marketplace:view");
  const canInstallMarketplace = hasPermission("marketplace:install");
  const canCreateRoutes =
    canEditProject && hasPermission("domains:create");
  const canDeleteRoutes =
    canEditProject && hasPermission("domains:delete");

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
      setSelectedEnvironmentId((current) => {
        if (
          current &&
          nextEnvironments.some((environment) => environment.id === current)
        ) {
          return current;
        }

        return nextEnvironments[0]?.id ?? null;
      });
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
      setReleaseGroups([]);
      setRoutes([]);
      setResources([]);
      setBackupPoliciesByResourceId({});
      setSelectedEnvironmentId(null);
    } finally {
      setIsLoading(false);
    }
  }, [canViewLogs, id]);

  const loadReleaseGroups = useCallback(async () => {
    if (!id || !selectedEnvironmentId) {
      setReleaseGroups([]);
      setReleaseGroupError(null);
      setIsReleaseGroupLoading(false);
      return;
    }

    setIsReleaseGroupLoading(true);

    try {
      const nextReleaseGroups = await apiFetch<ReleaseGroup[]>(
        `/projects/${id}/environments/${selectedEnvironmentId}/release-groups`,
      );
      setReleaseGroups(nextReleaseGroups);
      setReleaseGroupError(null);
    } catch (err) {
      setReleaseGroupError(
        errorMessage(err, "Unable to load release groups."),
      );
      setReleaseGroups([]);
    } finally {
      setIsReleaseGroupLoading(false);
    }
  }, [id, selectedEnvironmentId]);

  const loadEnvironmentAssets = useCallback(async () => {
    if (!id || !selectedEnvironmentId) {
      setRoutes([]);
      setResources([]);
      setBackupPoliciesByResourceId({});
      setEnvironmentAssetsError(null);
      setIsEnvironmentAssetsLoading(false);
      return;
    }

    setIsEnvironmentAssetsLoading(true);

    try {
      const [nextRoutes, nextResources] = await Promise.all([
        apiFetch<ProjectRoute[]>(
          `/projects/${id}/environments/${selectedEnvironmentId}/routes`,
        ),
        canViewMarketplace
          ? apiFetch<MarketplaceResource[]>(
              `/projects/${id}/environments/${selectedEnvironmentId}/resources`,
            )
          : Promise.resolve([]),
      ]);

      const policyEntries = canViewMarketplace
        ? await Promise.all(
            nextResources.map(async (resource) => {
              try {
                const policies = await apiFetch<BackupPolicy[]>(
                  `/projects/${id}/environments/${selectedEnvironmentId}/resources/${resource.id}/backup-policies`,
                );
                return [resource.id, policies] as const;
              } catch {
                return [resource.id, []] as const;
              }
            }),
          )
        : [];

      setRoutes(nextRoutes);
      setResources(nextResources);
      setBackupPoliciesByResourceId(Object.fromEntries(policyEntries));
      setEnvironmentAssetsError(null);
    } catch (err) {
      setEnvironmentAssetsError(
        errorMessage(err, "Unable to load environment routes and resources."),
      );
      setRoutes([]);
      setResources([]);
      setBackupPoliciesByResourceId({});
    } finally {
      setIsEnvironmentAssetsLoading(false);
    }
  }, [canViewMarketplace, id, selectedEnvironmentId]);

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
    void loadReleaseGroups();
    const intervalId = window.setInterval(
      () => void loadReleaseGroups(),
      POLL_INTERVAL_MS,
    );
    return () => window.clearInterval(intervalId);
  }, [loadReleaseGroups]);

  useEffect(() => {
    void loadEnvironmentAssets();
    const intervalId = window.setInterval(
      () => void loadEnvironmentAssets(),
      POLL_INTERVAL_MS * 2,
    );
    return () => window.clearInterval(intervalId);
  }, [loadEnvironmentAssets]);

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

  async function createReleaseGroup() {
    if (!id || !selectedEnvironmentId || !canDeployProject || busyReleaseAction) {
      return;
    }

    setBusyReleaseAction("create");
    setReleaseGroupError(null);

    try {
      await apiFetch<ReleaseGroup>(
        `/projects/${id}/environments/${selectedEnvironmentId}/release-groups`,
        {
          method: "POST",
          body: JSON.stringify({}),
        },
      );
      await loadReleaseGroups();
    } catch (err) {
      setReleaseGroupError(
        errorMessage(err, "Unable to start release group."),
      );
    } finally {
      setBusyReleaseAction(null);
    }
  }

  async function mutateReleaseGroup(
    releaseGroup: ReleaseGroup,
    action: "promote" | "discard" | "cancel",
    options: { acceptPartialPromotionWarning?: boolean } = {},
  ) {
    if (!id || !selectedEnvironmentId || !canDeployProject || busyReleaseAction) {
      return;
    }

    setBusyReleaseAction(`${action}:${releaseGroup.id}`);
    setReleaseGroupError(null);

    try {
      const init: RequestInit = { method: "POST" };
      if (action === "promote") {
        init.body = JSON.stringify({
          acceptPartialPromotionWarning:
            options.acceptPartialPromotionWarning ?? false,
        });
      }

      await apiFetch<ReleaseGroup>(
        `/projects/${id}/environments/${selectedEnvironmentId}/release-groups/${releaseGroup.id}/${action}`,
        init,
      );
      setPendingPartialPromotion(null);
      await loadReleaseGroups();
    } catch (err) {
      setReleaseGroupError(errorMessage(err, `Unable to ${action} release.`));
    } finally {
      setBusyReleaseAction(null);
    }
  }

  function promoteReleaseGroup(releaseGroup: ReleaseGroup) {
    if (needsPartialPromotionWarning(releaseGroup)) {
      setPendingPartialPromotion(releaseGroup);
      return;
    }

    void mutateReleaseGroup(releaseGroup, "promote");
  }

  async function mutateServiceRelease(
    releaseGroup: ReleaseGroup,
    serviceRelease: ServiceRelease,
    action: "retry" | "stop",
  ) {
    if (!id || !selectedEnvironmentId || !canDeployProject || busyReleaseAction) {
      return;
    }

    setBusyReleaseAction(`${action}:${serviceRelease.id}`);
    setReleaseGroupError(null);

    try {
      await apiFetch<ReleaseGroup>(
        `/projects/${id}/environments/${selectedEnvironmentId}/release-groups/${releaseGroup.id}/service-releases/${serviceRelease.id}/${action}`,
        { method: "POST" },
      );
      await loadReleaseGroups();
    } catch (err) {
      setReleaseGroupError(
        errorMessage(err, `Unable to ${action} service release.`),
      );
    } finally {
      setBusyReleaseAction(null);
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
  const selectedEnvironment =
    environments.find((environment) => environment.id === selectedEnvironmentId) ??
    environments[0] ??
    null;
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
            canEdit={canEditProject}
            environments={environments}
            selectedEnvironmentId={selectedEnvironment?.id ?? null}
            services={services}
            onEnvironmentSaved={() => void loadData()}
            onSelectEnvironment={setSelectedEnvironmentId}
          />
          <ReleaseGroupsPanel
            busyAction={busyReleaseAction}
            canDeploy={canDeployProject}
            canViewLogs={canViewLogs}
            environment={selectedEnvironment}
            error={releaseGroupError}
            isLoading={isReleaseGroupLoading}
            projectId={project.id}
            releaseGroups={releaseGroups}
            onCancel={(releaseGroup) =>
              void mutateReleaseGroup(releaseGroup, "cancel")
            }
            onCreate={() => void createReleaseGroup()}
            onDiscard={(releaseGroup) =>
              void mutateReleaseGroup(releaseGroup, "discard")
            }
            onPromote={promoteReleaseGroup}
            onRetryService={(releaseGroup, serviceRelease) =>
              void mutateServiceRelease(releaseGroup, serviceRelease, "retry")
            }
            onStopService={(releaseGroup, serviceRelease) =>
              void mutateServiceRelease(releaseGroup, serviceRelease, "stop")
            }
          />
          <EnvironmentAssetsPanel
            backupPoliciesByResourceId={backupPoliciesByResourceId}
            canCreateRoutes={canCreateRoutes}
            canDeleteRoutes={canDeleteRoutes}
            canInstallMarketplace={canInstallMarketplace}
            canViewMarketplace={canViewMarketplace}
            environment={selectedEnvironment}
            error={environmentAssetsError}
            isLoading={isEnvironmentAssetsLoading}
            projectId={project.id}
            releaseGroups={releaseGroups}
            resources={resources}
            routes={routes}
            services={services}
            onReload={() => void loadEnvironmentAssets()}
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

      {pendingPartialPromotion ? (
        <PartialPromotionDialog
          isSubmitting={
            busyReleaseAction === `promote:${pendingPartialPromotion.id}`
          }
          releaseGroup={pendingPartialPromotion}
          onClose={() => setPendingPartialPromotion(null)}
          onConfirm={() =>
            void mutateReleaseGroup(pendingPartialPromotion, "promote", {
              acceptPartialPromotionWarning: true,
            })
          }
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
  copyValue?: string | undefined;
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
  if (!deployment.logs && deployment.logsPrunedAt) {
    return "Logs were pruned by retention policy.";
  }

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
  canEdit,
  environments,
  selectedEnvironmentId,
  services,
  onEnvironmentSaved,
  onSelectEnvironment,
}: {
  canEdit: boolean;
  environments: ProjectEnvironment[];
  selectedEnvironmentId: string | null;
  services: ProjectService[];
  onEnvironmentSaved: () => void;
  onSelectEnvironment: (environmentId: string) => void;
}) {
  const selectedEnvironment =
    environments.find((environment) => environment.id === selectedEnvironmentId) ??
    environments[0] ??
    null;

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
                <button
                  type="button"
                  key={environment.id}
                  onClick={() => onSelectEnvironment(environment.id)}
                  className={[
                    "grid w-full grid-cols-[1fr_auto] gap-3 border-b border-border px-3 py-2 text-left transition-colors last:border-b-0 hover:bg-secondary/40",
                    selectedEnvironment?.id === environment.id
                      ? "bg-secondary/60"
                      : "",
                  ].join(" ")}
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
                </button>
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

      {selectedEnvironment ? (
        <EnvironmentSettingsForm
          canEdit={canEdit}
          environment={selectedEnvironment}
          onSaved={onEnvironmentSaved}
        />
      ) : null}
    </section>
  );
}

function EnvironmentSettingsForm({
  canEdit,
  environment,
  onSaved,
}: {
  canEdit: boolean;
  environment: ProjectEnvironment;
  onSaved: () => void;
}) {
  const [form, setForm] = useState(() => environmentFormState(environment));
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    setForm(environmentFormState(environment));
    setError(null);
  }, [environment]);

  function updateField(field: keyof EnvironmentFormState, value: string) {
    setForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  async function saveEnvironment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canEdit || isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      await apiFetch<ProjectEnvironment>(
        `/projects/${environment.projectId}/environments/${environment.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            name: form.name.trim(),
            environmentVariables: form.environmentVariables,
            releaseRetentionCount: Number(form.releaseRetentionCount),
            imageRetentionCount: Number(form.imageRetentionCount),
            logRetentionDays: Number(form.logRetentionDays),
          }),
        },
      );
      onSaved();
    } catch (err) {
      setError(errorMessage(err, "Unable to update environment."));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={saveEnvironment}
      className="mt-5 border-t border-border pt-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-xs font-semibold text-foreground">
            Environment settings
          </h3>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {environment.slug} updates apply to future release groups.
          </p>
        </div>
        {canEdit ? (
          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex h-8 items-center justify-center gap-2 rounded-md bg-foreground px-3 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting ? (
              <CircleNotch size={13} className="animate-spin" />
            ) : null}
            Save environment
          </button>
        ) : null}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-4">
        <FormField
          label="Name"
          value={form.name}
          onChange={(event) => updateField("name", event.target.value)}
          readOnly={!canEdit}
          required
        />
        <FormField
          label="Release retention"
          type="number"
          min={1}
          max={100}
          value={form.releaseRetentionCount}
          onChange={(event) =>
            updateField("releaseRetentionCount", event.target.value)
          }
          readOnly={!canEdit}
          required
        />
        <FormField
          label="Image retention"
          type="number"
          min={1}
          max={100}
          value={form.imageRetentionCount}
          onChange={(event) =>
            updateField("imageRetentionCount", event.target.value)
          }
          readOnly={!canEdit}
          required
        />
        <FormField
          label="Log retention days"
          type="number"
          min={1}
          max={3650}
          value={form.logRetentionDays}
          onChange={(event) =>
            updateField("logRetentionDays", event.target.value)
          }
          readOnly={!canEdit}
          required
        />
      </div>

      <div className="mt-4">
        <EnvVarEditor
          id={`environment-env-${environment.id}`}
          readOnly={!canEdit}
          value={form.environmentVariables}
          onChange={(value) => updateField("environmentVariables", value)}
        />
      </div>

      {error ? <FormAlert message={error} /> : null}
    </form>
  );
}

type EnvironmentFormState = {
  name: string;
  environmentVariables: string;
  releaseRetentionCount: string;
  imageRetentionCount: string;
  logRetentionDays: string;
};

function environmentFormState(
  environment: ProjectEnvironment,
): EnvironmentFormState {
  return {
    name: environment.name,
    environmentVariables: environment.environmentVariables,
    releaseRetentionCount: String(environment.releaseRetentionCount),
    imageRetentionCount: String(environment.imageRetentionCount),
    logRetentionDays: String(environment.logRetentionDays),
  };
}

function ReleaseGroupsPanel({
  busyAction,
  canDeploy,
  canViewLogs,
  environment,
  error,
  isLoading,
  projectId,
  releaseGroups,
  onCancel,
  onCreate,
  onDiscard,
  onPromote,
  onRetryService,
  onStopService,
}: {
  busyAction: string | null;
  canDeploy: boolean;
  canViewLogs: boolean;
  environment: ProjectEnvironment | null;
  error: string | null;
  isLoading: boolean;
  projectId: string;
  releaseGroups: ReleaseGroup[];
  onCancel: (releaseGroup: ReleaseGroup) => void;
  onCreate: () => void;
  onDiscard: (releaseGroup: ReleaseGroup) => void;
  onPromote: (releaseGroup: ReleaseGroup) => void;
  onRetryService: (
    releaseGroup: ReleaseGroup,
    serviceRelease: ServiceRelease,
  ) => void;
  onStopService: (
    releaseGroup: ReleaseGroup,
    serviceRelease: ServiceRelease,
  ) => void;
}) {
  const [selectedReleaseGroupId, setSelectedReleaseGroupId] = useState<
    string | null
  >(null);
  const [selectedServiceReleaseId, setSelectedServiceReleaseId] = useState<
    string | null
  >(null);

  useEffect(() => {
    setSelectedReleaseGroupId((current) => {
      if (current && releaseGroups.some((group) => group.id === current)) {
        return current;
      }

      return releaseGroups[0]?.id ?? null;
    });
  }, [releaseGroups]);

  const selectedReleaseGroup =
    releaseGroups.find((group) => group.id === selectedReleaseGroupId) ??
    releaseGroups[0] ??
    null;

  useEffect(() => {
    setSelectedServiceReleaseId((current) => {
      if (
        current &&
        selectedReleaseGroup?.serviceReleases.some(
          (release) => release.id === current,
        )
      ) {
        return current;
      }

      return selectedReleaseGroup?.serviceReleases[0]?.id ?? null;
    });
  }, [selectedReleaseGroup]);

  const selectedServiceRelease =
    selectedReleaseGroup?.serviceReleases.find(
      (release) => release.id === selectedServiceReleaseId,
    ) ??
    selectedReleaseGroup?.serviceReleases[0] ??
    null;

  return (
    <section className="overflow-hidden rounded-md border border-border bg-background">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <Play size={14} className="text-muted-foreground" />
          <div>
            <h2 className="text-xs font-semibold text-foreground">
              Release groups
            </h2>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {environment
                ? `${environment.name} service release status`
                : "Select an environment to inspect releases."}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {isLoading ? (
            <CircleNotch size={14} className="animate-spin text-muted-foreground" />
          ) : null}
          {canDeploy && environment ? (
            <button
              type="button"
              onClick={onCreate}
              disabled={Boolean(busyAction)}
              className="inline-flex h-8 items-center justify-center gap-2 rounded-md bg-foreground px-3 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busyAction === "create" ? (
                <CircleNotch size={13} className="animate-spin" />
              ) : (
                <Play size={13} weight="fill" />
              )}
              New release
            </button>
          ) : null}
        </div>
      </header>

      {error ? (
        <div className="p-4">
          <FormAlert message={error} />
        </div>
      ) : null}

      {!environment ? (
        <div className="px-4 py-8 text-center text-sm text-muted-foreground">
          No environment is available for release groups.
        </div>
      ) : releaseGroups.length === 0 ? (
        <div className="px-4 py-8 text-center text-sm text-muted-foreground">
          No release groups yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 divide-y divide-border xl:grid-cols-[300px_1fr] xl:divide-x xl:divide-y-0">
          <div className="max-h-[620px] overflow-auto">
            {releaseGroups.map((releaseGroup) => (
              <button
                key={releaseGroup.id}
                type="button"
                onClick={() => setSelectedReleaseGroupId(releaseGroup.id)}
                className={[
                  "grid w-full grid-cols-[1fr_auto] gap-2 border-b border-border px-4 py-3 text-left transition-colors last:border-b-0 hover:bg-secondary/40",
                  selectedReleaseGroup?.id === releaseGroup.id
                    ? "bg-secondary/70"
                    : "",
                ].join(" ")}
              >
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-foreground">
                      {shortId(releaseGroup.id)}
                    </span>
                    <ReleaseStatusBadge status={releaseGroup.status} />
                  </span>
                  <span className="mt-1 block text-[11px] text-muted-foreground">
                    {releaseGroup.serviceReleases.length} services / updated{" "}
                    {formatRelativeTime(releaseGroup.updatedAt)}
                  </span>
                </span>
                {releaseGroup.status === "active" ? (
                  <CheckCircle size={15} weight="fill" className="text-chart-2" />
                ) : null}
              </button>
            ))}
          </div>

          {selectedReleaseGroup ? (
            <div className="min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-mono text-xs font-semibold text-foreground">
                      {selectedReleaseGroup.id}
                    </h3>
                    <ReleaseStatusBadge status={selectedReleaseGroup.status} />
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Created {formatDateTime(selectedReleaseGroup.createdAt)}
                    {selectedReleaseGroup.activatedAt
                      ? ` / active ${formatDateTime(selectedReleaseGroup.activatedAt)}`
                      : ""}
                  </p>
                </div>
                {canDeploy ? (
                  <ReleaseGroupActions
                    busyAction={busyAction}
                    releaseGroup={selectedReleaseGroup}
                    onCancel={onCancel}
                    onDiscard={onDiscard}
                    onPromote={onPromote}
                  />
                ) : null}
              </div>

              {needsPartialPromotionWarning(selectedReleaseGroup) ? (
                <div className="border-b border-border bg-destructive/5 px-4 py-3 text-xs text-destructive">
                  This release has failed required or optional services. Manual
                  promotion requires accepting the partial-release warning.
                </div>
              ) : null}

              <div className="grid grid-cols-1 divide-y divide-border lg:grid-cols-[360px_1fr] lg:divide-x lg:divide-y-0">
                <div className="max-h-[520px] overflow-auto">
                  {selectedReleaseGroup.serviceReleases.map((serviceRelease) => (
                    <div
                      key={serviceRelease.id}
                      className={[
                        "border-b border-border last:border-b-0",
                        selectedServiceRelease?.id === serviceRelease.id
                          ? "bg-secondary/50"
                          : "",
                      ].join(" ")}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedServiceReleaseId(serviceRelease.id)}
                        className="w-full px-4 py-3 text-left transition-colors hover:bg-secondary/40"
                      >
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-xs font-medium text-foreground">
                            {serviceRelease.serviceName}
                          </span>
                          <ServiceReleaseStatusBadge
                            status={serviceRelease.status}
                          />
                        </span>
                        <span className="mt-1 block truncate font-mono text-[11px] text-muted-foreground">
                          {serviceRelease.commitSha
                            ? shortSha(serviceRelease.commitSha)
                            : "pending commit"}{" "}
                          / {serviceRelease.isPublic ? "public" : "internal"} /{" "}
                          {serviceRelease.requiredForPromotion
                            ? "required"
                            : "optional"}
                        </span>
                        {serviceRelease.error ? (
                          <span className="mt-1 block truncate text-[11px] text-destructive">
                            {serviceRelease.error}
                          </span>
                        ) : null}
                      </button>
                      {canDeploy ? (
                        <div className="flex items-center gap-2 px-4 pb-3">
                          {canRetryServiceRelease(serviceRelease) ? (
                            <button
                              type="button"
                              onClick={() =>
                                onRetryService(
                                  selectedReleaseGroup,
                                  serviceRelease,
                                )
                              }
                              disabled={Boolean(busyAction)}
                              className="rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {busyAction === `retry:${serviceRelease.id}`
                                ? "Retrying"
                                : "Retry"}
                            </button>
                          ) : null}
                          {canStopServiceRelease(serviceRelease) ? (
                            <button
                              type="button"
                              onClick={() =>
                                onStopService(selectedReleaseGroup, serviceRelease)
                              }
                              disabled={Boolean(busyAction)}
                              className="rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {busyAction === `stop:${serviceRelease.id}`
                                ? "Stopping"
                                : "Stop"}
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>

                <ServiceReleaseLogViewer
                  canViewLogs={canViewLogs}
                  environmentId={environment.id}
                  projectId={projectId}
                  releaseGroupId={selectedReleaseGroup.id}
                  serviceRelease={selectedServiceRelease}
                />
              </div>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}

function ReleaseGroupActions({
  busyAction,
  releaseGroup,
  onCancel,
  onDiscard,
  onPromote,
}: {
  busyAction: string | null;
  releaseGroup: ReleaseGroup;
  onCancel: (releaseGroup: ReleaseGroup) => void;
  onDiscard: (releaseGroup: ReleaseGroup) => void;
  onPromote: (releaseGroup: ReleaseGroup) => void;
}) {
  const disabled = Boolean(busyAction);

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canPromoteReleaseGroup(releaseGroup) ? (
        <button
          type="button"
          onClick={() => onPromote(releaseGroup)}
          disabled={disabled}
          className="inline-flex h-8 items-center justify-center gap-2 rounded-md bg-foreground px-3 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busyAction === `promote:${releaseGroup.id}` ? (
            <CircleNotch size={13} className="animate-spin" />
          ) : (
            <CheckCircle size={13} weight="fill" />
          )}
          Promote
        </button>
      ) : null}
      {canCancelReleaseGroup(releaseGroup) ? (
        <button
          type="button"
          onClick={() => onCancel(releaseGroup)}
          disabled={disabled}
          className="inline-flex h-8 items-center justify-center gap-2 rounded-md border border-border px-3 text-xs text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
        >
          <X size={13} />
          Cancel
        </button>
      ) : null}
      {canDiscardReleaseGroup(releaseGroup) ? (
        <button
          type="button"
          onClick={() => onDiscard(releaseGroup)}
          disabled={disabled}
          className="inline-flex h-8 items-center justify-center gap-2 rounded-md border border-border px-3 text-xs text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Trash size={13} />
          Discard
        </button>
      ) : null}
    </div>
  );
}

function ServiceReleaseLogViewer({
  canViewLogs,
  environmentId,
  projectId,
  releaseGroupId,
  serviceRelease,
}: {
  canViewLogs: boolean;
  environmentId: string;
  projectId: string;
  releaseGroupId: string;
  serviceRelease: ServiceRelease | null;
}) {
  const logRef = useRef<HTMLPreElement>(null);
  const [logsResponse, setLogsResponse] =
    useState<ServiceReleaseLogsResponse | null>(null);
  const [streamedChunks, setStreamedChunks] = useState<Record<string, string>>(
    {},
  );
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const subscriptionIds = useMemo(
    () => (canViewLogs && serviceRelease ? [serviceRelease.id] : []),
    [canViewLogs, serviceRelease?.id],
  );

  useServiceReleaseLogs(subscriptionIds, (serviceReleaseId, chunk) => {
    setStreamedChunks((prev) => ({
      ...prev,
      [serviceReleaseId]: (prev[serviceReleaseId] ?? "") + chunk,
    }));
    requestAnimationFrame(() => {
      if (logRef.current) {
        logRef.current.scrollTop = logRef.current.scrollHeight;
      }
    });
  });

  useEffect(() => {
    if (!canViewLogs || !serviceRelease) {
      setLogsResponse(null);
      setError(null);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setError(null);

    apiFetch<ServiceReleaseLogsResponse>(
      `/projects/${projectId}/environments/${environmentId}/release-groups/${releaseGroupId}/service-releases/${serviceRelease.id}/logs`,
    )
      .then((logs) => {
        if (!cancelled) {
          setLogsResponse(logs);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(errorMessage(err, "Unable to load service logs."));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    canViewLogs,
    environmentId,
    projectId,
    releaseGroupId,
    serviceRelease?.id,
  ]);

  if (!serviceRelease) {
    return (
      <div className="flex min-h-80 items-center justify-center p-8 text-center text-sm text-muted-foreground">
        Select a service release to inspect logs.
      </div>
    );
  }

  if (!canViewLogs) {
    return (
      <div className="flex min-h-80 items-center justify-center p-8 text-center text-sm text-muted-foreground">
        You do not have permission to view service release logs.
      </div>
    );
  }

  const streamed = streamedChunks[serviceRelease.id] ?? "";
  const baseLogs = logsResponse?.logs ?? serviceRelease.logs ?? "";
  const displayLogs = baseLogs + streamed;
  const logsPrunedAt = logsResponse?.logsPrunedAt ?? serviceRelease.logsPrunedAt;

  return (
    <div className="min-w-0">
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Terminal size={14} className="text-muted-foreground" />
            <h3 className="truncate text-xs font-semibold text-foreground">
              {serviceRelease.serviceName} logs
            </h3>
          </div>
          <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
            {shortId(serviceRelease.id)}
          </p>
        </div>
        {isLoading ? (
          <CircleNotch size={14} className="animate-spin text-muted-foreground" />
        ) : null}
      </header>

      {error ? (
        <div className="p-4">
          <FormAlert message={error} />
        </div>
      ) : displayLogs ? (
        <pre
          ref={logRef}
          className="max-h-[460px] min-h-80 overflow-auto bg-black p-4 font-mono text-[11px] leading-relaxed text-green-400"
        >
          {displayLogs}
        </pre>
      ) : logsPrunedAt ? (
        <div className="flex min-h-80 items-center justify-center p-8 text-center text-sm text-muted-foreground">
          Logs were pruned by retention policy.
        </div>
      ) : (
        <div className="flex min-h-80 items-center justify-center p-8 text-center text-sm text-muted-foreground">
          No logs yet.
        </div>
      )}
    </div>
  );
}

function ReleaseStatusBadge({ status }: { status: ReleaseGroupStatus }) {
  return (
    <span
      className={[
        "inline-flex rounded-sm border px-1.5 py-0.5 font-mono text-[10px] uppercase",
        statusTone(status),
      ].join(" ")}
    >
      {releaseGroupStatusLabel(status)}
    </span>
  );
}

function ServiceReleaseStatusBadge({
  status,
}: {
  status: ServiceReleaseStatus;
}) {
  return (
    <span
      className={[
        "inline-flex rounded-sm border px-1.5 py-0.5 font-mono text-[10px] uppercase",
        statusTone(status),
      ].join(" ")}
    >
      {serviceReleaseStatusLabel(status)}
    </span>
  );
}

function statusTone(status: ReleaseGroupStatus | ServiceReleaseStatus): string {
  if (["active", "healthy", "running"].includes(status)) {
    return "border-chart-2/30 bg-chart-2/10 text-chart-2";
  }

  if (
    ["failed", "partial_failed", "build_failed", "stopped"].includes(status)
  ) {
    return "border-destructive/30 bg-destructive/10 text-destructive";
  }

  if (["partially_healthy", "superseded", "discarded"].includes(status)) {
    return "border-yellow-500/30 bg-yellow-500/10 text-yellow-600";
  }

  return "border-primary/30 bg-primary/10 text-primary";
}

function releaseGroupStatusLabel(status: ReleaseGroupStatus): string {
  return status.replaceAll("_", " ");
}

function serviceReleaseStatusLabel(status: ServiceReleaseStatus): string {
  return status.replaceAll("_", " ");
}

function canPromoteReleaseGroup(releaseGroup: ReleaseGroup): boolean {
  return ["healthy", "partially_healthy", "partial_failed", "failed"].includes(
    releaseGroup.status,
  );
}

function canDiscardReleaseGroup(releaseGroup: ReleaseGroup): boolean {
  return !["active", "discarded", "superseded"].includes(releaseGroup.status);
}

function canCancelReleaseGroup(releaseGroup: ReleaseGroup): boolean {
  return ["queued", "building", "deploying"].includes(releaseGroup.status);
}

function canRetryServiceRelease(serviceRelease: ServiceRelease): boolean {
  return ["build_failed", "failed"].includes(serviceRelease.status);
}

function canStopServiceRelease(serviceRelease: ServiceRelease): boolean {
  return ["queued", "building", "deploying", "health_checking"].includes(
    serviceRelease.status,
  );
}

function needsPartialPromotionWarning(releaseGroup: ReleaseGroup): boolean {
  return (
    ["partially_healthy", "partial_failed", "failed"].includes(
      releaseGroup.status,
    ) ||
    releaseGroup.serviceReleases.some(
      (serviceRelease) =>
        serviceRelease.requiredForPromotion &&
        ["build_failed", "failed", "stopped"].includes(serviceRelease.status),
    )
  );
}

function EnvironmentAssetsPanel({
  backupPoliciesByResourceId,
  canCreateRoutes,
  canDeleteRoutes,
  canInstallMarketplace,
  canViewMarketplace,
  environment,
  error,
  isLoading,
  projectId,
  releaseGroups,
  resources,
  routes,
  services,
  onReload,
}: {
  backupPoliciesByResourceId: Record<string, BackupPolicy[]>;
  canCreateRoutes: boolean;
  canDeleteRoutes: boolean;
  canInstallMarketplace: boolean;
  canViewMarketplace: boolean;
  environment: ProjectEnvironment | null;
  error: string | null;
  isLoading: boolean;
  projectId: string;
  releaseGroups: ReleaseGroup[];
  resources: MarketplaceResource[];
  routes: ProjectRoute[];
  services: ProjectService[];
  onReload: () => void;
}) {
  return (
    <section className="overflow-hidden rounded-md border border-border bg-background">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <Globe size={14} className="text-muted-foreground" />
          <div>
            <h2 className="text-xs font-semibold text-foreground">
              Routes and resources
            </h2>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {environment
                ? `${environment.name} domains, service targets, and stateful resources`
                : "Select an environment to manage routes and resources."}
            </p>
          </div>
        </div>
        {isLoading ? (
          <CircleNotch size={14} className="animate-spin text-muted-foreground" />
        ) : null}
      </header>

      {error ? (
        <div className="p-4">
          <FormAlert message={error} />
        </div>
      ) : null}

      {!environment ? (
        <div className="px-4 py-8 text-center text-sm text-muted-foreground">
          No environment is available for routes or resources.
        </div>
      ) : (
        <div className="grid grid-cols-1 divide-y divide-border xl:grid-cols-2 xl:divide-x xl:divide-y-0">
          <RoutesPanel
            canCreate={canCreateRoutes}
            canDelete={canDeleteRoutes}
            environment={environment}
            projectId={projectId}
            releaseGroups={releaseGroups}
            routes={routes}
            services={services}
            onReload={onReload}
          />
          <ResourcesPanel
            backupPoliciesByResourceId={backupPoliciesByResourceId}
            canInstall={canInstallMarketplace}
            canViewMarketplace={canViewMarketplace}
            environment={environment}
            projectId={projectId}
            resources={resources}
            onReload={onReload}
          />
        </div>
      )}
    </section>
  );
}

type RouteFormState = {
  hostname: string;
  kind: ProjectRouteKind;
  targetType: ProjectRouteTargetType;
  projectServiceId: string;
  serviceReleaseId: string;
  targetHost: string;
  targetPort: string;
  staticResponse: string;
};

function routeFormState(services: ProjectService[]): RouteFormState {
  return {
    hostname: "",
    kind: "custom",
    targetType: "service_release",
    projectServiceId: services.find((service) => service.isPublic)?.id ?? "",
    serviceReleaseId: "",
    targetHost: "",
    targetPort: "",
    staticResponse: "",
  };
}

function RoutesPanel({
  canCreate,
  canDelete,
  environment,
  projectId,
  releaseGroups,
  routes,
  services,
  onReload,
}: {
  canCreate: boolean;
  canDelete: boolean;
  environment: ProjectEnvironment;
  projectId: string;
  releaseGroups: ReleaseGroup[];
  routes: ProjectRoute[];
  services: ProjectService[];
  onReload: () => void;
}) {
  const [form, setForm] = useState<RouteFormState>(() =>
    routeFormState(services),
  );
  const [error, setError] = useState<string | null>(null);
  const [busyRouteId, setBusyRouteId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    setForm((current) => ({
      ...current,
      projectServiceId:
        current.projectServiceId ||
        services.find((service) => service.isPublic)?.id ||
        services[0]?.id ||
        "",
    }));
  }, [services]);

  const serviceReleaseOptions = useMemo(
    () =>
      releaseGroups.flatMap((releaseGroup) =>
        releaseGroup.serviceReleases.map((serviceRelease) => ({
          releaseGroup,
          serviceRelease,
        })),
      ),
    [releaseGroups],
  );

  function updateField<K extends keyof RouteFormState>(
    field: K,
    value: RouteFormState[K],
  ) {
    setForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  async function createRoute(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canCreate || isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      await apiFetch<ProjectRoute>(
        `/projects/${projectId}/environments/${environment.id}/routes`,
        {
          method: "POST",
          body: JSON.stringify(routePayload(form)),
        },
      );
      setForm(routeFormState(services));
      onReload();
    } catch (err) {
      setError(errorMessage(err, "Unable to create route."));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function deleteRoute(route: ProjectRoute) {
    if (!canDelete || busyRouteId) {
      return;
    }

    if (!window.confirm(`Delete route "${route.hostname}"?`)) {
      return;
    }

    setBusyRouteId(route.id);
    setError(null);

    try {
      await apiFetch<ProjectRoute>(
        `/projects/${projectId}/environments/${environment.id}/routes/${route.id}`,
        { method: "DELETE" },
      );
      onReload();
    } catch (err) {
      setError(errorMessage(err, "Unable to delete route."));
    } finally {
      setBusyRouteId(null);
    }
  }

  return (
    <div className="min-w-0 p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-xs font-semibold text-foreground">Routes</h3>
        <span className="font-mono text-[10px] text-muted-foreground">
          {routes.length} hosts
        </span>
      </div>

      {routes.length === 0 ? (
        <div className="mt-3 rounded-md border border-border px-3 py-6 text-center text-sm text-muted-foreground">
          No environment routes.
        </div>
      ) : (
        <div className="mt-3 overflow-hidden rounded-md border border-border">
          {routes.map((route) => (
            <div
              key={route.id}
              className="grid grid-cols-[1fr_auto] gap-3 border-b border-border px-3 py-2 last:border-b-0"
            >
              <div className="min-w-0">
                <div className="flex min-w-0 items-center gap-2">
                  <p className="truncate font-mono text-xs font-medium text-foreground">
                    {route.hostname}
                  </p>
                  <span className="rounded-sm border border-border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                    {route.kind}
                  </span>
                </div>
                <p className="mt-1 truncate text-[11px] text-muted-foreground">
                  {routeTargetLabel(route, services, releaseGroups)}
                </p>
              </div>
              {canDelete ? (
                <button
                  type="button"
                  onClick={() => void deleteRoute(route)}
                  disabled={Boolean(busyRouteId)}
                  className="self-center rounded-md border border-border p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
                  aria-label={`Delete ${route.hostname}`}
                >
                  {busyRouteId === route.id ? (
                    <CircleNotch size={13} className="animate-spin" />
                  ) : (
                    <Trash size={13} />
                  )}
                </button>
              ) : null}
            </div>
          ))}
        </div>
      )}

      {canCreate ? (
        <form onSubmit={createRoute} className="mt-4 border-t border-border pt-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <FormField
              label="Hostname"
              value={form.hostname}
              onChange={(event) => updateField("hostname", event.target.value)}
              placeholder="app.example.com"
              required
            />
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-xs font-medium text-foreground">Kind</span>
              <select
                value={form.kind}
                onChange={(event) =>
                  updateField("kind", event.target.value as ProjectRouteKind)
                }
                className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30"
              >
                <option value="custom">Custom</option>
                <option value="preview">Preview</option>
                <option value="dashboard">Dashboard</option>
                <option value="primary">Primary</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-xs font-medium text-foreground">Target</span>
              <select
                value={form.targetType}
                onChange={(event) =>
                  updateField(
                    "targetType",
                    event.target.value as ProjectRouteTargetType,
                  )
                }
                className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30"
              >
                <option value="service_release">Service release</option>
                <option value="static_response">Static response</option>
              </select>
            </label>

            {form.targetType === "service_release" ? (
              <>
                <label className="flex flex-col gap-1 text-sm">
                  <span className="text-xs font-medium text-foreground">
                    Service
                  </span>
                  <select
                    value={form.projectServiceId}
                    onChange={(event) =>
                      updateField("projectServiceId", event.target.value)
                    }
                    className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30"
                  >
                    <option value="">Select service</option>
                    {services.map((service) => (
                      <option key={service.id} value={service.id}>
                        {service.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm md:col-span-2">
                  <span className="text-xs font-medium text-foreground">
                    Specific release
                  </span>
                  <select
                    value={form.serviceReleaseId}
                    onChange={(event) =>
                      updateField("serviceReleaseId", event.target.value)
                    }
                    className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30"
                  >
                    <option value="">Use service target</option>
                    {serviceReleaseOptions.map(({ releaseGroup, serviceRelease }) => (
                      <option key={serviceRelease.id} value={serviceRelease.id}>
                        {serviceRelease.serviceName} / {shortId(releaseGroup.id)} /{" "}
                        {serviceReleaseStatusLabel(serviceRelease.status)}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            ) : (
              <>
                <FormField
                  label="Target host"
                  value={form.targetHost}
                  onChange={(event) =>
                    updateField("targetHost", event.target.value)
                  }
                  placeholder="127.0.0.1"
                />
                <FormField
                  label="Target port"
                  type="number"
                  min={1}
                  max={65535}
                  value={form.targetPort}
                  onChange={(event) =>
                    updateField("targetPort", event.target.value)
                  }
                />
                <label className="flex flex-col gap-1 text-sm md:col-span-2">
                  <span className="text-xs font-medium text-foreground">
                    Static response
                  </span>
                  <textarea
                    value={form.staticResponse}
                    onChange={(event) =>
                      updateField("staticResponse", event.target.value)
                    }
                    rows={3}
                    className="rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30"
                  />
                </label>
              </>
            )}
          </div>

          {error ? <FormAlert message={error} /> : null}

          <div className="mt-3 flex justify-end">
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex h-8 items-center justify-center gap-2 rounded-md bg-foreground px-3 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting ? (
                <CircleNotch size={13} className="animate-spin" />
              ) : null}
              Add route
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

function routePayload(form: RouteFormState): Record<string, unknown> {
  if (form.targetType === "static_response") {
    return {
      hostname: form.hostname.trim(),
      kind: form.kind,
      targetType: form.targetType,
      projectServiceId: null,
      serviceReleaseId: null,
      targetHost: form.targetHost.trim() || null,
      targetPort: form.targetPort ? Number(form.targetPort) : null,
      staticResponse: form.staticResponse.trim() || null,
    };
  }

  return {
    hostname: form.hostname.trim(),
    kind: form.kind,
    targetType: form.targetType,
    projectServiceId: form.projectServiceId || null,
    serviceReleaseId: form.serviceReleaseId || null,
    targetHost: null,
    targetPort: null,
    staticResponse: null,
  };
}

function routeTargetLabel(
  route: ProjectRoute,
  services: ProjectService[],
  releaseGroups: ReleaseGroup[],
): string {
  if (route.targetType === "static_response") {
    if (route.targetHost) {
      return `static proxy ${route.targetHost}${
        route.targetPort ? `:${route.targetPort}` : ""
      }`;
    }

    return "static response";
  }

  if (route.serviceReleaseId) {
    const serviceRelease = releaseGroups
      .flatMap((releaseGroup) => releaseGroup.serviceReleases)
      .find((release) => release.id === route.serviceReleaseId);

    if (serviceRelease) {
      return `${serviceRelease.serviceName} / ${shortId(serviceRelease.id)} / ${serviceReleaseStatusLabel(serviceRelease.status)}`;
    }
  }

  const service = services.find(
    (item) => item.id === route.projectServiceId,
  );
  return service ? `${service.name} service target` : "service target";
}

type ResourceFormState = {
  kind: MarketplaceResourceKind;
  name: string;
  internalHost: string;
  internalPort: string;
  config: string;
  backupEnabled: boolean;
};

function resourceFormState(): ResourceFormState {
  return {
    kind: "postgres",
    name: "",
    internalHost: "",
    internalPort: "",
    config: "{}",
    backupEnabled: true,
  };
}

type BackupPolicyFormState = {
  resourceId: string;
  schedule: string;
  timezone: string;
  retentionCount: string;
  retentionDays: string;
};

function backupPolicyFormState(resourceId = ""): BackupPolicyFormState {
  return {
    resourceId,
    schedule: "0 2 * * *",
    timezone: "UTC",
    retentionCount: "7",
    retentionDays: "30",
  };
}

function ResourcesPanel({
  backupPoliciesByResourceId,
  canInstall,
  canViewMarketplace,
  environment,
  projectId,
  resources,
  onReload,
}: {
  backupPoliciesByResourceId: Record<string, BackupPolicy[]>;
  canInstall: boolean;
  canViewMarketplace: boolean;
  environment: ProjectEnvironment;
  projectId: string;
  resources: MarketplaceResource[];
  onReload: () => void;
}) {
  const [resourceForm, setResourceForm] = useState<ResourceFormState>(() =>
    resourceFormState(),
  );
  const [policyForm, setPolicyForm] = useState<BackupPolicyFormState>(() =>
    backupPolicyFormState(),
  );
  const [error, setError] = useState<string | null>(null);
  const [busyResourceId, setBusyResourceId] = useState<string | null>(null);
  const [busyPolicyId, setBusyPolicyId] = useState<string | null>(null);
  const [isResourceSubmitting, setIsResourceSubmitting] = useState(false);
  const [isPolicySubmitting, setIsPolicySubmitting] = useState(false);

  useEffect(() => {
    setPolicyForm((current) => ({
      ...current,
      resourceId:
        current.resourceId && resources.some((item) => item.id === current.resourceId)
          ? current.resourceId
          : resources[0]?.id ?? "",
    }));
  }, [resources]);

  function updateResourceField<K extends keyof ResourceFormState>(
    field: K,
    value: ResourceFormState[K],
  ) {
    setResourceForm((current) => ({ ...current, [field]: value }));
  }

  function updatePolicyField<K extends keyof BackupPolicyFormState>(
    field: K,
    value: BackupPolicyFormState[K],
  ) {
    setPolicyForm((current) => ({ ...current, [field]: value }));
  }

  async function createResource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canInstall || isResourceSubmitting) {
      return;
    }

    setIsResourceSubmitting(true);
    setError(null);

    try {
      await apiFetch<MarketplaceResource>(
        `/projects/${projectId}/environments/${environment.id}/resources`,
        {
          method: "POST",
          body: JSON.stringify(resourcePayload(resourceForm)),
        },
      );
      setResourceForm(resourceFormState());
      onReload();
    } catch (err) {
      setError(errorMessage(err, "Unable to create resource."));
    } finally {
      setIsResourceSubmitting(false);
    }
  }

  async function deleteResource(resource: MarketplaceResource) {
    if (!canInstall || busyResourceId) {
      return;
    }

    if (!window.confirm(`Delete resource "${resource.name}"?`)) {
      return;
    }

    setBusyResourceId(resource.id);
    setError(null);

    try {
      await apiFetch<MarketplaceResource>(
        `/projects/${projectId}/environments/${environment.id}/resources/${resource.id}`,
        { method: "DELETE" },
      );
      onReload();
    } catch (err) {
      setError(errorMessage(err, "Unable to delete resource."));
    } finally {
      setBusyResourceId(null);
    }
  }

  async function createBackupPolicy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canInstall || isPolicySubmitting || !policyForm.resourceId) {
      return;
    }

    setIsPolicySubmitting(true);
    setError(null);

    try {
      await apiFetch<BackupPolicy>(
        `/projects/${projectId}/environments/${environment.id}/resources/${policyForm.resourceId}/backup-policies`,
        {
          method: "POST",
          body: JSON.stringify({
            targetId: null,
            schedule: policyForm.schedule.trim(),
            timezone: policyForm.timezone.trim() || "UTC",
            retentionCount: Number(policyForm.retentionCount),
            retentionDays: Number(policyForm.retentionDays),
            enabled: true,
          }),
        },
      );
      setPolicyForm(backupPolicyFormState(policyForm.resourceId));
      onReload();
    } catch (err) {
      setError(errorMessage(err, "Unable to create backup policy."));
    } finally {
      setIsPolicySubmitting(false);
    }
  }

  async function runBackupPolicy(
    resource: MarketplaceResource,
    policy: BackupPolicy,
  ) {
    if (!canInstall || busyPolicyId) {
      return;
    }

    setBusyPolicyId(policy.id);
    setError(null);

    try {
      await apiFetch(
        `/projects/${projectId}/environments/${environment.id}/resources/${resource.id}/backup-policies/${policy.id}/run`,
        { method: "POST" },
      );
      onReload();
    } catch (err) {
      setError(errorMessage(err, "Unable to run backup policy."));
    } finally {
      setBusyPolicyId(null);
    }
  }

  if (!canViewMarketplace) {
    return (
      <div className="flex min-h-80 items-center justify-center p-8 text-center text-sm text-muted-foreground">
        You do not have permission to view marketplace resources.
      </div>
    );
  }

  return (
    <div className="min-w-0 p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-xs font-semibold text-foreground">Resources</h3>
        <span className="font-mono text-[10px] text-muted-foreground">
          {resources.length} resources
        </span>
      </div>

      {resources.length === 0 ? (
        <div className="mt-3 rounded-md border border-border px-3 py-6 text-center text-sm text-muted-foreground">
          No environment resources.
        </div>
      ) : (
        <div className="mt-3 overflow-hidden rounded-md border border-border">
          {resources.map((resource) => (
            <div
              key={resource.id}
              className="border-b border-border px-3 py-3 last:border-b-0"
            >
              <div className="grid grid-cols-[1fr_auto] gap-3">
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <p className="truncate text-xs font-medium text-foreground">
                      {resource.name}
                    </p>
                    <span className="rounded-sm border border-border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                      {resource.kind}
                    </span>
                  </div>
                  <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
                    {resource.internalHost ?? "no internal host"}
                    {resource.internalPort ? `:${resource.internalPort}` : ""}
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {resource.status} / backups{" "}
                    {resource.backupEnabled ? "enabled" : "disabled"}
                  </p>
                </div>
                {canInstall ? (
                  <button
                    type="button"
                    onClick={() => void deleteResource(resource)}
                    disabled={Boolean(busyResourceId)}
                    className="self-start rounded-md border border-border p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
                    aria-label={`Delete ${resource.name}`}
                  >
                    {busyResourceId === resource.id ? (
                      <CircleNotch size={13} className="animate-spin" />
                    ) : (
                      <Trash size={13} />
                    )}
                  </button>
                ) : null}
              </div>

              <div className="mt-3 rounded-md border border-border bg-secondary/20">
                {(backupPoliciesByResourceId[resource.id] ?? []).length > 0 ? (
                  (backupPoliciesByResourceId[resource.id] ?? []).map((policy) => (
                    <div
                      key={policy.id}
                      className="grid grid-cols-[1fr_auto] gap-3 border-b border-border px-3 py-2 last:border-b-0"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-mono text-[11px] text-foreground">
                          {policy.schedule} / {policy.timezone}
                        </p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          keep {policy.retentionCount} backups /{" "}
                          {policy.retentionDays} days /{" "}
                          {policy.enabled ? "enabled" : "paused"}
                        </p>
                      </div>
                      {canInstall ? (
                        <button
                          type="button"
                          onClick={() => void runBackupPolicy(resource, policy)}
                          disabled={Boolean(busyPolicyId)}
                          className="self-center rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-background hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {busyPolicyId === policy.id ? "Running" : "Run"}
                        </button>
                      ) : null}
                    </div>
                  ))
                ) : (
                  <p className="px-3 py-2 text-[11px] text-muted-foreground">
                    No backup policies.
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {error ? <FormAlert message={error} /> : null}

      {canInstall ? (
        <div className="mt-4 grid grid-cols-1 gap-4 border-t border-border pt-4 lg:grid-cols-2">
          <form onSubmit={createResource} className="flex flex-col gap-3">
            <h4 className="text-xs font-semibold text-foreground">
              Add resource
            </h4>
            <div className="grid grid-cols-1 gap-3">
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-xs font-medium text-foreground">Kind</span>
                <select
                  value={resourceForm.kind}
                  onChange={(event) =>
                    updateResourceField(
                      "kind",
                      event.target.value as MarketplaceResourceKind,
                    )
                  }
                  className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30"
                >
                  <option value="postgres">Postgres</option>
                  <option value="mysql">MySQL</option>
                  <option value="redis">Redis</option>
                  <option value="mongo">Mongo</option>
                  <option value="minio">MinIO</option>
                  <option value="custom">Custom</option>
                </select>
              </label>
              <FormField
                label="Name"
                value={resourceForm.name}
                onChange={(event) =>
                  updateResourceField("name", event.target.value)
                }
                required
              />
              <FormField
                label="Internal host"
                value={resourceForm.internalHost}
                onChange={(event) =>
                  updateResourceField("internalHost", event.target.value)
                }
                placeholder="postgres.internal"
              />
              <FormField
                label="Internal port"
                type="number"
                min={1}
                max={65535}
                value={resourceForm.internalPort}
                onChange={(event) =>
                  updateResourceField("internalPort", event.target.value)
                }
              />
              <label className="flex items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={resourceForm.backupEnabled}
                  onChange={(event) =>
                    updateResourceField("backupEnabled", event.target.checked)
                  }
                  className="size-4 rounded border-input"
                />
                Backups enabled
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-xs font-medium text-foreground">
                  Config JSON
                </span>
                <textarea
                  value={resourceForm.config}
                  onChange={(event) =>
                    updateResourceField("config", event.target.value)
                  }
                  rows={4}
                  className="font-mono rounded-md border border-input bg-background px-3 py-2 text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={isResourceSubmitting}
              className="inline-flex h-8 items-center justify-center gap-2 rounded-md bg-foreground px-3 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isResourceSubmitting ? (
                <CircleNotch size={13} className="animate-spin" />
              ) : null}
              Add resource
            </button>
          </form>

          <form onSubmit={createBackupPolicy} className="flex flex-col gap-3">
            <h4 className="text-xs font-semibold text-foreground">
              Add backup policy
            </h4>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-xs font-medium text-foreground">
                Resource
              </span>
              <select
                value={policyForm.resourceId}
                onChange={(event) =>
                  updatePolicyField("resourceId", event.target.value)
                }
                className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30"
              >
                <option value="">Select resource</option>
                {resources.map((resource) => (
                  <option key={resource.id} value={resource.id}>
                    {resource.name}
                  </option>
                ))}
              </select>
            </label>
            <FormField
              label="Schedule"
              value={policyForm.schedule}
              onChange={(event) =>
                updatePolicyField("schedule", event.target.value)
              }
              required
            />
            <FormField
              label="Timezone"
              value={policyForm.timezone}
              onChange={(event) =>
                updatePolicyField("timezone", event.target.value)
              }
              required
            />
            <div className="grid grid-cols-2 gap-3">
              <FormField
                label="Retention count"
                type="number"
                min={1}
                max={365}
                value={policyForm.retentionCount}
                onChange={(event) =>
                  updatePolicyField("retentionCount", event.target.value)
                }
                required
              />
              <FormField
                label="Retention days"
                type="number"
                min={1}
                max={3650}
                value={policyForm.retentionDays}
                onChange={(event) =>
                  updatePolicyField("retentionDays", event.target.value)
                }
                required
              />
            </div>
            <button
              type="submit"
              disabled={isPolicySubmitting || !policyForm.resourceId}
              className="inline-flex h-8 items-center justify-center gap-2 rounded-md bg-foreground px-3 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isPolicySubmitting ? (
                <CircleNotch size={13} className="animate-spin" />
              ) : null}
              Add policy
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}

function resourcePayload(form: ResourceFormState): Record<string, unknown> {
  return {
    kind: form.kind,
    name: form.name.trim(),
    status: "ready",
    internalHost: form.internalHost.trim() || null,
    internalPort: form.internalPort ? Number(form.internalPort) : null,
    config: form.config.trim() || "{}",
    backupEnabled: form.backupEnabled,
  };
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
        {displayLogs ||
          (deployment?.logsPrunedAt
            ? "Logs were pruned by retention policy."
            : "No logs yet.")}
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

function PartialPromotionDialog({
  isSubmitting,
  releaseGroup,
  onClose,
  onConfirm,
}: {
  isSubmitting: boolean;
  releaseGroup: ReleaseGroup;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const failedRequiredServices = releaseGroup.serviceReleases.filter(
    (serviceRelease) =>
      serviceRelease.requiredForPromotion &&
      ["build_failed", "failed", "stopped"].includes(serviceRelease.status),
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-background/80 px-4 py-10 backdrop-blur-sm">
      <div className="flex w-full max-w-lg flex-col gap-5 rounded-md border border-border bg-background p-5 shadow-xl">
        <header className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-destructive">
              <WarningCircle size={16} weight="fill" />
              <h2 className="text-base font-semibold">
                Promote partial release
              </h2>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              This release is not fully healthy. Promoting it can route traffic
              to an incomplete version of the project.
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

        <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3">
          <p className="font-mono text-[11px] text-destructive">
            {shortId(releaseGroup.id)} / {releaseGroupStatusLabel(releaseGroup.status)}
          </p>
          {failedRequiredServices.length > 0 ? (
            <ul className="mt-2 space-y-1 text-xs text-destructive">
              {failedRequiredServices.map((serviceRelease) => (
                <li key={serviceRelease.id}>
                  {serviceRelease.serviceName}:{" "}
                  {serviceReleaseStatusLabel(serviceRelease.status)}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-xs text-muted-foreground">
              Some optional services are not healthy.
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isSubmitting}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-destructive px-4 text-sm font-medium text-destructive-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting ? (
              <CircleNotch size={14} className="animate-spin" />
            ) : null}
            Promote anyway
          </button>
        </div>
      </div>
    </div>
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
