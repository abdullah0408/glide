import type {
  Deployment,
  DeploymentStatus,
  Domain,
  DomainStatus,
  Project,
} from "@glide/shared";
import { type FormEvent, useEffect, useMemo, useState } from "react";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3001";

type ApiSuccess<T> = {
  success: true;
  data: T;
};

type ApiError = {
  error?: string;
};

const STATUS_LABELS: Record<DomainStatus, string> = {
  pending: "Pending",
  validating_dns: "Validating DNS",
  generating_ssl: "Generating SSL",
  active: "Active",
  failed: "Failed",
  domain_not_found: "DNS not found",
};

const DEPLOYMENT_LABELS: Record<DeploymentStatus, string> = {
  queued: "Queued",
  cloning: "Cloning",
  building: "Building",
  deploying: "Deploying",
  running: "Running",
  failed: "Failed",
  stopped: "Stopped",
};

const LIVE_DEPLOYMENT_STATUSES = new Set<DeploymentStatus>([
  "queued",
  "cloning",
  "building",
  "deploying",
]);

async function readPayload<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

function getErrorMessage(
  payload: ApiSuccess<unknown> | ApiError,
  fallback: string,
) {
  return "error" in payload ? (payload.error ?? fallback) : fallback;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function inferName(repositoryUrl: string): string {
  const repo = repositoryUrl
    .trim()
    .replace(/\.git$/, "")
    .split("/")
    .pop();

  return repo ? repo.replace(/[^A-Za-z0-9_.-]+/g, "-") : "";
}

export function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [domains, setDomains] = useState<Domain[]>([]);
  const [message, setMessage] = useState("");
  const [deploymentLogs, setDeploymentLogs] = useState<
    Record<string, Deployment>
  >({});
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deployingProjectId, setDeployingProjectId] = useState<string | null>(
    null,
  );
  const [form, setForm] = useState({
    name: "",
    repositoryUrl: "",
    rootDirectory: ".",
    buildCommand: "npm run build",
    startCommand: "npm run start",
    environmentVariables: "",
    port: "3000",
  });

  async function loadData(options: { silent?: boolean } = {}) {
    if (!options.silent) {
      setIsLoading(true);
    }

    try {
      const [projectResponse, domainResponse] = await Promise.all([
        fetch(`${API_URL}/api/projects`),
        fetch(`${API_URL}/api/domains`),
      ]);
      const [projectPayload, domainPayload] = await Promise.all([
        readPayload<ApiSuccess<Project[]> | ApiError>(projectResponse),
        readPayload<ApiSuccess<Domain[]> | ApiError>(domainResponse),
      ]);

      if (!projectResponse.ok || !("data" in projectPayload)) {
        setMessage(getErrorMessage(projectPayload, "Unable to load projects"));
        return;
      }

      if (!domainResponse.ok || !("data" in domainPayload)) {
        setMessage(getErrorMessage(domainPayload, "Unable to load domains"));
        return;
      }

      setProjects(projectPayload.data);
      setDomains(domainPayload.data);
    } catch {
      setMessage("Unable to reach the API.");
    } finally {
      if (!options.silent) {
        setIsLoading(false);
      }
    }
  }

  useEffect(() => {
    void loadData();

    const interval = window.setInterval(() => {
      void loadData({ silent: true });
    }, 1000);

    return () => {
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const deploymentIds = projects
      .map((project) => project.latestDeployment?.id)
      .filter((id): id is string => Boolean(id));

    if (deploymentIds.length === 0) {
      return;
    }

    let cancelled = false;

    async function loadDeploymentLogs() {
      const results = await Promise.all(
        projects
          .filter((project) => project.latestDeployment)
          .map(async (project) => {
            const deploymentId = project.latestDeployment?.id;

            if (!deploymentId) {
              return null;
            }

            const response = await fetch(
              `${API_URL}/api/projects/${project.id}/deployments/${deploymentId}`,
            );
            const payload = await readPayload<
              ApiSuccess<Deployment> | ApiError
            >(response);

            if (!response.ok || !("data" in payload)) {
              return null;
            }

            return [deploymentId, payload.data] as const;
          }),
      );

      if (cancelled) {
        return;
      }

      setDeploymentLogs((current) => ({
        ...current,
        ...Object.fromEntries(results.filter((result) => result !== null)),
      }));
    }

    void loadDeploymentLogs();
    const interval = window.setInterval(() => {
      void loadDeploymentLogs();
    }, 1000);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [projects]);

  const runningCount = useMemo(
    () =>
      projects.filter(
        (project) => project.latestDeployment?.status === "running",
      ).length,
    [projects],
  );
  const buildingCount = useMemo(
    () =>
      projects.filter((project) =>
        project.latestDeployment
          ? LIVE_DEPLOYMENT_STATUSES.has(project.latestDeployment.status)
          : false,
      ).length,
    [projects],
  );
  const failedCount = useMemo(
    () =>
      projects.filter(
        (project) => project.latestDeployment?.status === "failed",
      ).length,
    [projects],
  );

  function updateField(field: keyof typeof form, value: string) {
    setForm((current) => ({
      ...current,
      [field]: value,
      name:
        field === "repositoryUrl" && !current.name
          ? inferName(value)
          : current.name,
    }));
  }

  async function handleCreateProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage("");

    try {
      const response = await fetch(`${API_URL}/api/projects`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ...form,
          port: Number(form.port),
        }),
      });
      const payload = await readPayload<ApiSuccess<Project> | ApiError>(
        response,
      );

      if (!response.ok || !("data" in payload)) {
        setMessage(getErrorMessage(payload, "Unable to create project"));
        return;
      }

      setMessage(`${payload.data.name} deployment started.`);
      setForm({
        name: "",
        repositoryUrl: "",
        rootDirectory: ".",
        buildCommand: "npm run build",
        startCommand: "npm run start",
        environmentVariables: "",
        port: "3000",
      });
      await loadData({ silent: true });
    } catch {
      setMessage("Unable to reach the API.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDeploy(projectId: string) {
    setDeployingProjectId(projectId);
    setMessage("");

    try {
      const response = await fetch(
        `${API_URL}/api/projects/${projectId}/deployments`,
        {
          method: "POST",
        },
      );
      const payload = await readPayload<ApiSuccess<unknown> | ApiError>(
        response,
      );

      if (!response.ok || !("data" in payload)) {
        setMessage(getErrorMessage(payload, "Unable to start deployment"));
        return;
      }

      setMessage("Deployment started.");
      await loadData({ silent: true });
    } catch {
      setMessage("Unable to reach the API.");
    } finally {
      setDeployingProjectId(null);
    }
  }

  return (
    <main className="shell" aria-label="Glide dashboard">
      <section className="workspace">
        <header className="topbar">
          <div>
            <p className="eyebrow">Glide deployments</p>
            <h1>Ship a Next.js app</h1>
          </div>

          <button
            className="secondary-button"
            type="button"
            onClick={() => void loadData()}
            disabled={isLoading}
          >
            {isLoading ? "Refreshing" : "Refresh"}
          </button>
        </header>

        <section className="metrics" aria-label="Project deployment totals">
          <div>
            <span>Projects</span>
            <strong>{projects.length}</strong>
          </div>
          <div>
            <span>Running</span>
            <strong>{runningCount}</strong>
          </div>
          <div>
            <span>Building</span>
            <strong>{buildingCount}</strong>
          </div>
          <div>
            <span>Failed</span>
            <strong>{failedCount}</strong>
          </div>
        </section>

        <form className="deploy-form" onSubmit={handleCreateProject}>
          <label className="wide-field">
            Repository URL
            <input
              value={form.repositoryUrl}
              onChange={(event) =>
                updateField("repositoryUrl", event.target.value)
              }
              placeholder="https://github.com/acme/next-app"
            />
          </label>

          <label>
            Project name
            <input
              value={form.name}
              onChange={(event) => updateField("name", event.target.value)}
              placeholder="next-app"
            />
          </label>

          <label>
            Root directory
            <input
              value={form.rootDirectory}
              onChange={(event) =>
                updateField("rootDirectory", event.target.value)
              }
              placeholder="apps/web"
            />
          </label>

          <label>
            Build command
            <input
              value={form.buildCommand}
              onChange={(event) =>
                updateField("buildCommand", event.target.value)
              }
            />
          </label>

          <label>
            Run command
            <input
              value={form.startCommand}
              onChange={(event) =>
                updateField("startCommand", event.target.value)
              }
            />
          </label>

          <label>
            Container port
            <input
              value={form.port}
              inputMode="numeric"
              onChange={(event) => updateField("port", event.target.value)}
            />
          </label>

          <label className="wide-field">
            Environment variables
            <textarea
              value={form.environmentVariables}
              onChange={(event) =>
                updateField("environmentVariables", event.target.value)
              }
              placeholder={
                "NEXT_PUBLIC_API_URL=https://example.com\nNODE_ENV=production"
              }
            />
          </label>

          <button
            className="primary-button wide-button"
            type="submit"
            disabled={
              isSubmitting ||
              !form.repositoryUrl.trim() ||
              !form.name.trim() ||
              !form.buildCommand.trim() ||
              !form.startCommand.trim() ||
              !form.port.trim()
            }
          >
            {isSubmitting ? "Deploying" : "Deploy"}
          </button>
        </form>

        {message ? <p className="message">{message}</p> : null}

        <section className="project-list" aria-label="Projects">
          {isLoading && projects.length === 0 ? (
            <p className="empty-state">Loading projects.</p>
          ) : null}

          {!isLoading && projects.length === 0 ? (
            <p className="empty-state">No projects deployed yet.</p>
          ) : null}

          {projects.map((project) => {
            const deployment = project.latestDeployment;
            const deploymentLog = deployment
              ? deploymentLogs[deployment.id]
              : null;
            const status = deployment?.status ?? "queued";

            return (
              <article className="project-row" key={project.id}>
                <div className="project-main">
                  <div>
                    <strong>{project.name}</strong>
                    <span>{project.repositoryUrl}</span>
                  </div>
                  <a href={project.url} target="_blank" rel="noreferrer">
                    {project.url.replace(/^https?:\/\//, "")}
                  </a>
                </div>

                <div className="project-meta">
                  <span className={`deploy-pill deploy-${status}`}>
                    {DEPLOYMENT_LABELS[status]}
                  </span>
                  <span>{project.rootDirectory}</span>
                  <span>
                    {deployment?.hostPort
                      ? `:${deployment.hostPort} -> :${project.port}`
                      : `container :${project.port}`}
                  </span>
                  <span>
                    {deployment
                      ? formatDate(deployment.updatedAt)
                      : "Not deployed"}
                  </span>
                </div>

                {deployment?.error ? (
                  <p className="row-error">{deployment.error}</p>
                ) : null}

                {deployment ? (
                  <pre className="deployment-log" aria-label="Deployment log">
                    {deploymentLog?.logs || "Waiting for deployment logs..."}
                  </pre>
                ) : null}

                <button
                  className="secondary-button compact"
                  type="button"
                  onClick={() => void handleDeploy(project.id)}
                  disabled={deployingProjectId === project.id}
                >
                  {deployingProjectId === project.id ? "Starting" : "Redeploy"}
                </button>
              </article>
            );
          })}
        </section>

        <section className="domain-panel" aria-label="Domains">
          <div className="section-heading">
            <p className="eyebrow">Domains</p>
            <h2>SSL checks</h2>
          </div>

          <div className="domain-list">
            {domains.length === 0 ? (
              <p className="empty-state">No custom domains yet.</p>
            ) : null}

            {domains.map((domain) => (
              <article className="domain-row" key={domain.id}>
                <div className="domain-name">
                  <strong>{domain.domain}</strong>
                  {domain.lastError ? <span>{domain.lastError}</span> : null}
                </div>

                <span className={`status-pill status-${domain.status}`}>
                  {STATUS_LABELS[domain.status]}
                </span>

                <span className={`ssl-pill ssl-${domain.sslStatus}`}>
                  {domain.sslStatus}
                </span>

                <time dateTime={domain.updatedAt}>
                  {formatDate(domain.updatedAt)}
                </time>
              </article>
            ))}
          </div>
        </section>
      </section>
    </main>
  );
}
