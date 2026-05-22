import type {
  Deployment,
  DeploymentStatus,
  Domain,
  DomainStatus,
  Project,
} from "@glide/shared";
import { type FormEvent, useEffect, useMemo, useState } from "react";

const configuredApiUrl = import.meta.env.VITE_API_URL?.trim();
const API_URL =
  configuredApiUrl ||
  `${window.location.protocol}//${window.location.hostname}:3001`;

type ApiSuccess<T> = {
  success: true;
  data: T;
};

type ApiError = {
  error?: string;
};

type User = {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
  role: string;
  createdAt: string;
  updatedAt: string;
};

type AuthStatusResponse = {
  needsSetup: boolean;
  user: User | null;
};

type AuthenticatedResponse = {
  user: User;
  expiresAt: string;
};

type AuthScreen = "checking" | "setup" | "login" | "authenticated";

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

async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<{ response: Response; payload: T }> {
  const headers = new Headers(init.headers);

  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers,
    credentials: "include",
  });
  const payload = await readPayload<T>(response);

  return { response, payload };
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
  const [authScreen, setAuthScreen] = useState<AuthScreen>("checking");
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authMessage, setAuthMessage] = useState("");
  const [projects, setProjects] = useState<Project[]>([]);
  const [domains, setDomains] = useState<Domain[]>([]);
  const [message, setMessage] = useState("");
  const [deploymentLogs, setDeploymentLogs] = useState<
    Record<string, Deployment>
  >({});
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAuthSubmitting, setIsAuthSubmitting] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [deployingProjectId, setDeployingProjectId] = useState<string | null>(
    null,
  );
  const [setupForm, setSetupForm] = useState({
    name: "",
    email: "",
    password: "",
    confirmPassword: "",
  });
  const [loginForm, setLoginForm] = useState({
    email: "",
    password: "",
  });
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [form, setForm] = useState({
    name: "",
    repositoryUrl: "",
    rootDirectory: ".",
    buildCommand: "npm run build",
    startCommand: "npm run start",
    environmentVariables: "",
    port: "3000",
  });

  async function loadAuthStatus() {
    try {
      const { response, payload } = await apiRequest<
        ApiSuccess<AuthStatusResponse> | ApiError
      >("/api/auth/status");

      if (!response.ok || !("data" in payload)) {
        setAuthScreen("login");
        setAuthMessage(getErrorMessage(payload, "Unable to check auth status"));
        return;
      }

      if (payload.data.needsSetup) {
        setCurrentUser(null);
        setAuthScreen("setup");
        return;
      }

      if (payload.data.user) {
        setCurrentUser(payload.data.user);
        setAuthScreen("authenticated");
        return;
      }

      setCurrentUser(null);
      setAuthScreen("login");
    } catch {
      setAuthScreen("login");
      setAuthMessage("Unable to reach the API.");
    }
  }

  async function loadData(options: { silent?: boolean } = {}) {
    if (!options.silent) {
      setIsLoading(true);
    }

    try {
      const [projectResult, domainResult] = await Promise.all([
        apiRequest<ApiSuccess<Project[]> | ApiError>("/api/projects"),
        apiRequest<ApiSuccess<Domain[]> | ApiError>("/api/domains"),
      ]);

      if (!projectResult.response.ok || !("data" in projectResult.payload)) {
        setMessage(
          getErrorMessage(projectResult.payload, "Unable to load projects"),
        );
        return;
      }

      if (!domainResult.response.ok || !("data" in domainResult.payload)) {
        setMessage(
          getErrorMessage(domainResult.payload, "Unable to load domains"),
        );
        return;
      }

      setProjects(projectResult.payload.data);
      setDomains(domainResult.payload.data);
    } catch {
      setMessage("Unable to reach the API.");
    } finally {
      if (!options.silent) {
        setIsLoading(false);
      }
    }
  }

  useEffect(() => {
    void loadAuthStatus();
  }, []);

  useEffect(() => {
    if (authScreen !== "authenticated") {
      return;
    }

    void loadData();

    const interval = window.setInterval(() => {
      void loadData({ silent: true });
    }, 1000);

    return () => {
      window.clearInterval(interval);
    };
  }, [authScreen]);

  useEffect(() => {
    if (authScreen !== "authenticated") {
      return;
    }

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

            const { response, payload } = await apiRequest<
              ApiSuccess<Deployment> | ApiError
            >(`/api/projects/${project.id}/deployments/${deploymentId}`);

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
  }, [authScreen, projects]);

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

  function resetDashboardState() {
    setProjects([]);
    setDomains([]);
    setDeploymentLogs({});
    setMessage("");
    setIsLoading(true);
  }

  async function handleSetupRoot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsAuthSubmitting(true);
    setAuthMessage("");

    if (setupForm.password !== setupForm.confirmPassword) {
      setAuthMessage("Passwords do not match.");
      setIsAuthSubmitting(false);
      return;
    }

    try {
      const { response, payload } = await apiRequest<
        ApiSuccess<User> | ApiError
      >("/api/auth/setup", {
        method: "POST",
        body: JSON.stringify({
          name: setupForm.name,
          email: setupForm.email,
          password: setupForm.password,
        }),
      });

      if (!response.ok || !("data" in payload)) {
        setAuthMessage(
          getErrorMessage(payload, "Unable to create root account"),
        );
        return;
      }

      setLoginForm({
        email: payload.data.email,
        password: "",
      });
      setSetupForm({
        name: "",
        email: "",
        password: "",
        confirmPassword: "",
      });
      setAuthMessage("Root account created. Sign in to continue.");
      setAuthScreen("login");
    } catch {
      setAuthMessage("Unable to reach the API.");
    } finally {
      setIsAuthSubmitting(false);
    }
  }

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsAuthSubmitting(true);
    setAuthMessage("");

    try {
      const { response, payload } = await apiRequest<
        ApiSuccess<AuthenticatedResponse> | ApiError
      >("/api/auth/login", {
        method: "POST",
        body: JSON.stringify(loginForm),
      });

      if (!response.ok || !("data" in payload)) {
        setAuthMessage(getErrorMessage(payload, "Unable to sign in"));
        return;
      }

      setCurrentUser(payload.data.user);
      setLoginForm({
        email: payload.data.user.email,
        password: "",
      });
      setAuthScreen("authenticated");
      setMessage("");
    } catch {
      setAuthMessage("Unable to reach the API.");
    } finally {
      setIsAuthSubmitting(false);
    }
  }

  async function handleLogout() {
    setAuthMessage("");

    try {
      await apiRequest<ApiSuccess<{ ok: boolean }> | ApiError>(
        "/api/auth/logout",
        {
          method: "POST",
        },
      );
    } finally {
      setCurrentUser(null);
      setAuthScreen("login");
      resetDashboardState();
    }
  }

  async function handleChangePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsChangingPassword(true);
    setMessage("");

    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setMessage("New passwords do not match.");
      setIsChangingPassword(false);
      return;
    }

    try {
      const { response, payload } = await apiRequest<
        ApiSuccess<AuthenticatedResponse> | ApiError
      >("/api/auth/password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: passwordForm.currentPassword,
          newPassword: passwordForm.newPassword,
        }),
      });

      if (!response.ok || !("data" in payload)) {
        setMessage(getErrorMessage(payload, "Unable to change password"));
        return;
      }

      setCurrentUser(payload.data.user);
      setPasswordForm({
        currentPassword: "",
        newPassword: "",
        confirmPassword: "",
      });
      setMessage("Password changed.");
    } catch {
      setMessage("Unable to reach the API.");
    } finally {
      setIsChangingPassword(false);
    }
  }

  async function handleCreateProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage("");

    try {
      const { response, payload } = await apiRequest<
        ApiSuccess<Project> | ApiError
      >("/api/projects", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          port: Number(form.port),
        }),
      });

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
      const { response, payload } = await apiRequest<
        ApiSuccess<unknown> | ApiError
      >(`/api/projects/${projectId}/deployments`, {
        method: "POST",
      });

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

  if (authScreen !== "authenticated") {
    const isSetup = authScreen === "setup";

    return (
      <main className="auth-shell" aria-label="Glide authentication">
        <section className="auth-panel">
          <div>
            <p className="eyebrow">Glide</p>
            <h1>
              {authScreen === "checking"
                ? "Checking access"
                : isSetup
                  ? "Create root account"
                  : "Sign in"}
            </h1>
          </div>

          {authScreen === "checking" ? (
            <p className="empty-state">Checking session.</p>
          ) : null}

          {isSetup ? (
            <form className="auth-form" onSubmit={handleSetupRoot}>
              <label>
                Name
                <input
                  value={setupForm.name}
                  autoComplete="name"
                  onChange={(event) =>
                    setSetupForm((current) => ({
                      ...current,
                      name: event.target.value,
                    }))
                  }
                />
              </label>

              <label>
                Email
                <input
                  value={setupForm.email}
                  type="email"
                  autoComplete="email"
                  onChange={(event) =>
                    setSetupForm((current) => ({
                      ...current,
                      email: event.target.value,
                    }))
                  }
                />
              </label>

              <label>
                Password
                <input
                  value={setupForm.password}
                  type="password"
                  autoComplete="new-password"
                  onChange={(event) =>
                    setSetupForm((current) => ({
                      ...current,
                      password: event.target.value,
                    }))
                  }
                />
              </label>

              <label>
                Confirm password
                <input
                  value={setupForm.confirmPassword}
                  type="password"
                  autoComplete="new-password"
                  onChange={(event) =>
                    setSetupForm((current) => ({
                      ...current,
                      confirmPassword: event.target.value,
                    }))
                  }
                />
              </label>

              <button
                className="primary-button"
                type="submit"
                disabled={
                  isAuthSubmitting ||
                  !setupForm.name.trim() ||
                  !setupForm.email.trim() ||
                  !setupForm.password ||
                  !setupForm.confirmPassword
                }
              >
                {isAuthSubmitting ? "Creating" : "Create root"}
              </button>
            </form>
          ) : null}

          {authScreen === "login" ? (
            <form className="auth-form" onSubmit={handleLogin}>
              <label>
                Email
                <input
                  value={loginForm.email}
                  type="email"
                  autoComplete="email"
                  onChange={(event) =>
                    setLoginForm((current) => ({
                      ...current,
                      email: event.target.value,
                    }))
                  }
                />
              </label>

              <label>
                Password
                <input
                  value={loginForm.password}
                  type="password"
                  autoComplete="current-password"
                  onChange={(event) =>
                    setLoginForm((current) => ({
                      ...current,
                      password: event.target.value,
                    }))
                  }
                />
              </label>

              <button
                className="primary-button"
                type="submit"
                disabled={
                  isAuthSubmitting ||
                  !loginForm.email.trim() ||
                  !loginForm.password
                }
              >
                {isAuthSubmitting ? "Signing in" : "Sign in"}
              </button>
            </form>
          ) : null}

          {authMessage ? <p className="message">{authMessage}</p> : null}
        </section>
      </main>
    );
  }

  return (
    <main className="shell" aria-label="Glide dashboard">
      <section className="workspace">
        <header className="topbar">
          <div>
            <p className="eyebrow">Glide deployments</p>
            <h1>Ship a Next.js app</h1>
          </div>

          <div className="account-actions">
            <div className="account-summary">
              <strong>{currentUser?.name}</strong>
              <span>{currentUser?.email}</span>
            </div>

            <button
              className="secondary-button"
              type="button"
              onClick={() => void loadData()}
              disabled={isLoading}
            >
              {isLoading ? "Refreshing" : "Refresh"}
            </button>

            <button
              className="secondary-button"
              type="button"
              onClick={() => void handleLogout()}
            >
              Sign out
            </button>
          </div>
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

        <section className="security-panel" aria-label="Account security">
          <div className="section-heading compact-heading">
            <p className="eyebrow">Account</p>
            <h2>Password</h2>
          </div>

          <form className="password-form" onSubmit={handleChangePassword}>
            <label>
              Current password
              <input
                value={passwordForm.currentPassword}
                type="password"
                autoComplete="current-password"
                onChange={(event) =>
                  setPasswordForm((current) => ({
                    ...current,
                    currentPassword: event.target.value,
                  }))
                }
              />
            </label>

            <label>
              New password
              <input
                value={passwordForm.newPassword}
                type="password"
                autoComplete="new-password"
                onChange={(event) =>
                  setPasswordForm((current) => ({
                    ...current,
                    newPassword: event.target.value,
                  }))
                }
              />
            </label>

            <label>
              Confirm new password
              <input
                value={passwordForm.confirmPassword}
                type="password"
                autoComplete="new-password"
                onChange={(event) =>
                  setPasswordForm((current) => ({
                    ...current,
                    confirmPassword: event.target.value,
                  }))
                }
              />
            </label>

            <button
              className="secondary-button"
              type="submit"
              disabled={
                isChangingPassword ||
                !passwordForm.currentPassword ||
                !passwordForm.newPassword ||
                !passwordForm.confirmPassword
              }
            >
              {isChangingPassword ? "Changing" : "Change password"}
            </button>
          </form>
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
