import type {
  Deployment,
  DeploymentStatus,
  Domain,
  DomainStatus,
  Project,
  SslStatus,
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

const SSL_LABELS: Record<SslStatus, string> = {
  pending: "Pending",
  requesting: "Requesting",
  active: "Active",
  failed: "Failed",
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

function displayUrl(value: string): string {
  return value.replace(/^https?:\/\//, "");
}

function booleanLabel(value: boolean): string {
  return value ? "Yes" : "No";
}

function projectDomainLabel(project: Project): string {
  return project.domain || displayUrl(project.url);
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
  const [isSubmittingProject, setIsSubmittingProject] = useState(false);
  const [isSubmittingDomain, setIsSubmittingDomain] = useState(false);
  const [isAuthSubmitting, setIsAuthSubmitting] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [deployingProjectId, setDeployingProjectId] = useState<string | null>(
    null,
  );
  const [deletingProjectId, setDeletingProjectId] = useState<string | null>(
    null,
  );
  const [retryingDomainId, setRetryingDomainId] = useState<string | null>(null);
  const [updatingDomainId, setUpdatingDomainId] = useState<string | null>(null);
  const [deletingDomainId, setDeletingDomainId] = useState<string | null>(null);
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
  const [projectForm, setProjectForm] = useState({
    name: "",
    repositoryUrl: "",
    rootDirectory: ".",
    buildCommand: "npm run build",
    startCommand: "npm run start",
    environmentVariables: "",
    port: "3000",
    domain: "",
  });
  const [domainForm, setDomainForm] = useState({
    domain: "",
    projectId: "",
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
  const activeDomainsCount = useMemo(
    () => domains.filter((domain) => domain.status === "active").length,
    [domains],
  );
  const attachedDomainsCount = useMemo(
    () => domains.filter((domain) => Boolean(domain.projectId)).length,
    [domains],
  );
  const domainsByProjectId = useMemo(() => {
    const grouped = new Map<string, Domain[]>();

    for (const domain of domains) {
      if (!domain.projectId) {
        continue;
      }

      const projectDomains = grouped.get(domain.projectId) ?? [];
      projectDomains.push(domain);
      grouped.set(domain.projectId, projectDomains);
    }

    return grouped;
  }, [domains]);

  function updateProjectField(field: keyof typeof projectForm, value: string) {
    setProjectForm((current) => ({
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
    setIsSubmittingProject(true);
    setMessage("");

    try {
      const { response, payload } = await apiRequest<
        ApiSuccess<Project> | ApiError
      >("/api/projects", {
        method: "POST",
        body: JSON.stringify({
          ...projectForm,
          domain: projectForm.domain.trim() || undefined,
          port: Number(projectForm.port),
        }),
      });

      if (!response.ok || !("data" in payload)) {
        setMessage(getErrorMessage(payload, "Unable to create project"));
        return;
      }

      setMessage(`${payload.data.name} deployment started.`);
      setProjectForm({
        name: "",
        repositoryUrl: "",
        rootDirectory: ".",
        buildCommand: "npm run build",
        startCommand: "npm run start",
        environmentVariables: "",
        port: "3000",
        domain: "",
      });
      await loadData({ silent: true });
    } catch {
      setMessage("Unable to reach the API.");
    } finally {
      setIsSubmittingProject(false);
    }
  }

  async function handleCreateDomain(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmittingDomain(true);
    setMessage("");

    try {
      const { response, payload } = await apiRequest<
        ApiSuccess<Domain> | ApiError
      >("/api/domains", {
        method: "POST",
        body: JSON.stringify({
          domain: domainForm.domain,
          projectId: domainForm.projectId || null,
        }),
      });

      if (!response.ok || !("data" in payload)) {
        setMessage(getErrorMessage(payload, "Unable to add domain"));
        return;
      }

      setMessage(`${payload.data.domain} provisioning started.`);
      setDomainForm({
        domain: "",
        projectId: domainForm.projectId,
      });
      await loadData({ silent: true });
    } catch {
      setMessage("Unable to reach the API.");
    } finally {
      setIsSubmittingDomain(false);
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

  async function handleDeleteProject(project: Project) {
    const confirmed = window.confirm(`Delete project "${project.name}"?`);

    if (!confirmed) {
      return;
    }

    setDeletingProjectId(project.id);
    setMessage("");

    try {
      const { response, payload } = await apiRequest<
        ApiSuccess<Project> | ApiError
      >(`/api/projects/${project.id}`, {
        method: "DELETE",
      });

      if (!response.ok || !("data" in payload)) {
        setMessage(getErrorMessage(payload, "Unable to delete project"));
        return;
      }

      setMessage(`${project.name} deleted.`);
      await loadData({ silent: true });
    } catch {
      setMessage("Unable to reach the API.");
    } finally {
      setDeletingProjectId(null);
    }
  }

  async function handleAssignDomain(domain: Domain, projectId: string) {
    setUpdatingDomainId(domain.id);
    setMessage("");

    try {
      const { response, payload } = await apiRequest<
        ApiSuccess<Domain> | ApiError
      >(`/api/domains/${domain.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          projectId: projectId || null,
        }),
      });

      if (!response.ok || !("data" in payload)) {
        setMessage(getErrorMessage(payload, "Unable to update domain"));
        return;
      }

      setMessage(
        projectId
          ? `${domain.domain} assigned to ${
              projects.find((project) => project.id === projectId)?.name ??
              "project"
            }.`
          : `${domain.domain} detached.`,
      );
      await loadData({ silent: true });
    } catch {
      setMessage("Unable to reach the API.");
    } finally {
      setUpdatingDomainId(null);
    }
  }

  async function handleRetryDomain(domain: Domain) {
    setRetryingDomainId(domain.id);
    setMessage("");

    try {
      const { response, payload } = await apiRequest<
        ApiSuccess<Domain> | ApiError
      >(`/api/domains/${domain.id}/retry`, {
        method: "POST",
      });

      if (!response.ok || !("data" in payload)) {
        setMessage(getErrorMessage(payload, "Unable to retry domain"));
        return;
      }

      setMessage(`${domain.domain} provisioning restarted.`);
      await loadData({ silent: true });
    } catch {
      setMessage("Unable to reach the API.");
    } finally {
      setRetryingDomainId(null);
    }
  }

  async function handleDeleteDomain(domain: Domain) {
    const confirmed = window.confirm(`Delete domain "${domain.domain}"?`);

    if (!confirmed) {
      return;
    }

    setDeletingDomainId(domain.id);
    setMessage("");

    try {
      const { response, payload } = await apiRequest<
        ApiSuccess<Domain> | ApiError
      >(`/api/domains/${domain.id}`, {
        method: "DELETE",
      });

      if (!response.ok || !("data" in payload)) {
        setMessage(getErrorMessage(payload, "Unable to delete domain"));
        return;
      }

      setMessage(`${domain.domain} deleted.`);
      await loadData({ silent: true });
    } catch {
      setMessage("Unable to reach the API.");
    } finally {
      setDeletingDomainId(null);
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
            <p className="eyebrow">Glide</p>
            <h1>Deployment console</h1>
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

        <section className="metrics" aria-label="Deployment totals">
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
          <div>
            <span>Domains</span>
            <strong>{domains.length}</strong>
          </div>
          <div>
            <span>Assigned</span>
            <strong>{attachedDomainsCount}</strong>
          </div>
          <div>
            <span>SSL active</span>
            <strong>{activeDomainsCount}</strong>
          </div>
          <div>
            <span>Unassigned</span>
            <strong>{domains.length - attachedDomainsCount}</strong>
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

        <section className="creation-grid" aria-label="Create resources">
          <form className="deploy-form" onSubmit={handleCreateProject}>
            <div className="form-heading">
              <p className="eyebrow">New project</p>
              <h2>Repository</h2>
            </div>

            <label className="wide-field">
              Repository URL
              <input
                value={projectForm.repositoryUrl}
                onChange={(event) =>
                  updateProjectField("repositoryUrl", event.target.value)
                }
                placeholder="https://github.com/acme/next-app"
              />
            </label>

            <label>
              Project name
              <input
                value={projectForm.name}
                onChange={(event) =>
                  updateProjectField("name", event.target.value)
                }
                placeholder="next-app"
              />
            </label>

            <label>
              Primary domain
              <input
                value={projectForm.domain}
                onChange={(event) =>
                  updateProjectField("domain", event.target.value)
                }
                placeholder="app.example.com"
              />
            </label>

            <label>
              Root directory
              <input
                value={projectForm.rootDirectory}
                onChange={(event) =>
                  updateProjectField("rootDirectory", event.target.value)
                }
                placeholder="apps/web"
              />
            </label>

            <label>
              Build command
              <input
                value={projectForm.buildCommand}
                onChange={(event) =>
                  updateProjectField("buildCommand", event.target.value)
                }
              />
            </label>

            <label>
              Run command
              <input
                value={projectForm.startCommand}
                onChange={(event) =>
                  updateProjectField("startCommand", event.target.value)
                }
              />
            </label>

            <label>
              Container port
              <input
                value={projectForm.port}
                inputMode="numeric"
                onChange={(event) =>
                  updateProjectField("port", event.target.value)
                }
              />
            </label>

            <label className="wide-field">
              Environment variables
              <textarea
                value={projectForm.environmentVariables}
                onChange={(event) =>
                  updateProjectField("environmentVariables", event.target.value)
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
                isSubmittingProject ||
                !projectForm.repositoryUrl.trim() ||
                !projectForm.name.trim() ||
                !projectForm.buildCommand.trim() ||
                !projectForm.startCommand.trim() ||
                !projectForm.port.trim()
              }
            >
              {isSubmittingProject ? "Deploying" : "Create and deploy"}
            </button>
          </form>

          <form className="domain-form" onSubmit={handleCreateDomain}>
            <div className="form-heading">
              <p className="eyebrow">New domain</p>
              <h2>Custom hostname</h2>
            </div>

            <label>
              Domain
              <input
                value={domainForm.domain}
                onChange={(event) =>
                  setDomainForm((current) => ({
                    ...current,
                    domain: event.target.value,
                  }))
                }
                placeholder="www.example.com"
              />
            </label>

            <label>
              Project
              <select
                value={domainForm.projectId}
                onChange={(event) =>
                  setDomainForm((current) => ({
                    ...current,
                    projectId: event.target.value,
                  }))
                }
              >
                <option value="">Unassigned</option>
                {projects.map((project) => (
                  <option value={project.id} key={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>

            <button
              className="primary-button"
              type="submit"
              disabled={isSubmittingDomain || !domainForm.domain.trim()}
            >
              {isSubmittingDomain ? "Adding" : "Add domain"}
            </button>
          </form>
        </section>

        {message ? <p className="message">{message}</p> : null}

        <section aria-label="Projects">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Projects</p>
              <h2>Deployments</h2>
            </div>
          </div>

          <div className="project-list">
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
              const attachedDomains = domainsByProjectId.get(project.id) ?? [];

              return (
                <article className="project-row" key={project.id}>
                  <div className="project-main">
                    <div>
                      <strong>{project.name}</strong>
                      <span>{project.repositoryUrl}</span>
                    </div>
                    <a href={project.url} target="_blank" rel="noreferrer">
                      {displayUrl(project.url)}
                    </a>
                  </div>

                  <div className="project-meta">
                    <span className={`deploy-pill deploy-${status}`}>
                      {DEPLOYMENT_LABELS[status]}
                    </span>
                    <span>Root {project.rootDirectory}</span>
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

                  <div className="project-domains">
                    <span className="domain-chip primary-domain">
                      {projectDomainLabel(project)}
                    </span>
                    {attachedDomains.map((domain) => (
                      <span className="domain-chip" key={domain.id}>
                        {domain.domain}
                      </span>
                    ))}
                    {attachedDomains.length === 0 ? (
                      <span className="muted-chip">No extra domains</span>
                    ) : null}
                  </div>

                  {deployment?.error ? (
                    <p className="row-error">{deployment.error}</p>
                  ) : null}

                  {deployment ? (
                    <pre className="deployment-log" aria-label="Deployment log">
                      {deploymentLog?.logs || "Waiting for deployment logs..."}
                    </pre>
                  ) : null}

                  <div className="row-actions">
                    <button
                      className="secondary-button compact"
                      type="button"
                      onClick={() => void handleDeploy(project.id)}
                      disabled={deployingProjectId === project.id}
                    >
                      {deployingProjectId === project.id
                        ? "Starting"
                        : "Redeploy"}
                    </button>

                    <button
                      className="danger-button compact"
                      type="button"
                      onClick={() => void handleDeleteProject(project)}
                      disabled={deletingProjectId === project.id}
                    >
                      {deletingProjectId === project.id ? "Deleting" : "Delete"}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <section className="domain-panel" aria-label="Domains">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Domains</p>
              <h2>DNS and SSL</h2>
            </div>
          </div>

          <div className="domain-list">
            {domains.length === 0 ? (
              <p className="empty-state">No custom domains yet.</p>
            ) : null}

            {domains.map((domain) => (
              <article className="domain-row" key={domain.id}>
                <div className="domain-name">
                  <strong>{domain.domain}</strong>
                  <span>{domain.projectName ?? "Unassigned"}</span>
                  {domain.lastError ? <em>{domain.lastError}</em> : null}
                </div>

                <span className={`status-pill status-${domain.status}`}>
                  {STATUS_LABELS[domain.status]}
                </span>

                <span className={`ssl-pill ssl-${domain.sslStatus}`}>
                  {SSL_LABELS[domain.sslStatus]}
                </span>

                <div className="domain-checks">
                  <span>DNS {booleanLabel(domain.dnsResolved)}</span>
                  <span>HTTPS {booleanLabel(domain.httpsReachable)}</span>
                </div>

                <label className="assignment-control">
                  Project
                  <select
                    value={domain.projectId ?? ""}
                    disabled={updatingDomainId === domain.id}
                    onChange={(event) =>
                      void handleAssignDomain(domain, event.target.value)
                    }
                  >
                    <option value="">Unassigned</option>
                    {projects.map((project) => (
                      <option value={project.id} key={project.id}>
                        {project.name}
                      </option>
                    ))}
                  </select>
                </label>

                <time dateTime={domain.updatedAt}>
                  {formatDate(domain.updatedAt)}
                </time>

                <div className="row-actions">
                  <button
                    className="secondary-button compact"
                    type="button"
                    onClick={() => void handleRetryDomain(domain)}
                    disabled={retryingDomainId === domain.id}
                  >
                    {retryingDomainId === domain.id ? "Retrying" : "Retry"}
                  </button>

                  <button
                    className="danger-button compact"
                    type="button"
                    onClick={() => void handleDeleteDomain(domain)}
                    disabled={deletingDomainId === domain.id}
                  >
                    {deletingDomainId === domain.id ? "Deleting" : "Delete"}
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      </section>
    </main>
  );
}
