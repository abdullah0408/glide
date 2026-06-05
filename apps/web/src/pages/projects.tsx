import type {
  DeploymentStatus,
  FrameworkDetectionResult,
  Project,
  ServerNode,
} from "@glide/shared";
import {
  ArrowUpRight,
  CircleNotch,
  Copy,
  FolderSimple,
  GitBranch,
  GitCommit,
  GithubLogo,
  Globe,
  Lock,
  MagnifyingGlass,
  Play,
  Plus,
  Sparkle,
  Trash,
  X,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { DeploymentStatusBadge } from "@/components/ui/deployment-status-badge";
import { EnvVarEditor } from "@/components/ui/env-var-editor";
import { FormAlert } from "@/components/ui/form-alert";
import { FormField } from "@/components/ui/form-field";
import { PageHeading } from "@/components/ui/page-heading";
import { ServerSelect } from "@/components/ui/server-select";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import {
  errorMessage,
  formatRelativeTime,
  POLL_INTERVAL_MS,
  projectUrl,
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

type GithubRepo = {
  id: number;
  owner: string;
  name: string;
  fullName: string;
  private: boolean;
  defaultBranch: string;
  cloneUrl: string;
  htmlUrl: string;
  updatedAt: string;
};

type GithubSettingsSummary = {
  mode: "none" | "manual" | "managed";
  manualTokenSet: boolean;
  connectorConnected: boolean;
};

type ProjectCreateStep = "repository" | "build" | "environment" | "domain" | "review";

const CREATE_STEPS: Array<{ id: ProjectCreateStep; label: string }> = [
  { id: "repository", label: "Repository" },
  { id: "build", label: "Build" },
  { id: "environment", label: "Env" },
  { id: "domain", label: "Domain" },
  { id: "review", label: "Review" },
];

const emptyForm: ProjectFormState = {
  name: "",
  repositoryUrl: "",
  branch: "",
  rootDirectory: "",
  buildCommand: "",
  startCommand: "",
  environmentVariables: "",
  port: "",
  domain: "",
  defaultBuildServerId: "",
  defaultDeployServerId: "",
};

export function ProjectsPage() {
  const { hasPermission } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [serverNodes, setServerNodes] = useState<ServerNode[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [busyProjectId, setBusyProjectId] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  const canCreateProject = hasPermission("projects:create");
  const canDeployProject = hasPermission("projects:deploy");
  const canDeleteProject = hasPermission("projects:delete");

  const loadProjects = useCallback(async () => {
    if (!hasPermission("projects:view")) {
      setProjects([]);
      setError("You do not have permission to view projects.");
      setIsLoading(false);
      return;
    }

    try {
      const nextProjects = await apiFetch<Project[]>("/projects");
      setProjects(nextProjects);
      setError(null);
    } catch (err) {
      setError(errorMessage(err, "Unable to load projects."));
    } finally {
      setIsLoading(false);
    }
  }, [hasPermission]);

  useEffect(() => {
    void loadProjects();
    const intervalId = window.setInterval(() => void loadProjects(), POLL_INTERVAL_MS);
    return () => window.clearInterval(intervalId);
  }, [loadProjects]);

  useEffect(() => {
    if (!canCreateProject && !canDeployProject) {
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
  }, [canCreateProject, canDeployProject]);

  useEffect(() => {
    if (searchParams.get("new") === "1") {
      setShowCreate(true);
    }
  }, [searchParams]);

  const filteredProjects = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) {
      return projects;
    }

    return projects.filter((project) =>
      [project.name, project.repositoryUrl, project.domain ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
  }, [projects, search]);

  async function deployProject(project: Project) {
    setBusyProjectId(project.id);
    setError(null);

    try {
      await apiFetch(`/projects/${project.id}/deployments`, { method: "POST" });
      await loadProjects();
    } catch (err) {
      setError(errorMessage(err, "Unable to start deployment."));
    } finally {
      setBusyProjectId(null);
    }
  }

  async function deleteProject(project: Project) {
    if (!window.confirm(`Delete "${project.name}"? This stops its containers.`)) {
      return;
    }

    setBusyProjectId(project.id);
    setError(null);

    try {
      await apiFetch(`/projects/${project.id}`, { method: "DELETE" });
      await loadProjects();
    } catch (err) {
      setError(errorMessage(err, "Unable to delete project."));
    } finally {
      setBusyProjectId(null);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="Resources"
        title="Projects"
        description="Every Git repository Glide is building, running, and routing on this machine."
        action={
          canCreateProject ? (
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="flex items-center gap-1 rounded-md bg-foreground px-4 py-1.5 text-xs font-medium text-background transition-all hover:opacity-90 active:scale-95"
            >
              <Plus size={14} weight="bold" />
              New Project
            </button>
          ) : null
        }
      />

      {error ? (
        <FormAlert message={error} />
      ) : null}

      <section className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-md">
          <MagnifyingGlass
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="text"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Filter projects..."
            className="w-full rounded-md border border-border bg-background py-1.5 pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-foreground focus:outline-none focus:ring-1 focus:ring-foreground"
          />
        </div>
        <span className="font-mono text-[11px] text-muted-foreground">
          {filteredProjects.length} / {projects.length} total
        </span>
      </section>

      {isLoading && projects.length === 0 ? (
        <LoadingState label="Loading projects" />
      ) : filteredProjects.length === 0 ? (
        <EmptyProjects
          canCreate={canCreateProject}
          hasProjects={projects.length > 0}
          search={search}
          onCreate={() => setShowCreate(true)}
        />
      ) : (
        <section className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {filteredProjects.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              isBusy={busyProjectId === project.id}
              canDelete={canDeleteProject}
              canDeploy={canDeployProject}
              onDelete={() => void deleteProject(project)}
              onDeploy={() => void deployProject(project)}
            />
          ))}
        </section>
      )}

      {showCreate && canCreateProject ? (
        <CreateProjectDialog
          envPresets={projects
            .filter((project) => project.environmentVariables.trim())
            .map((project) => ({
              label: project.name,
              value: project.environmentVariables,
            }))}
          serverNodes={serverNodes}
          onClose={() => {
            setShowCreate(false);
            if (searchParams.get("new") === "1") {
              setSearchParams({});
            }
          }}
          onCreated={() => void loadProjects()}
        />
      ) : null}
    </>
  );
}

function ProjectCard({
  project,
  isBusy,
  canDelete,
  canDeploy,
  onDelete,
  onDeploy,
}: {
  project: Project;
  isBusy: boolean;
  canDelete: boolean;
  canDeploy: boolean;
  onDelete: () => void;
  onDeploy: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const status: DeploymentStatus = project.latestDeployment?.status ?? "stopped";
  const url = projectUrl(project);

  async function copyUrl() {
    if (!url) {
      return;
    }

    await navigator.clipboard.writeText(url);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  }

  return (
    <article className="group flex min-h-52 flex-col gap-4 rounded-md border border-border bg-background p-5 transition-colors hover:border-foreground">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <Link
            to={`/projects/${project.id}`}
            className="truncate text-sm font-semibold text-foreground hover:underline"
          >
            {project.name}
          </Link>
          <span className="truncate font-mono text-[11px] text-muted-foreground">
            {project.repositoryUrl}
          </span>
        </div>
        <Link
          to={`/projects/${project.id}`}
          className="shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          aria-label={`Open ${project.name}`}
        >
          <ArrowUpRight size={16} />
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-2 rounded-md border border-border bg-secondary/20 p-3 text-[11px]">
        <Meta icon={Globe} label="Domain" value={project.domain ?? "No domain connected"} />
        <Meta icon={GitCommit} label="Commit" value={shortSha(project.latestDeployment?.commitSha ?? null)} />
        <Meta icon={GitBranch} label="Port" value={project.latestDeployment?.hostPort ? `:${project.latestDeployment.hostPort}` : `:${project.port}`} />
        <Meta label="Updated" value={formatRelativeTime(project.updatedAt)} />
      </div>

      <div className="flex min-w-0 items-center gap-2 rounded-md border border-border px-3 py-2">
        <Globe size={13} className="shrink-0 text-muted-foreground" />
        {url ? (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="truncate font-mono text-[11px] text-foreground hover:underline"
          >
            {url}
          </a>
        ) : (
          <span className="truncate font-mono text-[11px] text-muted-foreground">
            No runtime URL
          </span>
        )}
        <button
          type="button"
          onClick={() => void copyUrl()}
          disabled={!url}
          className="ml-auto shrink-0 rounded-sm p-1 text-muted-foreground hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
          aria-label="Copy project URL"
        >
          {copied ? <Sparkle size={12} weight="fill" /> : <Copy size={12} />}
        </button>
      </div>

      <div className="mt-auto flex items-center justify-between border-t border-border pt-3">
        <DeploymentStatusBadge status={status} />
        <div className="flex items-center gap-1">
          {canDeploy ? (
            <button
              type="button"
              onClick={onDeploy}
              disabled={isBusy}
              className="inline-flex size-8 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
              aria-label={`Deploy ${project.name}`}
            >
              {isBusy ? (
                <CircleNotch size={14} className="animate-spin" />
              ) : (
                <Play size={14} weight="fill" />
              )}
            </button>
          ) : null}
          {canDelete ? (
            <button
              type="button"
              onClick={onDelete}
              disabled={isBusy}
              className="inline-flex size-8 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:cursor-not-allowed disabled:opacity-50"
              aria-label={`Delete ${project.name}`}
            >
              <Trash size={14} />
            </button>
          ) : null}
        </div>
      </div>
    </article>
  );
}

function Meta({
  icon: Icon,
  label,
  value,
}: {
  icon?: PhosphorIcon;
  label: string;
  value: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="inline-flex items-center gap-1 text-muted-foreground">
        {Icon ? <Icon size={11} /> : null}
        {label}
      </span>
      <span className="truncate font-mono text-foreground">{value}</span>
    </div>
  );
}

function CreateProjectDialog({
  envPresets,
  onClose,
  onCreated,
  serverNodes,
}: {
  envPresets: Array<{ label: string; value: string }>;
  onClose: () => void;
  onCreated: () => void;
  serverNodes: ServerNode[];
}) {
  const { hasPermission } = useAuth();
  const [form, setForm] = useState<ProjectFormState>(emptyForm);
  const [detection, setDetection] = useState<FrameworkDetectionResult | null>(
    null,
  );
  const [repos, setRepos] = useState<GithubRepo[]>([]);
  const [repoSearch, setRepoSearch] = useState("");
  const [showRepoPicker, setShowRepoPicker] = useState(false);
  const [githubAvailable, setGithubAvailable] = useState(false);
  const [activeStep, setActiveStep] =
    useState<ProjectCreateStep>("repository");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDetecting, setIsDetecting] = useState(false);
  const [isLoadingRepos, setIsLoadingRepos] = useState(false);

  const canDetect = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?$/.test(
    form.repositoryUrl.trim(),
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

  useEffect(() => {
    if (!hasPermission("github:view")) {
      return;
    }

    let cancelled = false;

    async function loadGithubSettings() {
      try {
        const settings =
          await apiFetch<GithubSettingsSummary>("/github/settings");

        if (cancelled) return;

        setGithubAvailable(
          (settings.mode === "manual" && settings.manualTokenSet) ||
            (settings.mode === "managed" && settings.connectorConnected),
        );
      } catch {
        if (!cancelled) {
          setGithubAvailable(false);
        }
      }
    }

    void loadGithubSettings();

    return () => {
      cancelled = true;
    };
  }, [hasPermission]);

  function updateField(field: keyof ProjectFormState, value: string) {
    setForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  async function detectFramework(repositoryUrl = form.repositoryUrl.trim()) {
    if (
      !/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?$/.test(
        repositoryUrl,
      ) ||
      isDetecting
    ) {
      return;
    }

    setError(null);
    setIsDetecting(true);

    try {
      const result = await apiFetch<FrameworkDetectionResult>(
        "/projects/detect-framework",
        {
          method: "POST",
          body: JSON.stringify({ repositoryUrl }),
        },
      );

      setDetection(result);
      setForm((current) => ({
        ...current,
        name: current.name || result.repository.name,
        rootDirectory: current.rootDirectory || result.rootDirectory,
        buildCommand: result.defaults.buildCommand ?? current.buildCommand,
        startCommand: result.defaults.startCommand ?? current.startCommand,
      }));
    } catch (err) {
      setError(errorMessage(err, "Unable to detect this repository."));
    } finally {
      setIsDetecting(false);
    }
  }

  async function loadGithubRepos() {
    setShowRepoPicker(true);

    if (repos.length > 0 || isLoadingRepos) {
      return;
    }

    setError(null);
    setIsLoadingRepos(true);

    try {
      setRepos(await apiFetch<GithubRepo[]>("/github/repos"));
    } catch (err) {
      setError(errorMessage(err, "Unable to load GitHub repositories."));
    } finally {
      setIsLoadingRepos(false);
    }
  }

  function selectRepo(repo: GithubRepo) {
    setForm((current) => ({
      ...current,
      name: current.name || repo.name,
      repositoryUrl: repo.cloneUrl,
      branch: current.branch || repo.defaultBranch,
    }));
    setDetection(null);
    setShowRepoPicker(false);
    void detectFramework(repo.cloneUrl);
  }

  function stepIndex(step: ProjectCreateStep): number {
    return CREATE_STEPS.findIndex((item) => item.id === step);
  }

  function goToNextStep() {
    const index = stepIndex(activeStep);
    const next = CREATE_STEPS[index + 1]?.id;

    if (next) {
      setActiveStep(next);
    }
  }

  function goToPreviousStep() {
    const index = stepIndex(activeStep);
    const previous = CREATE_STEPS[index - 1]?.id;

    if (previous) {
      setActiveStep(previous);
    }
  }

  function stepCanContinue(): boolean {
    if (activeStep === "repository") {
      return Boolean(form.repositoryUrl.trim());
    }

    if (activeStep === "build") {
      return Boolean(form.name.trim());
    }

    return true;
  }

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (activeStep !== "review") {
      if (stepCanContinue()) {
        goToNextStep();
      }
      return;
    }

    if (isSubmitting) {
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      await apiFetch<Project>("/projects", {
        method: "POST",
        body: JSON.stringify(projectPayload(form)),
      });

      onCreated();
      onClose();
    } catch (err) {
      setError(errorMessage(err, "Unable to create project."));
      setIsSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-background/80 px-4 py-10 backdrop-blur-sm">
      <form
        onSubmit={createProject}
        className="flex w-full max-w-2xl flex-col gap-5 rounded-md border border-border bg-background p-5 shadow-xl"
      >
        <header className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              New Project
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Glide will clone the repository, build it, and start a runtime
              container.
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

        <CreateProjectStepper activeStep={activeStep} />

        {activeStep === "repository" ? (
          <>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_auto_auto]">
              <FormField
                label="GitHub repository"
                value={form.repositoryUrl}
                onChange={(event) => {
                  updateField("repositoryUrl", event.target.value);
                  setDetection(null);
                }}
                placeholder="https://github.com/owner/repo"
                required
              />
              {githubAvailable ? (
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={() => void loadGithubRepos()}
                    disabled={isLoadingRepos}
                    className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-md border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50 md:w-auto"
                  >
                    {isLoadingRepos ? (
                      <CircleNotch size={14} className="animate-spin" />
                    ) : (
                      <GithubLogo size={14} />
                    )}
                    Choose
                  </button>
                </div>
              ) : null}
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => void detectFramework()}
                  disabled={!canDetect || isDetecting}
                  className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-md border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50 md:w-auto"
                >
                  {isDetecting ? (
                    <CircleNotch size={14} className="animate-spin" />
                  ) : (
                    <Sparkle size={14} />
                  )}
                  Detect
                </button>
              </div>
            </div>

            {showRepoPicker ? (
              <GithubRepoPicker
                isLoading={isLoadingRepos}
                repos={repos}
                search={repoSearch}
                onClose={() => setShowRepoPicker(false)}
                onSearch={setRepoSearch}
                onSelect={selectRepo}
              />
            ) : null}

            {detection ? <DetectionSummary detection={detection} /> : null}
          </>
        ) : null}

        {activeStep === "build" ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <FormField
              label="Name"
              value={form.name}
              onChange={(event) => updateField("name", event.target.value)}
              placeholder="my-app"
              required
            />
            <FormField
              label="Root directory"
              value={form.rootDirectory}
              onChange={(event) =>
                updateField("rootDirectory", event.target.value)
              }
              placeholder="."
            />
            <FormField
              label="Branch or ref"
              value={form.branch}
              onChange={(event) => updateField("branch", event.target.value)}
              placeholder="main"
              hint="Optional. Empty deploys the repository default branch."
            />
            <FormField
              label="Build command"
              value={form.buildCommand}
              onChange={(event) => updateField("buildCommand", event.target.value)}
              placeholder="npm run build"
            />
            <FormField
              label="Start command"
              value={form.startCommand}
              onChange={(event) => updateField("startCommand", event.target.value)}
              placeholder="npm run start"
            />
            <FormField
              label="Container port"
              type="number"
              min={1}
              max={65535}
              value={form.port}
              onChange={(event) => updateField("port", event.target.value)}
              placeholder="3000"
            />
            <ServerSelect
              label="Build server"
              nodes={serverNodes.filter((node) =>
                node.capabilities.includes("build"),
              )}
              value={form.defaultBuildServerId}
              onChange={(value) => updateField("defaultBuildServerId", value)}
            />
            <ServerSelect
              label="Deploy server"
              nodes={serverNodes.filter((node) =>
                node.capabilities.includes("deploy"),
              )}
              value={form.defaultDeployServerId}
              onChange={(value) => updateField("defaultDeployServerId", value)}
            />
          </div>
        ) : null}

        {activeStep === "environment" ? (
          <EnvVarEditor
            id="project-env"
            presets={envPresets}
            value={form.environmentVariables}
            onChange={(value) => updateField("environmentVariables", value)}
          />
        ) : null}

        {activeStep === "domain" ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <FormField
              label="Domain"
              value={form.domain}
              onChange={(event) => updateField("domain", event.target.value)}
              placeholder="app.example.com"
              hint="Optional. Glide generates one when left blank."
            />
            <ReviewItem
              label="Generated domain"
              value={form.domain.trim() || `${form.name.trim() || "app"}.localhost`}
            />
          </div>
        ) : null}

        {activeStep === "review" ? (
          <ProjectCreateReview
            detection={detection}
            form={form}
            serverNodes={serverNodes}
          />
        ) : null}

        {error ? <FormAlert message={error} /> : null}

        <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
          <button
            type="button"
            onClick={activeStep === "repository" ? onClose : goToPreviousStep}
            className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
          >
            {activeStep === "repository" ? "Cancel" : "Back"}
          </button>
          <button
            type="submit"
            disabled={isSubmitting || !stepCanContinue()}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {activeStep === "review" ? (
              isSubmitting ? (
                <CircleNotch size={14} className="animate-spin" />
              ) : (
                <Plus size={14} weight="bold" />
              )
            ) : null}
            {activeStep === "review" ? "Create and Deploy" : "Continue"}
          </button>
        </div>
      </form>
    </div>
  );
}

function CreateProjectStepper({
  activeStep,
}: {
  activeStep: ProjectCreateStep;
}) {
  const activeIndex = CREATE_STEPS.findIndex((step) => step.id === activeStep);

  return (
    <ol className="grid grid-cols-5 gap-1 rounded-md border border-border bg-secondary/20 p-1">
      {CREATE_STEPS.map((step, index) => {
        const isActive = step.id === activeStep;
        const isComplete = index < activeIndex;

        return (
          <li
            key={step.id}
            className={[
              "rounded-sm px-2 py-2 text-center text-[11px] font-medium",
              isActive
                ? "bg-background text-foreground shadow-xs"
                : isComplete
                  ? "text-foreground"
                  : "text-muted-foreground",
            ].join(" ")}
          >
            {step.label}
          </li>
        );
      })}
    </ol>
  );
}

function ProjectCreateReview({
  detection,
  form,
  serverNodes,
}: {
  detection: FrameworkDetectionResult | null;
  form: ProjectFormState;
  serverNodes: ServerNode[];
}) {
  const buildServer =
    serverNodes.find((node) => node.id === form.defaultBuildServerId)?.name ??
    "Workspace default";
  const deployServer =
    serverNodes.find((node) => node.id === form.defaultDeployServerId)?.name ??
    "Workspace default";

  return (
    <section className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <ReviewItem label="Repository" value={form.repositoryUrl || "Missing"} />
      <ReviewItem label="Project name" value={form.name || "Missing"} />
      <ReviewItem label="Branch/ref" value={form.branch || "Default branch"} />
      <ReviewItem label="Root directory" value={form.rootDirectory || "."} />
      <ReviewItem
        label="Framework"
        value={detection?.framework?.name ?? "Not detected"}
      />
      <ReviewItem
        label="Package manager"
        value={detection?.packageManager ?? "Unknown"}
      />
      <ReviewItem label="Build command" value={form.buildCommand || "Default"} />
      <ReviewItem label="Start command" value={form.startCommand || "Default"} />
      <ReviewItem label="Container port" value={form.port || "3000"} />
      <ReviewItem label="Domain" value={form.domain || "Generated"} />
      <ReviewItem label="Build server" value={buildServer} />
      <ReviewItem label="Deploy server" value={deployServer} />
      <ReviewItem
        label="Environment"
        value={
          form.environmentVariables.trim()
            ? `${form.environmentVariables
                .split("\n")
                .filter((line) => line.trim() && !line.trim().startsWith("#"))
                .length} variables`
            : "No variables"
        }
      />
    </section>
  );
}

function ReviewItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-md border border-border bg-secondary/20 p-3">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="mt-1 truncate font-mono text-xs text-foreground">{value}</p>
    </div>
  );
}

function DetectionSummary({
  detection,
}: {
  detection: FrameworkDetectionResult;
}) {
  return (
    <section className="rounded-md border border-border bg-secondary/20 px-3 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-foreground">
          {detection.repository.owner}/{detection.repository.name}
        </span>
        <span className="rounded-sm border border-border px-2 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
          {detection.repository.defaultBranch}
        </span>
        <span className="rounded-sm border border-border px-2 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
          {detection.packageManager}
        </span>
        {detection.framework ? (
          <span className="rounded-sm bg-foreground px-2 py-0.5 text-[10px] font-medium uppercase text-background">
            {detection.framework.name}
          </span>
        ) : (
          <span className="rounded-sm border border-yellow-500/40 px-2 py-0.5 text-[10px] font-medium uppercase text-yellow-500">
            No framework match
          </span>
        )}
      </div>
      {detection.warnings.length > 0 ? (
        <ul className="mt-2 flex flex-col gap-1">
          {detection.warnings.map((warning) => (
            <li key={warning} className="text-[11px] text-yellow-500">
              {warning}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function GithubRepoPicker({
  isLoading,
  repos,
  search,
  onClose,
  onSearch,
  onSelect,
}: {
  isLoading: boolean;
  repos: GithubRepo[];
  search: string;
  onClose: () => void;
  onSearch: (value: string) => void;
  onSelect: (repo: GithubRepo) => void;
}) {
  const query = search.trim().toLowerCase();
  const filtered = query
    ? repos.filter((repo) =>
        [
          repo.owner,
          repo.name,
          repo.fullName,
          repo.defaultBranch,
          repo.private ? "private" : "public",
        ]
          .join(" ")
          .toLowerCase()
          .includes(query),
      )
    : repos;

  return (
    <section className="rounded-md border border-border bg-secondary/20 p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <GithubLogo size={15} className="text-muted-foreground" />
          <h3 className="text-xs font-semibold text-foreground">
            GitHub repositories
          </h3>
          <span className="font-mono text-[10px] text-muted-foreground">
            {filtered.length} / {repos.length}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md p-1 text-muted-foreground hover:bg-background hover:text-foreground"
          aria-label="Close GitHub repositories"
        >
          <X size={13} />
        </button>
      </div>

      <div className="relative mt-3">
        <MagnifyingGlass
          size={13}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
        />
        <input
          type="text"
          value={search}
          onChange={(event) => onSearch(event.target.value)}
          placeholder="Search repositories..."
          className="h-9 w-full rounded-md border border-border bg-background pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-foreground focus:outline-none focus:ring-1 focus:ring-foreground"
        />
      </div>

      <div className="mt-3 max-h-64 overflow-auto rounded-md border border-border bg-background">
        {isLoading ? (
          <div className="flex items-center gap-2 px-3 py-3 text-xs text-muted-foreground">
            <CircleNotch size={13} className="animate-spin" />
            Loading repositories...
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-3 py-3 text-xs text-muted-foreground">
            No repositories found.
          </div>
        ) : (
          filtered.map((repo, index) => (
            <button
              key={repo.id}
              type="button"
              onClick={() => onSelect(repo)}
              className={[
                "grid w-full grid-cols-[auto_1fr_auto] items-center gap-3 border-border px-3 py-2 text-left transition-colors hover:bg-secondary/60",
                index > 0 ? "border-t" : "",
              ].join(" ")}
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground">
                {repo.private ? <Lock size={14} /> : <GithubLogo size={14} />}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-foreground">
                  {repo.fullName}
                </span>
                <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span className="rounded-sm border border-border px-1.5 py-0.5">
                    {repo.private ? "Private" : "Public"}
                  </span>
                  <span className="rounded-sm border border-border px-1.5 py-0.5">
                    {repo.owner}
                  </span>
                  <span className="rounded-sm border border-border px-1.5 py-0.5 font-mono">
                    {repo.defaultBranch}
                  </span>
                  <span className="rounded-sm border border-border px-1.5 py-0.5">
                    {formatRelativeTime(repo.updatedAt)}
                  </span>
                </span>
              </span>
              <span className="rounded-md bg-foreground px-3 py-1.5 text-[11px] font-medium text-background">
                Deploy
              </span>
            </button>
          ))
        )}
      </div>
    </section>
  );
}

function EmptyProjects({
  canCreate,
  hasProjects,
  search,
  onCreate,
}: {
  canCreate: boolean;
  hasProjects: boolean;
  search: string;
  onCreate: () => void;
}) {
  return (
    <section className="flex min-h-[320px] flex-col items-center justify-center gap-4 rounded-md border border-dashed border-border bg-background p-8 text-center">
      <div className="flex size-10 items-center justify-center rounded-md border border-border text-muted-foreground">
        {hasProjects ? <MagnifyingGlass size={18} /> : <FolderSimple size={18} />}
      </div>
      <div>
        <h2 className="text-sm font-semibold text-foreground">
          {hasProjects ? "No matching projects" : "No projects yet"}
        </h2>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">
          {hasProjects
            ? `Nothing matched "${search.trim()}".`
            : "Create a project from a GitHub repository and Glide will start the first deployment."}
        </p>
      </div>
      {!hasProjects && canCreate ? (
        <button
          type="button"
          onClick={onCreate}
          className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
        >
          <Plus size={14} weight="bold" />
          New Project
        </button>
      ) : null}
    </section>
  );
}

function LoadingState({ label }: { label: string }) {
  return (
    <section className="flex min-h-[320px] items-center justify-center rounded-md border border-border bg-background">
      <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
        <CircleNotch size={14} className="animate-spin" />
        {label}
      </span>
    </section>
  );
}

function projectPayload(form: ProjectFormState): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    name: form.name.trim(),
    repositoryUrl: form.repositoryUrl.trim(),
  };

  if (form.rootDirectory.trim()) {
    payload.rootDirectory = form.rootDirectory.trim();
  }

  if (form.branch.trim()) {
    payload.branch = form.branch.trim();
  }

  if (form.buildCommand.trim()) {
    payload.buildCommand = form.buildCommand.trim();
  }

  if (form.startCommand.trim()) {
    payload.startCommand = form.startCommand.trim();
  }

  if (form.environmentVariables.trim()) {
    payload.environmentVariables = form.environmentVariables.trim();
  }

  if (form.port.trim()) {
    payload.port = Number(form.port);
  }

  if (form.domain.trim()) {
    payload.domain = form.domain.trim();
  }

  if (form.defaultBuildServerId.trim()) {
    payload.defaultBuildServerId = form.defaultBuildServerId.trim();
  }

  if (form.defaultDeployServerId.trim()) {
    payload.defaultDeployServerId = form.defaultDeployServerId.trim();
  }

  return payload;
}
