import {
  CheckCircle,
  Clock,
  Database,
  Desktop,
  DeviceMobile,
  Envelope,
  GithubLogo,
  GlobeHemisphereWest,
  Key,
  MapPin,
  Plus,
  ShieldCheck,
  Trash,
  User,
  UsersThree,
  WarningCircle,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";
import {
  PERMISSIONS,
  type DeploymentSettings,
  type Permission,
  type ServerNode,
  type ServerRegistrationToken,
  type UserRole,
} from "@glide/shared";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";

import { PageHeading } from "@/components/ui/page-heading";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { cn } from "@/lib/utils";

type SettingsSection =
  | "permissions"
  | "users"
  | "github"
  | "password"
  | "sessions"
  | "servers"
  | "backups"
  | "dashboard-domain"
  | "email";

type DashboardDomainSettings = {
  dashboardDomain: string | null;
  wildcardDomains: string[];
  wildcardChecks: Record<string, string[]>;
};

type DashboardDomainForm = {
  dashboardDomain: string;
  wildcardDomains: string[];
};

type Session = {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  browser: string | null;
  os: string | null;
  device: string | null;
  location: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt: string | null;
  isCurrent: boolean;
};

type BackupProvider = "local" | "s3" | "r2" | "google_drive";

type BackupTarget = {
  id: string;
  provider: BackupProvider;
  name: string;
  config: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
};

const settingsTabs: Array<{
  id: SettingsSection;
  icon: PhosphorIcon;
  label: string;
  requires?: Permission | "admin";
}> = [
  { id: "permissions", icon: User, label: "My Permissions" },
  { id: "users", icon: UsersThree, label: "Users" },
  {
    id: "github",
    icon: GithubLogo,
    label: "GitHub",
    requires: "github:view",
  },
  { id: "password", icon: Key, label: "Password" },
  { id: "sessions", icon: ShieldCheck, label: "Sessions" },
  {
    id: "servers",
    icon: Desktop,
    label: "Servers",
    requires: "admin",
  },
  {
    id: "dashboard-domain",
    icon: GlobeHemisphereWest,
    label: "Dashboard Domain",
    requires: "admin",
  },
  {
    id: "backups",
    icon: Database,
    label: "Backups",
    requires: "admin",
  },
  {
    id: "email",
    icon: Envelope,
    label: "Email",
    requires: "admin",
  },
];

export function SettingsPage() {
  const { hasPermission, user } = useAuth();
  const [activeSection, setActiveSection] =
    useState<SettingsSection>("permissions");
  const visibleTabs = settingsTabs.filter((tab) => {
    if (tab.id === "users") {
      return (
        hasPermission("users:view") ||
        hasPermission("users:create") ||
        hasPermission("users:edit") ||
        hasPermission("users:delete") ||
        hasPermission("users:permissions:edit")
      );
    }

    if (tab.id === "github") {
      return (
        hasPermission("github:view") ||
        hasPermission("github:connect") ||
        hasPermission("github:edit")
      );
    }

    if (!tab.requires) {
      return true;
    }

    if (tab.requires === "admin") {
      return user?.role === "admin";
    }

    return hasPermission(tab.requires);
  });

  return (
    <>
      <PageHeading
        eyebrow="Account"
        title="Settings"
        description="Workspace defaults, security preferences, and the people who can sign in."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <nav className="flex flex-col gap-1 rounded-md border border-border bg-background p-2">
          {visibleTabs.map((tab) => (
            <SettingsTab
              key={tab.id}
              icon={tab.icon}
              label={tab.label}
              active={activeSection === tab.id}
              onClick={() => setActiveSection(tab.id)}
            />
          ))}
        </nav>

        <div className="flex flex-col gap-6 lg:col-span-2">
          {activeSection === "permissions" ? <PermissionsCard /> : null}
          {activeSection === "users" ? <UsersCard /> : null}
          {activeSection === "github" ? <GithubSettingsCard /> : null}
          {activeSection === "password" ? <PasswordCard /> : null}
          {activeSection === "sessions" ? <SessionsCard /> : null}
          {activeSection === "servers" ? <ServersSettingsCard /> : null}
          {activeSection === "backups" ? <BackupTargetsCard /> : null}
          {activeSection === "dashboard-domain" ? (
            <DashboardDomainCard />
          ) : null}
          {activeSection === "email" ? <EmailSettingsCard /> : null}
        </div>
      </div>
    </>
  );
}

function SettingsTab({
  icon: Icon,
  label,
  active,
  onClick,
}: {
  icon: PhosphorIcon;
  label: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm transition-colors",
        active
          ? "border border-border bg-secondary text-foreground"
          : "border border-transparent text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
      )}
    >
      <Icon size={16} weight={active ? "fill" : "regular"} />
      {label}
    </button>
  );
}

type ManagedUser = {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
  role: UserRole;
  permissions: Permission[];
  createdAt: string;
  updatedAt: string;
};

type UserFormState = {
  id: string | null;
  name: string;
  email: string;
  password: string;
  permissions: Permission[];
};

const emptyUserForm: UserFormState = {
  id: null,
  name: "",
  email: "",
  password: "",
  permissions: [],
};

function UsersCard() {
  const { hasPermission, user: currentUser } = useAuth();
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [form, setForm] = useState<UserFormState>(emptyUserForm);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isEditing = Boolean(form.id);
  const canCreate = hasPermission("users:create");
  const canEditIdentity = hasPermission("users:edit");
  const canEditPermissions = hasPermission("users:permissions:edit");

  useEffect(() => {
    let cancelled = false;

    async function loadUsers() {
      try {
        const nextUsers = await apiFetch<ManagedUser[]>("/users");

        if (cancelled) {
          return;
        }

        setUsers(nextUsers);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(errorMessage(err, "Unable to load users."));
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void loadUsers();

    return () => {
      cancelled = true;
    };
  }, []);

  function resetForm() {
    setForm(emptyUserForm);
  }

  function startEdit(user: ManagedUser) {
    if (!canEditUser(user)) {
      return;
    }

    setForm({
      id: user.id,
      name: user.name,
      email: user.email,
      password: "",
      permissions: user.permissions,
    });
    setMessage(null);
    setError(null);
  }

  function togglePermission(permission: Permission) {
    if (!canEditPermissions) {
      return;
    }

    setForm((current) => ({
      ...current,
      permissions: current.permissions.includes(permission)
        ? current.permissions.filter((item) => item !== permission)
        : [...current.permissions, permission],
    }));
  }

  function canEditUser(user: ManagedUser): boolean {
    if (user.role === "admin" || user.id === currentUser?.id) {
      return false;
    }

    return canEditIdentity || canEditPermissions;
  }

  function canDeleteUser(user: ManagedUser): boolean {
    if (user.role === "admin" || user.id === currentUser?.id) {
      return false;
    }

    return hasPermission("users:delete");
  }

  async function loadAfterMutation() {
    const nextUsers = await apiFetch<ManagedUser[]>("/users");
    setUsers(nextUsers);
  }

  async function saveUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSaving) {
      return;
    }

    setIsSaving(true);
    setMessage(null);
    setError(null);

    try {
      const payload: Record<string, unknown> = {};

      if (!isEditing || canEditIdentity) {
        payload.name = form.name.trim();
        payload.email = form.email.trim();
      }

      if (!isEditing || canEditPermissions) {
        payload.permissions = form.permissions;
      }

      if (!isEditing) {
        payload.password = form.password;
      }

      await apiFetch<ManagedUser>(isEditing ? `/users/${form.id}` : "/users", {
        method: isEditing ? "PATCH" : "POST",
        body: JSON.stringify(payload),
      });

      await loadAfterMutation();
      resetForm();
      setMessage(isEditing ? "User updated." : "User created.");
    } catch (err) {
      setError(errorMessage(err, "Unable to save user."));
    } finally {
      setIsSaving(false);
    }
  }

  async function deleteUser(user: ManagedUser) {
    if (!canDeleteUser(user)) {
      return;
    }

    if (!window.confirm(`Delete ${user.name}?`)) {
      return;
    }

    setDeletingId(user.id);
    setMessage(null);
    setError(null);

    try {
      await apiFetch<ManagedUser>(`/users/${user.id}`, { method: "DELETE" });
      await loadAfterMutation();
      if (form.id === user.id) {
        resetForm();
      }
      setMessage("User deleted.");
    } catch (err) {
      setError(errorMessage(err, "Unable to delete user."));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section className="flex flex-col gap-5 rounded-md border border-border bg-background p-5">
      <div>
        <h2 className="text-sm font-semibold text-foreground">Users</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Create users directly with a password and assign permissions.
        </p>
      </div>

      {error ? (
        <StatusMessage tone="error" message={error} />
      ) : message ? (
        <StatusMessage tone="success" message={message} />
      ) : null}

      {canCreate || isEditing ? (
        <form
          onSubmit={saveUser}
          className="flex flex-col gap-4 rounded-md border border-border bg-secondary/20 p-4"
        >
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-xs font-semibold uppercase tracking-[0.15em] text-muted-foreground">
              {isEditing ? "Edit user" : "Create user"}
            </h3>
            {isEditing ? (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                New user
              </button>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field
              label="Name"
              value={form.name}
              disabled={isEditing && !canEditIdentity}
              onChange={(value) =>
                setForm((current) => ({ ...current, name: value }))
              }
            />
            <Field
              label="Email"
              type="email"
              value={form.email}
              disabled={isEditing && !canEditIdentity}
              onChange={(value) =>
                setForm((current) => ({ ...current, email: value }))
              }
            />
            {!isEditing ? (
              <Field
                label="Password"
                type="password"
                value={form.password}
                onChange={(value) =>
                  setForm((current) => ({ ...current, password: value }))
                }
              />
            ) : null}
          </div>

          <PermissionChecklist
            disabled={!canEditPermissions}
            permissions={PERMISSIONS}
            selected={form.permissions}
            onToggle={togglePermission}
          />

          <div className="flex justify-end border-t border-border pt-4">
            <button
              type="submit"
              disabled={isSaving}
              className="rounded-md bg-foreground px-4 py-1.5 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSaving ? "Saving..." : isEditing ? "Save user" : "Create user"}
            </button>
          </div>
        </form>
      ) : null}

      <div className="overflow-hidden rounded-md border border-border">
        {isLoading ? (
          <div className="px-4 py-3 text-sm text-muted-foreground">
            Loading users...
          </div>
        ) : users.length === 0 ? (
          <div className="px-4 py-3 text-sm text-muted-foreground">
            No users visible to your account.
          </div>
        ) : (
          users.map((user, index) => (
            <div
              key={user.id}
              className={cn(
                "flex flex-col gap-3 border-border p-4 md:flex-row md:items-center md:justify-between",
                index > 0 ? "border-t" : "",
              )}
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-foreground">
                    {user.name}
                  </span>
                  <RoleBadge role={user.role} />
                  {user.id === currentUser?.id ? (
                    <span className="rounded-md border border-chart-2/30 bg-chart-2/10 px-2 py-0.5 text-[11px] font-medium text-chart-2">
                      You
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
                  {user.email}
                </p>
                <p className="mt-2 text-xs text-muted-foreground">
                  {user.role === "admin"
                    ? "All permissions"
                    : `${user.permissions.length} permissions`}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {canEditUser(user) ? (
                  <button
                    type="button"
                    onClick={() => startEdit(user)}
                    className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary"
                  >
                    Edit
                  </button>
                ) : null}
                {canDeleteUser(user) ? (
                  <button
                    type="button"
                    onClick={() => void deleteUser(user)}
                    disabled={deletingId === user.id}
                    className="rounded-md border border-destructive/40 px-3 py-1.5 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {deletingId === user.id ? "Deleting..." : "Delete"}
                  </button>
                ) : null}
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

function PermissionsCard() {
  const { user } = useAuth();
  const permissions =
    user?.role === "admin" ? PERMISSIONS : (user?.permissions ?? []);

  return (
    <section className="flex flex-col gap-5 rounded-md border border-border bg-background p-5">
      <div>
        <h2 className="text-sm font-semibold text-foreground">
          My Permissions
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Your account can view these permissions, but only authorized admins
          can change them.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <RoleBadge role={user?.role ?? "user"} />
        {user?.role === "admin" ? (
          <span className="rounded-md border border-chart-2/30 bg-chart-2/10 px-2 py-0.5 text-[11px] font-medium text-chart-2">
            All access
          </span>
        ) : null}
      </div>

      <PermissionChecklist
        disabled
        permissions={PERMISSIONS}
        selected={[...permissions]}
      />
    </section>
  );
}

function PermissionChecklist({
  disabled,
  permissions,
  selected,
  onToggle,
}: {
  disabled: boolean;
  permissions: readonly Permission[];
  selected: readonly Permission[];
  onToggle?: (permission: Permission) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {permissions.map((permission) => {
        const checked = selected.includes(permission);
        return (
          <label
            key={permission}
            className={cn(
              "flex items-center gap-2 rounded-md border border-border px-3 py-2 text-xs",
              checked
                ? "bg-secondary text-foreground"
                : "bg-background text-muted-foreground",
              disabled ? "cursor-default opacity-80" : "cursor-pointer",
            )}
          >
            <input
              type="checkbox"
              checked={checked}
              disabled={disabled}
              onChange={() => onToggle?.(permission)}
            />
            <span className="font-mono">{permission}</span>
          </label>
        );
      })}
    </div>
  );
}

function RoleBadge({ role }: { role: UserRole }) {
  return (
    <span className="rounded-md border border-border bg-secondary px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
      {roleLabel(role)}
    </span>
  );
}

function roleLabel(role: UserRole): string {
  switch (role) {
    case "admin":
      return "Admin";
    case "user":
      return "User";
  }
}

type GithubConnectionMode = "none" | "manual" | "managed";

type GithubSettingsResponse = {
  mode: GithubConnectionMode;
  manualTokenSet: boolean;
  connectorUrl: string | null;
  connectorConnectionId: string | null;
  connectorConnectionSecretSet: boolean;
  connectorConnected: boolean;
  githubAccount: string | null;
  installationId: string | null;
  updatedAt: string;
};

type GithubTestResponse = {
  ok: true;
  account: string | null;
  repoCount: number;
};

function GithubSettingsCard() {
  const { hasPermission } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [settings, setSettings] = useState<GithubSettingsResponse | null>(null);
  const [mode, setMode] = useState<GithubConnectionMode>("none");
  const [manualToken, setManualToken] = useState("");
  const [connectorUrl, setConnectorUrl] = useState("");
  const [repoCount, setRepoCount] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canEdit = hasPermission("github:edit");
  const canConnect = hasPermission("github:connect");

  function applySettings(next: GithubSettingsResponse) {
    setSettings(next);
    setMode(next.mode);
    setConnectorUrl(next.connectorUrl ?? "");
    setManualToken("");
  }

  async function loadSettings() {
    const next = await apiFetch<GithubSettingsResponse>("/github/settings");
    applySettings(next);
  }

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const next = await apiFetch<GithubSettingsResponse>("/github/settings");

        if (cancelled) return;

        applySettings(next);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(errorMessage(err, "Unable to load GitHub settings."));
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (searchParams.get("githubCallback") !== "1") {
      return;
    }

    const connectionId = searchParams.get("connectionId");
    const connectionSecret = searchParams.get("connectionSecret");
    const installationId = searchParams.get("installationId");
    const githubAccount = searchParams.get("githubAccount");
    const state = searchParams.get("state");

    if (!connectionId || !connectionSecret || !installationId || !state) {
      setError("GitHub connector callback was missing required values.");
      return;
    }

    let cancelled = false;

    async function saveConnection() {
      setIsSaving(true);
      setMessage(null);
      setError(null);

      try {
        const next = await apiFetch<GithubSettingsResponse>(
          "/github/connection",
          {
            method: "PUT",
            body: JSON.stringify({
              connectionId,
              connectionSecret,
              installationId,
              githubAccount,
              state,
            }),
          },
        );

        if (cancelled) return;

        applySettings(next);
        setMessage("GitHub connector connected.");
        setSearchParams({});
      } catch (err) {
        if (!cancelled) {
          setError(errorMessage(err, "Unable to save GitHub connection."));
        }
      } finally {
        if (!cancelled) {
          setIsSaving(false);
        }
      }
    }

    void saveConnection();

    return () => {
      cancelled = true;
    };
  }, [searchParams, setSearchParams]);

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canEdit || isSaving) return;

    setIsSaving(true);
    setMessage(null);
    setError(null);

    const payload: Record<string, unknown> = {
      mode,
    };

    if (mode === "manual" && manualToken.trim()) {
      payload.manualToken = manualToken.trim();
    }

    if (mode === "managed") {
      payload.connectorUrl = connectorUrl.trim();
    }

    try {
      const next = await apiFetch<GithubSettingsResponse>("/github/settings", {
        method: "PUT",
        body: JSON.stringify(payload),
      });

      applySettings(next);
      setRepoCount(null);
      setMessage("GitHub settings saved.");
    } catch (err) {
      setError(errorMessage(err, "Unable to save GitHub settings."));
    } finally {
      setIsSaving(false);
    }
  }

  async function testConnection() {
    if (isTesting) return;

    setIsTesting(true);
    setMessage(null);
    setError(null);

    try {
      const result = await apiFetch<GithubTestResponse>("/github/test", {
        method: "POST",
      });
      setRepoCount(result.repoCount);
      setMessage(
        `Connected${result.account ? ` as ${result.account}` : ""}. ${result.repoCount} repositories visible.`,
      );
      await loadSettings();
    } catch (err) {
      setError(errorMessage(err, "GitHub connection test failed."));
    } finally {
      setIsTesting(false);
    }
  }

  async function listRepositories() {
    setIsTesting(true);
    setMessage(null);
    setError(null);

    try {
      const repos = await apiFetch<Array<{ id: number }>>("/github/repos");
      setRepoCount(repos.length);
      setMessage(`${repos.length} repositories visible.`);
    } catch (err) {
      setError(errorMessage(err, "Unable to list GitHub repositories."));
    } finally {
      setIsTesting(false);
    }
  }

  async function connectWithGithub() {
    if (!canConnect || !canEdit || isSaving) return;

    setIsSaving(true);
    setMessage(null);
    setError(null);

    try {
      await apiFetch<GithubSettingsResponse>("/github/settings", {
        method: "PUT",
        body: JSON.stringify({
          mode: "managed",
          connectorUrl: connectorUrl.trim(),
        }),
      });
      const result = await apiFetch<{ url: string; state: string }>(
        "/github/connect-url",
      );
      window.location.assign(result.url);
    } catch (err) {
      setError(errorMessage(err, "Unable to start GitHub connector flow."));
      setIsSaving(false);
    }
  }

  async function disconnectConnector() {
    if (!canConnect || !window.confirm("Disconnect the GitHub connector?")) {
      return;
    }

    setIsSaving(true);
    setMessage(null);
    setError(null);

    try {
      const next = await apiFetch<GithubSettingsResponse>(
        "/github/connection",
        { method: "DELETE" },
      );
      applySettings(next);
      setRepoCount(null);
      setMessage("GitHub connector disconnected.");
    } catch (err) {
      setError(errorMessage(err, "Unable to disconnect GitHub connector."));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className="flex flex-col gap-5 rounded-md border border-border bg-background p-5">
      <div>
        <h2 className="text-sm font-semibold text-foreground">GitHub</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Connect private repositories with a local token or the managed Glide
          GitHub connector.
        </p>
      </div>

      {error ? (
        <StatusMessage tone="error" message={error} />
      ) : message ? (
        <StatusMessage tone="success" message={message} />
      ) : null}

      <form className="flex flex-col gap-5" onSubmit={saveSettings}>
        <div className="grid grid-cols-3 gap-2">
          {(["none", "manual", "managed"] as const).map((option) => (
            <button
              key={option}
              type="button"
              disabled={!canEdit || isLoading || isSaving}
              onClick={() => setMode(option)}
              className={cn(
                "rounded-md border px-3 py-2 text-xs font-medium transition-colors",
                mode === option
                  ? "border-foreground bg-secondary text-foreground"
                  : "border-border bg-background text-muted-foreground hover:bg-secondary/60",
              )}
            >
              {option === "none"
                ? "None"
                : option === "manual"
                  ? "Manual token"
                  : "Managed connector"}
            </button>
          ))}
        </div>

        {mode === "manual" ? (
          <div className="flex flex-col gap-3">
            <Field
              label={
                settings?.manualTokenSet
                  ? "GitHub token (saved, paste to replace)"
                  : "GitHub token"
              }
              type="password"
              value={manualToken}
              disabled={!canEdit || isLoading || isSaving}
              onChange={setManualToken}
            />
            <p className="text-xs text-muted-foreground">
              Use a fine-grained token with repository metadata and contents
              read access. The raw token is never returned after save.
            </p>
          </div>
        ) : null}

        {mode === "managed" ? (
          <div className="flex flex-col gap-4">
            <Field
              label="Connector URL"
              value={connectorUrl}
              placeholder="https://github-connector.example.com"
              disabled={!canEdit || isLoading || isSaving}
              onChange={setConnectorUrl}
            />
            {settings?.connectorConnected ? (
              <div className="rounded-md border border-border bg-secondary/30 px-3 py-2 text-xs text-muted-foreground">
                Connected
                {settings.githubAccount ? ` as ${settings.githubAccount}` : ""}
                {settings.installationId
                  ? ` (installation ${settings.installationId})`
                  : ""}
                .
              </div>
            ) : (
              <div className="rounded-md border border-border bg-secondary/30 px-3 py-2 text-xs text-muted-foreground">
                Not connected yet.
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void connectWithGithub()}
                disabled={!canConnect || !canEdit || isLoading || isSaving}
                className="rounded-md bg-foreground px-4 py-1.5 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Connect with GitHub
              </button>
              {settings?.connectorConnected ? (
                <button
                  type="button"
                  onClick={() => void disconnectConnector()}
                  disabled={!canConnect || isSaving}
                  className="rounded-md border border-destructive/40 px-4 py-1.5 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Disconnect
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <div className="text-xs text-muted-foreground">
            {repoCount === null
              ? "Repository count unavailable."
              : `${repoCount} repositories visible.`}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void testConnection()}
              disabled={isLoading || isTesting || mode === "none"}
              className="rounded-md border border-border bg-background px-4 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isTesting ? "Testing..." : "Test"}
            </button>
            <button
              type="button"
              onClick={() => void listRepositories()}
              disabled={isLoading || isTesting || mode === "none"}
              className="rounded-md border border-border bg-background px-4 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-60"
            >
              List repos
            </button>
            <button
              type="submit"
              disabled={!canEdit || isLoading || isSaving}
              className="rounded-md bg-foreground px-4 py-1.5 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSaving ? "Saving..." : "Save"}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}

type DeploymentSettingsForm = Omit<
  DeploymentSettings,
  "registryPasswordSet"
> & {
  registryPassword: string;
  registryPasswordSet: boolean;
};

const emptyDeploymentSettingsForm: DeploymentSettingsForm = {
  defaultBuildServerId: null,
  defaultDeployServerId: null,
  registryHost: "",
  registryNamespace: "",
  registryUsername: "",
  registryPassword: "",
  registryPasswordSet: false,
  workerImage: "ghcr.io/glide-sh/glide-worker:latest",
};

function ServersSettingsCard() {
  const [nodes, setNodes] = useState<ServerNode[]>([]);
  const [form, setForm] = useState<DeploymentSettingsForm>(
    emptyDeploymentSettingsForm,
  );
  const [registrationToken, setRegistrationToken] =
    useState<ServerRegistrationToken | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [busyNodeId, setBusyNodeId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setIsLoading(true);
    setError(null);

    try {
      const [nextNodes, settings] = await Promise.all([
        apiFetch<ServerNode[]>("/server-nodes"),
        apiFetch<DeploymentSettings>("/settings/deployment"),
      ]);
      setNodes(nextNodes);
      setForm({
        ...settings,
        registryPassword: "",
        registryPasswordSet: settings.registryPasswordSet,
      });
    } catch (err) {
      setError(errorMessage(err, "Unable to load server settings."));
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function updateField<K extends keyof DeploymentSettingsForm>(
    field: K,
    value: DeploymentSettingsForm[K],
  ) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    setMessage(null);

    try {
      const next = await apiFetch<DeploymentSettings>("/settings/deployment", {
        method: "PUT",
        body: JSON.stringify({
          defaultBuildServerId: form.defaultBuildServerId || null,
          defaultDeployServerId: form.defaultDeployServerId || null,
          registryHost: form.registryHost,
          registryNamespace: form.registryNamespace,
          registryUsername: form.registryUsername,
          ...(form.registryPassword
            ? { registryPassword: form.registryPassword }
            : {}),
          workerImage: form.workerImage,
        }),
      });
      setForm({
        ...next,
        registryPassword: "",
        registryPasswordSet: next.registryPasswordSet,
      });
      setMessage("Deployment settings saved.");
    } catch (err) {
      setError(errorMessage(err, "Unable to save deployment settings."));
    } finally {
      setIsSaving(false);
    }
  }

  async function createToken() {
    setError(null);
    setMessage(null);

    try {
      setRegistrationToken(
        await apiFetch<ServerRegistrationToken>(
          "/server-nodes/registration-tokens",
          {
            method: "POST",
            body: JSON.stringify({ workerImage: form.workerImage }),
          },
        ),
      );
    } catch (err) {
      setError(errorMessage(err, "Unable to create add-server command."));
    }
  }

  async function testNode(node: ServerNode) {
    setBusyNodeId(node.id);
    setError(null);
    setMessage(null);

    try {
      const result = await apiFetch<{ ok: boolean; error?: string }>(
        `/server-nodes/${node.id}/test`,
        { method: "POST" },
      );
      setMessage(
        result.ok
          ? `${node.name} is reachable.`
          : `${node.name} did not respond: ${result.error ?? "unknown error"}`,
      );
    } catch (err) {
      setError(errorMessage(err, "Unable to test server."));
    } finally {
      setBusyNodeId(null);
    }
  }

  async function deleteNode(node: ServerNode) {
    if (
      !window.confirm(
        `Remove ${node.name}? Existing deployments keep their records.`,
      )
    ) {
      return;
    }

    setBusyNodeId(node.id);
    setError(null);

    try {
      await apiFetch(`/server-nodes/${node.id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(errorMessage(err, "Unable to remove server."));
    } finally {
      setBusyNodeId(null);
    }
  }

  return (
    <section className="rounded-md border border-border bg-background p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Servers</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Register worker/deploy servers and set deployment defaults.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void createToken()}
          className="inline-flex h-8 items-center gap-2 rounded-md bg-foreground px-3 text-xs font-medium text-background transition-opacity hover:opacity-90"
        >
          <Plus size={13} />
          Add server
        </button>
      </div>

      {error ? <StatusMessage tone="error" message={error} /> : null}
      {message ? <StatusMessage tone="success" message={message} /> : null}

      {registrationToken ? (
        <div className="mt-4 rounded-md border border-border bg-secondary/30 p-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-medium text-foreground">
              Run this on the new server
            </p>
            <span className="font-mono text-[10px] text-muted-foreground">
              Expires {formatRelativeTime(registrationToken.expiresAt)}
            </span>
          </div>
          <pre className="mt-2 overflow-auto rounded-md bg-black p-3 font-mono text-[11px] leading-relaxed text-green-400">
            {registrationToken.command}
          </pre>
        </div>
      ) : null}

      <form onSubmit={save} className="mt-5 flex flex-col gap-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <ServerSettingsSelect
            label="Default build server"
            nodes={nodes.filter((node) => node.capabilities.includes("build"))}
            value={form.defaultBuildServerId ?? ""}
            onChange={(value) =>
              updateField("defaultBuildServerId", value || null)
            }
          />
          <ServerSettingsSelect
            label="Default deploy server"
            nodes={nodes.filter((node) => node.capabilities.includes("deploy"))}
            value={form.defaultDeployServerId ?? ""}
            onChange={(value) =>
              updateField("defaultDeployServerId", value || null)
            }
          />
          <Field
            label="Registry host"
            value={form.registryHost}
            placeholder="ghcr.io"
            onChange={(value) => updateField("registryHost", value)}
          />
          <Field
            label="Registry namespace"
            value={form.registryNamespace}
            placeholder="org-or-user"
            onChange={(value) => updateField("registryNamespace", value)}
          />
          <Field
            label="Registry username"
            value={form.registryUsername}
            onChange={(value) => updateField("registryUsername", value)}
          />
          <Field
            label={
              form.registryPasswordSet
                ? "Registry password (set)"
                : "Registry password"
            }
            type="password"
            value={form.registryPassword}
            placeholder={form.registryPasswordSet ? "Leave blank to keep" : ""}
            onChange={(value) => updateField("registryPassword", value)}
          />
          <Field
            label="Worker image"
            value={form.workerImage}
            onChange={(value) => updateField("workerImage", value)}
          />
        </div>

        <div className="flex justify-end border-t border-border pt-4">
          <button
            type="submit"
            disabled={isLoading || isSaving}
            className="rounded-md bg-foreground px-4 py-1.5 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSaving ? "Saving..." : "Save server settings"}
          </button>
        </div>
      </form>

      <div className="mt-5 overflow-hidden rounded-md border border-border">
        {nodes.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-muted-foreground">
            {isLoading ? "Loading servers..." : "No servers registered."}
          </div>
        ) : (
          nodes.map((node, index) => (
            <div
              key={node.id}
              className={[
                "grid grid-cols-1 gap-3 px-4 py-3 md:grid-cols-[1fr_auto]",
                index > 0 ? "border-t border-border" : "",
              ].join(" ")}
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-foreground">
                    {node.name}
                  </span>
                  <span
                    className={cn(
                      "rounded-sm border px-1.5 py-0.5 font-mono text-[10px] uppercase",
                      node.status === "online"
                        ? "border-chart-2/30 text-chart-2"
                        : "border-border text-muted-foreground",
                    )}
                  >
                    {node.status}
                  </span>
                  {node.allowInsecureWorkerHttp ? (
                    <span className="rounded-sm border border-yellow-500/40 px-1.5 py-0.5 text-[10px] uppercase text-yellow-600 dark:text-yellow-400">
                      HTTP
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
                  {node.workerUrl} / route {node.routingHost}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {node.capabilities.join(", ")} / heartbeat{" "}
                  {node.lastHeartbeatAt
                    ? formatRelativeTime(node.lastHeartbeatAt)
                    : "never"}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void testNode(node)}
                  disabled={busyNodeId === node.id}
                  className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busyNodeId === node.id ? "Testing..." : "Test"}
                </button>
                <button
                  type="button"
                  onClick={() => void deleteNode(node)}
                  disabled={busyNodeId === node.id}
                  className="rounded-md border border-destructive/40 px-3 py-1.5 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Remove
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

function ServerSettingsSelect({
  label,
  nodes,
  onChange,
  value,
}: {
  label: string;
  nodes: ServerNode[];
  onChange: (value: string) => void;
  value: string;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
        {label}
      </span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-foreground focus:outline-none focus:ring-1 focus:ring-foreground"
      >
        <option value="">None</option>
        {nodes.map((node) => (
          <option key={node.id} value={node.id}>
            {node.name}
          </option>
        ))}
      </select>
    </label>
  );
}

type BackupTargetForm = {
  id: string | null;
  provider: BackupProvider;
  name: string;
  config: string;
  enabled: boolean;
};

const emptyBackupTargetForm: BackupTargetForm = {
  id: null,
  provider: "local",
  name: "",
  config: "{}",
  enabled: true,
};

function BackupTargetsCard() {
  const [targets, setTargets] = useState<BackupTarget[]>([]);
  const [form, setForm] = useState<BackupTargetForm>(emptyBackupTargetForm);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [busyTargetId, setBusyTargetId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isEditing = Boolean(form.id);

  async function loadTargets() {
    setIsLoading(true);
    setError(null);

    try {
      setTargets(await apiFetch<BackupTarget[]>("/backup-targets"));
    } catch (err) {
      setError(errorMessage(err, "Unable to load backup targets."));
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    void loadTargets();
  }, []);

  function resetForm() {
    setForm(emptyBackupTargetForm);
    setMessage(null);
    setError(null);
  }

  function startEdit(target: BackupTarget) {
    setForm({
      id: target.id,
      provider: target.provider,
      name: target.name,
      config: formatJsonConfig(target.config),
      enabled: target.enabled,
    });
    setMessage(null);
    setError(null);
  }

  function updateField<K extends keyof BackupTargetForm>(
    field: K,
    value: BackupTargetForm[K],
  ) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function saveTarget(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSaving) {
      return;
    }

    setIsSaving(true);
    setMessage(null);
    setError(null);

    try {
      await apiFetch<BackupTarget>(
        isEditing ? `/backup-targets/${form.id}` : "/backup-targets",
        {
          method: isEditing ? "PATCH" : "POST",
          body: JSON.stringify({
            provider: form.provider,
            name: form.name.trim(),
            config: form.config.trim() || "{}",
            enabled: form.enabled,
          }),
        },
      );

      await loadTargets();
      setForm(emptyBackupTargetForm);
      setMessage(isEditing ? "Backup target updated." : "Backup target added.");
    } catch (err) {
      setError(errorMessage(err, "Unable to save backup target."));
    } finally {
      setIsSaving(false);
    }
  }

  async function disableTarget(target: BackupTarget) {
    if (!window.confirm(`Disable backup target "${target.name}"?`)) {
      return;
    }

    setBusyTargetId(target.id);
    setMessage(null);
    setError(null);

    try {
      await apiFetch<BackupTarget>(`/backup-targets/${target.id}`, {
        method: "DELETE",
      });
      await loadTargets();
      if (form.id === target.id) {
        setForm(emptyBackupTargetForm);
      }
      setMessage("Backup target disabled.");
    } catch (err) {
      setError(errorMessage(err, "Unable to disable backup target."));
    } finally {
      setBusyTargetId(null);
    }
  }

  return (
    <section className="flex flex-col gap-5 rounded-md border border-border bg-background p-5">
      <div>
        <h2 className="text-sm font-semibold text-foreground">
          Backup Targets
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Manage storage destinations used by resource backup policies.
        </p>
      </div>

      {error ? (
        <StatusMessage tone="error" message={error} />
      ) : message ? (
        <StatusMessage tone="success" message={message} />
      ) : null}

      <form
        onSubmit={saveTarget}
        className="flex flex-col gap-4 rounded-md border border-border bg-secondary/20 p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-xs font-semibold uppercase tracking-[0.15em] text-muted-foreground">
            {isEditing ? "Edit target" : "Add target"}
          </h3>
          {isEditing ? (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              New target
            </button>
          ) : null}
        </div>

        <div className="flex flex-col gap-3">
          <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
            Provider
          </span>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {(["local", "s3", "r2", "google_drive"] as const).map(
              (provider) => (
                <button
                  key={provider}
                  type="button"
                  onClick={() => updateField("provider", provider)}
                  disabled={isSaving}
                  className={cn(
                    "rounded-md border px-3 py-2 text-xs font-medium transition-colors",
                    form.provider === provider
                      ? "border-foreground bg-secondary text-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-secondary/60",
                  )}
                >
                  {backupProviderLabel(provider)}
                </button>
              ),
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field
            label="Name"
            value={form.name}
            disabled={isSaving}
            onChange={(value) => updateField("name", value)}
          />
          <label className="flex items-start gap-2 rounded-md border border-border bg-background px-3 py-2 text-xs md:self-end">
            <input
              type="checkbox"
              checked={form.enabled}
              disabled={isSaving}
              onChange={(event) => updateField("enabled", event.target.checked)}
              className="mt-0.5"
            />
            <span>
              <span className="block text-foreground">Enabled</span>
              <span className="block text-muted-foreground">
                Policies can use this target.
              </span>
            </span>
          </label>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
            Config JSON
          </span>
          <textarea
            value={form.config}
            disabled={isSaving}
            rows={6}
            onChange={(event) => updateField("config", event.target.value)}
            className="rounded-md border border-border bg-background px-3 py-2 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:border-foreground focus:outline-none focus:ring-1 focus:ring-foreground disabled:cursor-not-allowed disabled:opacity-60"
          />
        </label>

        <div className="flex justify-end border-t border-border pt-4">
          <button
            type="submit"
            disabled={isSaving}
            className="rounded-md bg-foreground px-4 py-1.5 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSaving ? "Saving..." : isEditing ? "Save target" : "Add target"}
          </button>
        </div>
      </form>

      <div className="overflow-hidden rounded-md border border-border">
        {isLoading ? (
          <div className="px-4 py-8 text-center text-sm text-muted-foreground">
            Loading backup targets...
          </div>
        ) : targets.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-muted-foreground">
            No backup targets.
          </div>
        ) : (
          targets.map((target, index) => (
            <div
              key={target.id}
              className={cn(
                "grid grid-cols-1 gap-3 px-4 py-3 md:grid-cols-[1fr_auto]",
                index > 0 ? "border-t border-border" : "",
              )}
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-foreground">
                    {target.name}
                  </span>
                  <span className="rounded-sm border border-border px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
                    {backupProviderLabel(target.provider)}
                  </span>
                  <span
                    className={cn(
                      "rounded-sm border px-1.5 py-0.5 font-mono text-[10px] uppercase",
                      target.enabled
                        ? "border-chart-2/30 text-chart-2"
                        : "border-border text-muted-foreground",
                    )}
                  >
                    {target.enabled ? "enabled" : "disabled"}
                  </span>
                </div>
                <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
                  Updated {formatRelativeTime(target.updatedAt)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => startEdit(target)}
                  disabled={busyTargetId === target.id}
                  className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => void disableTarget(target)}
                  disabled={busyTargetId === target.id || !target.enabled}
                  className="rounded-md border border-destructive/40 px-3 py-1.5 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busyTargetId === target.id ? "Disabling..." : "Disable"}
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

function backupProviderLabel(provider: BackupProvider): string {
  if (provider === "s3") return "S3";
  if (provider === "r2") return "R2";
  if (provider === "google_drive") return "Google Drive";
  return "Local";
}

function formatJsonConfig(value: string): string {
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value || "{}";
  }
}

function DashboardDomainCard() {
  const [form, setForm] = useState<DashboardDomainForm>({
    dashboardDomain: "",
    wildcardDomains: [""],
  });
  const [checks, setChecks] = useState<Record<string, string[]>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const currentHostname =
    typeof window === "undefined" ? "" : window.location.hostname;

  const allowedHere = useMemo(() => {
    const exact = form.dashboardDomain.trim().toLowerCase();
    const wildcards = form.wildcardDomains
      .map((domain) => domain.trim().toLowerCase())
      .filter(Boolean);

    if (!currentHostname || (!exact && wildcards.length === 0)) {
      return true;
    }

    return (
      currentHostname.toLowerCase() === exact ||
      wildcards.some((wildcard) => matchesWildcard(currentHostname, wildcard))
    );
  }, [currentHostname, form.dashboardDomain, form.wildcardDomains]);

  useEffect(() => {
    let cancelled = false;

    async function loadSettings() {
      try {
        const settings = await apiFetch<DashboardDomainSettings>(
          "/settings/dashboard-domains",
        );

        if (cancelled) {
          return;
        }

        setForm({
          dashboardDomain: settings.dashboardDomain ?? "",
          wildcardDomains:
            settings.wildcardDomains.length > 0
              ? settings.wildcardDomains
              : [""],
        });
        setChecks(settings.wildcardChecks);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(errorMessage(err, "Unable to load dashboard domains."));
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void loadSettings();

    return () => {
      cancelled = true;
    };
  }, []);

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setMessage(null);
    setError(null);

    try {
      const settings = await apiFetch<DashboardDomainSettings>(
        "/settings/dashboard-domains",
        {
          method: "PUT",
          body: JSON.stringify({
            dashboardDomain: form.dashboardDomain.trim() || null,
            wildcardDomains: form.wildcardDomains
              .map((domain) => domain.trim())
              .filter(Boolean),
          }),
        },
      );

      setForm({
        dashboardDomain: settings.dashboardDomain ?? "",
        wildcardDomains:
          settings.wildcardDomains.length > 0 ? settings.wildcardDomains : [""],
      });
      setChecks(settings.wildcardChecks);
      setMessage("Dashboard domain settings saved.");
    } catch (err) {
      setError(errorMessage(err, "Unable to save dashboard domains."));
    } finally {
      setIsSaving(false);
    }
  }

  function updateWildcard(index: number, value: string) {
    setForm((current) => ({
      ...current,
      wildcardDomains: current.wildcardDomains.map((domain, domainIndex) =>
        domainIndex === index ? value : domain,
      ),
    }));
  }

  function addWildcard() {
    setForm((current) => ({
      ...current,
      wildcardDomains: [...current.wildcardDomains, ""],
    }));
  }

  function removeWildcard(index: number) {
    setForm((current) => ({
      ...current,
      wildcardDomains:
        current.wildcardDomains.length === 1
          ? [""]
          : current.wildcardDomains.filter(
              (_, domainIndex) => domainIndex !== index,
            ),
    }));
  }

  return (
    <section className="flex flex-col gap-5 rounded-md border border-border bg-background p-5">
      <div>
        <h2 className="text-sm font-semibold text-foreground">
          Dashboard Domain
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Choose the exact dashboard hostname and any wildcard hostnames that
          should be accepted.
        </p>
      </div>

      {error ? (
        <StatusMessage tone="error" message={error} />
      ) : message ? (
        <StatusMessage tone="success" message={message} />
      ) : null}

      <div
        className={cn(
          "flex items-start gap-2 rounded-md border px-3 py-2 text-xs",
          allowedHere
            ? "border-chart-2/30 bg-chart-2/10 text-chart-2"
            : "border-destructive/30 bg-destructive/10 text-destructive",
        )}
      >
        {allowedHere ? (
          <CheckCircle size={15} weight="fill" className="mt-0.5 shrink-0" />
        ) : (
          <WarningCircle size={15} weight="fill" className="mt-0.5 shrink-0" />
        )}
        <span>
          Current host <span className="font-mono">{currentHostname}</span>{" "}
          {allowedHere
            ? "matches these settings."
            : "does not match these settings."}
        </span>
      </div>

      <form className="flex flex-col gap-5" onSubmit={saveSettings}>
        <Field
          label="Dashboard domain"
          value={form.dashboardDomain}
          placeholder="dashboard.example.com"
          disabled={isLoading || isSaving}
          onChange={(value) =>
            setForm((current) => ({ ...current, dashboardDomain: value }))
          }
        />

        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
              Wildcard domains
            </span>
            <button
              type="button"
              onClick={addWildcard}
              disabled={isLoading || isSaving}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Plus size={13} weight="bold" />
              Add
            </button>
          </div>

          {form.wildcardDomains.map((domain, index) => (
            <div key={index} className="flex items-center gap-2">
              <input
                type="text"
                value={domain}
                placeholder="*.example.com"
                disabled={isLoading || isSaving}
                onChange={(event) => updateWildcard(index, event.target.value)}
                className="min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-foreground focus:outline-none focus:ring-1 focus:ring-foreground disabled:cursor-not-allowed disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => removeWildcard(index)}
                disabled={isLoading || isSaving}
                aria-label="Remove wildcard domain"
                title="Remove wildcard domain"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Trash size={15} />
              </button>
            </div>
          ))}
        </div>

        {Object.keys(checks).length > 0 ? (
          <div className="rounded-md border border-border bg-secondary/40 p-3">
            <h3 className="text-xs font-semibold text-foreground">
              Wildcard checks
            </h3>
            <div className="mt-3 flex flex-col gap-3">
              {Object.entries(checks).map(([wildcard, samples]) => (
                <div key={wildcard} className="flex flex-col gap-1">
                  <span className="font-mono text-xs text-foreground">
                    {wildcard}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {samples.map((sample) => (
                      <span
                        key={sample}
                        className="rounded-md border border-border bg-background px-2 py-1 font-mono text-[11px] text-muted-foreground"
                      >
                        {sample}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <div className="flex justify-end border-t border-border pt-4">
          <button
            type="submit"
            disabled={isLoading || isSaving}
            className="rounded-md bg-foreground px-4 py-1.5 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSaving ? "Saving..." : "Save domain settings"}
          </button>
        </div>
      </form>
    </section>
  );
}

type EmailProvider = "smtp" | "resend" | "sendgrid";

type EmailSettingsResponse = {
  enabled: boolean;
  provider: EmailProvider | null;
  fromAddress: string | null;
  fromName: string | null;
  smtp: {
    host: string;
    port: number;
    secure: boolean;
    username: string;
    passwordSet: boolean;
  };
  resend: { apiKeySet: boolean };
  sendgrid: { apiKeySet: boolean };
  updatedAt: string;
};

type EmailSettingsForm = {
  enabled: boolean;
  provider: EmailProvider;
  fromAddress: string;
  fromName: string;
  smtp: {
    host: string;
    port: string;
    secure: boolean;
    username: string;
    password: string;
    passwordSet: boolean;
  };
  resend: { apiKey: string; apiKeySet: boolean };
  sendgrid: { apiKey: string; apiKeySet: boolean };
};

const emptyEmailForm: EmailSettingsForm = {
  enabled: false,
  provider: "smtp",
  fromAddress: "",
  fromName: "",
  smtp: {
    host: "",
    port: "587",
    secure: false,
    username: "",
    password: "",
    passwordSet: false,
  },
  resend: { apiKey: "", apiKeySet: false },
  sendgrid: { apiKey: "", apiKeySet: false },
};

function EmailSettingsCard() {
  const [form, setForm] = useState<EmailSettingsForm>(emptyEmailForm);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [testTo, setTestTo] = useState("");
  const [isTesting, setIsTesting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function applySettings(settings: EmailSettingsResponse) {
    setForm({
      enabled: settings.enabled,
      provider: settings.provider ?? "smtp",
      fromAddress: settings.fromAddress ?? "",
      fromName: settings.fromName ?? "",
      smtp: {
        host: settings.smtp.host,
        port: String(settings.smtp.port),
        secure: settings.smtp.secure,
        username: settings.smtp.username,
        password: "",
        passwordSet: settings.smtp.passwordSet,
      },
      resend: { apiKey: "", apiKeySet: settings.resend.apiKeySet },
      sendgrid: { apiKey: "", apiKeySet: settings.sendgrid.apiKeySet },
    });
  }

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const settings =
          await apiFetch<EmailSettingsResponse>("/settings/email");

        if (cancelled) return;

        applySettings(settings);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(errorMessage(err, "Unable to load email settings."));
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, []);

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSaving) return;

    setIsSaving(true);
    setMessage(null);
    setError(null);

    const payload: Record<string, unknown> = {
      enabled: form.enabled,
      provider: form.provider,
      fromAddress: form.fromAddress.trim() || null,
      fromName: form.fromName.trim() || null,
    };

    if (form.provider === "smtp") {
      const smtp: Record<string, unknown> = {
        host: form.smtp.host.trim(),
        port: Number(form.smtp.port) || 587,
        secure: form.smtp.secure,
        username: form.smtp.username.trim(),
      };

      if (form.smtp.password) {
        smtp.password = form.smtp.password;
      }

      payload.smtp = smtp;
    }

    if (form.provider === "resend" && form.resend.apiKey) {
      payload.resend = { apiKey: form.resend.apiKey };
    }

    if (form.provider === "sendgrid" && form.sendgrid.apiKey) {
      payload.sendgrid = { apiKey: form.sendgrid.apiKey };
    }

    try {
      const settings = await apiFetch<EmailSettingsResponse>(
        "/settings/email",
        {
          method: "PUT",
          body: JSON.stringify(payload),
        },
      );

      applySettings(settings);
      setMessage("Email settings saved.");
    } catch (err) {
      setError(errorMessage(err, "Unable to save email settings."));
    } finally {
      setIsSaving(false);
    }
  }

  async function sendTest() {
    if (isTesting) return;

    if (!testTo.trim()) {
      setError("Enter a test recipient address.");
      return;
    }

    setIsTesting(true);
    setMessage(null);
    setError(null);

    try {
      await apiFetch<{ ok: boolean }>("/settings/email/test", {
        method: "POST",
        body: JSON.stringify({ to: testTo.trim() }),
      });
      setMessage(`Test email sent to ${testTo.trim()}.`);
    } catch (err) {
      setError(errorMessage(err, "Unable to send test email."));
    } finally {
      setIsTesting(false);
    }
  }

  return (
    <section className="flex flex-col gap-5 rounded-md border border-border bg-background p-5">
      <div>
        <h2 className="text-sm font-semibold text-foreground">Email</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Send notification emails for users, projects, deployments, and
          domains. Configure exactly one provider at a time.
        </p>
      </div>

      {error ? (
        <StatusMessage tone="error" message={error} />
      ) : message ? (
        <StatusMessage tone="success" message={message} />
      ) : null}

      <form className="flex flex-col gap-5" onSubmit={saveSettings}>
        <label className="flex items-start gap-2 rounded-md border border-border bg-secondary/30 px-3 py-2 text-xs">
          <input
            type="checkbox"
            checked={form.enabled}
            disabled={isLoading || isSaving}
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                enabled: event.target.checked,
              }))
            }
            className="mt-0.5"
          />
          <span>
            <span className="block text-foreground">
              Send notification emails
            </span>
            <span className="block text-muted-foreground">
              When off, every event is silently dropped.
            </span>
          </span>
        </label>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field
            label="From address"
            value={form.fromAddress}
            placeholder="noreply@example.com"
            type="email"
            disabled={isLoading || isSaving}
            onChange={(value) =>
              setForm((current) => ({ ...current, fromAddress: value }))
            }
          />
          <Field
            label="From name"
            value={form.fromName}
            placeholder="Glide"
            disabled={isLoading || isSaving}
            onChange={(value) =>
              setForm((current) => ({ ...current, fromName: value }))
            }
          />
        </div>

        <div className="flex flex-col gap-3">
          <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
            Provider
          </span>
          <div className="grid grid-cols-3 gap-2">
            {(["smtp", "resend", "sendgrid"] as const).map((provider) => (
              <button
                key={provider}
                type="button"
                onClick={() => setForm((current) => ({ ...current, provider }))}
                disabled={isLoading || isSaving}
                className={cn(
                  "rounded-md border px-3 py-2 text-xs font-medium transition-colors",
                  form.provider === provider
                    ? "border-foreground bg-secondary text-foreground"
                    : "border-border bg-background text-muted-foreground hover:bg-secondary/60",
                )}
              >
                {provider === "smtp"
                  ? "SMTP"
                  : provider === "resend"
                    ? "Resend"
                    : "SendGrid"}
              </button>
            ))}
          </div>
        </div>

        {form.provider === "smtp" ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field
              label="Host"
              value={form.smtp.host}
              placeholder="smtp.example.com"
              disabled={isLoading || isSaving}
              onChange={(value) =>
                setForm((current) => ({
                  ...current,
                  smtp: { ...current.smtp, host: value },
                }))
              }
            />
            <Field
              label="Port"
              value={form.smtp.port}
              placeholder="587"
              disabled={isLoading || isSaving}
              onChange={(value) =>
                setForm((current) => ({
                  ...current,
                  smtp: { ...current.smtp, port: value },
                }))
              }
            />
            <Field
              label="Username"
              value={form.smtp.username}
              disabled={isLoading || isSaving}
              onChange={(value) =>
                setForm((current) => ({
                  ...current,
                  smtp: { ...current.smtp, username: value },
                }))
              }
            />
            <Field
              label={
                form.smtp.passwordSet
                  ? "Password (saved, leave blank to keep)"
                  : "Password"
              }
              type="password"
              value={form.smtp.password}
              disabled={isLoading || isSaving}
              onChange={(value) =>
                setForm((current) => ({
                  ...current,
                  smtp: { ...current.smtp, password: value },
                }))
              }
            />
            <label className="flex items-start gap-2 text-xs md:col-span-2">
              <input
                type="checkbox"
                checked={form.smtp.secure}
                disabled={isLoading || isSaving}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    smtp: { ...current.smtp, secure: event.target.checked },
                  }))
                }
                className="mt-0.5"
              />
              <span className="text-muted-foreground">
                Use TLS (typically port 465). Off uses STARTTLS on port 587.
              </span>
            </label>
          </div>
        ) : null}

        {form.provider === "resend" ? (
          <Field
            label={
              form.resend.apiKeySet
                ? "API key (saved, leave blank to keep)"
                : "Resend API key"
            }
            type="password"
            value={form.resend.apiKey}
            placeholder="re_..."
            disabled={isLoading || isSaving}
            onChange={(value) =>
              setForm((current) => ({
                ...current,
                resend: { ...current.resend, apiKey: value },
              }))
            }
          />
        ) : null}

        {form.provider === "sendgrid" ? (
          <Field
            label={
              form.sendgrid.apiKeySet
                ? "API key (saved, leave blank to keep)"
                : "SendGrid API key"
            }
            type="password"
            value={form.sendgrid.apiKey}
            placeholder="SG..."
            disabled={isLoading || isSaving}
            onChange={(value) =>
              setForm((current) => ({
                ...current,
                sendgrid: { ...current.sendgrid, apiKey: value },
              }))
            }
          />
        ) : null}

        <div className="flex justify-end border-t border-border pt-4">
          <button
            type="submit"
            disabled={isLoading || isSaving}
            className="rounded-md bg-foreground px-4 py-1.5 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSaving ? "Saving..." : "Save email settings"}
          </button>
        </div>
      </form>

      <div className="flex flex-col gap-3 rounded-md border border-border bg-secondary/20 p-4">
        <div>
          <h3 className="text-xs font-semibold text-foreground">
            Send a test email
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Save your settings first, then send a one-off message to verify the
            connection.
          </p>
        </div>
        <div className="flex flex-col gap-2 md:flex-row">
          <input
            type="email"
            value={testTo}
            placeholder="you@example.com"
            disabled={isTesting}
            onChange={(event) => setTestTo(event.target.value)}
            className="min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-foreground focus:outline-none focus:ring-1 focus:ring-foreground disabled:cursor-not-allowed disabled:opacity-60"
          />
          <button
            type="button"
            onClick={() => void sendTest()}
            disabled={isTesting || !testTo.trim()}
            className="rounded-md border border-border bg-background px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isTesting ? "Sending..." : "Send test"}
          </button>
        </div>
      </div>
    </section>
  );
}

function ProfileCard() {
  return (
    <section className="flex flex-col gap-5 rounded-md border border-border bg-background p-5">
      <div>
        <h2 className="text-sm font-semibold text-foreground">Profile</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Identity used across deployments, audit logs, and the API.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field label="Name" defaultValue="Ada Lovelace" />
        <Field label="Email" defaultValue="ada@example.com" type="email" />
      </div>

      <div className="flex justify-end border-t border-border pt-4">
        <button className="rounded-md bg-foreground px-4 py-1.5 text-xs font-medium text-background transition-opacity hover:opacity-90">
          Save changes
        </button>
      </div>
    </section>
  );
}

function PasswordCard() {
  const { refresh } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSaving) {
      return;
    }

    setMessage(null);
    setError(null);

    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }

    setIsSaving(true);

    try {
      await apiFetch<{ expiresAt: string }>("/auth/password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword,
          newPassword,
        }),
      });

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setMessage("Password changed. Other sessions were revoked.");
      await refresh();
    } catch (err) {
      setError(errorMessage(err, "Unable to change password."));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className="flex flex-col gap-5 rounded-md border border-border bg-background p-5">
      <div>
        <h2 className="text-sm font-semibold text-foreground">Password</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Changing your password revokes every active session except this one.
        </p>
      </div>

      {error ? (
        <StatusMessage tone="error" message={error} />
      ) : message ? (
        <StatusMessage tone="success" message={message} />
      ) : null}

      <form className="flex flex-col gap-5" onSubmit={changePassword}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field
            label="Current password"
            type="password"
            value={currentPassword}
            disabled={isSaving}
            onChange={setCurrentPassword}
          />
          <Field
            label="New password"
            type="password"
            value={newPassword}
            disabled={isSaving}
            onChange={setNewPassword}
          />
          <Field
            label="Confirm new password"
            type="password"
            value={confirmPassword}
            disabled={isSaving}
            onChange={setConfirmPassword}
          />
        </div>

        <div className="flex items-center justify-between border-t border-border pt-4">
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-chart-2">
            <CheckCircle size={12} weight="fill" />
            Stored as scrypt hash
          </span>
          <button
            type="submit"
            disabled={
              isSaving || !currentPassword || !newPassword || !confirmPassword
            }
            className="rounded-md border border-border bg-background px-4 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSaving ? "Changing..." : "Change password"}
          </button>
        </div>
      </form>
    </section>
  );
}

function SessionsCard() {
  const { logout } = useAuth();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadSessions() {
      try {
        const nextSessions = await apiFetch<Session[]>("/auth/sessions");

        if (cancelled) {
          return;
        }

        setSessions(nextSessions);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(errorMessage(err, "Unable to load sessions."));
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void loadSessions();

    return () => {
      cancelled = true;
    };
  }, []);

  async function revokeSession(session: Session) {
    if (session.isCurrent) {
      const confirmed = window.confirm(
        "This is your active session. Revoking it will sign you out of this browser.",
      );

      if (!confirmed) {
        return;
      }
    }

    setRevokingId(session.id);
    setMessage(null);
    setError(null);

    try {
      const result = await apiFetch<{ ok: boolean; isCurrent: boolean }>(
        `/auth/sessions/${session.id}/revoke`,
        { method: "POST" },
      );

      if (result.isCurrent) {
        await logout();
        return;
      }

      setSessions((current) =>
        current.map((item) =>
          item.id === session.id
            ? { ...item, revokedAt: new Date().toISOString() }
            : item,
        ),
      );
      setMessage("Session revoked.");
    } catch (err) {
      setError(errorMessage(err, "Unable to revoke session."));
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <section className="flex flex-col gap-5 rounded-md border border-border bg-background p-5">
      <div>
        <h2 className="text-sm font-semibold text-foreground">Sessions</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Review active browser sessions and revoke devices that should no
          longer have access.
        </p>
      </div>

      {error ? (
        <StatusMessage tone="error" message={error} />
      ) : message ? (
        <StatusMessage tone="success" message={message} />
      ) : null}

      {isLoading ? (
        <div className="rounded-md border border-border bg-secondary/40 px-3 py-2 text-sm text-muted-foreground">
          Loading sessions...
        </div>
      ) : sessions.length === 0 ? (
        <div className="rounded-md border border-border bg-secondary/40 px-3 py-2 text-sm text-muted-foreground">
          No sessions found.
        </div>
      ) : (
        <div className="overflow-hidden rounded-md border border-border">
          {sessions.map((session, index) => (
            <div
              key={session.id}
              className={cn(
                "flex flex-col gap-4 border-border p-4 md:flex-row md:items-center md:justify-between",
                index > 0 ? "border-t" : "",
                session.revokedAt
                  ? "bg-secondary/30 opacity-70"
                  : "bg-background",
              )}
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <DeviceIcon device={session.device} />
                  <span className="text-sm font-semibold text-foreground">
                    {session.browser ?? "Unknown browser"}
                    {session.os ? ` on ${session.os}` : ""}
                  </span>
                  {session.isCurrent ? (
                    <span className="rounded-md border border-chart-2/30 bg-chart-2/10 px-2 py-0.5 text-[11px] font-medium text-chart-2">
                      Active session
                    </span>
                  ) : null}
                  {session.revokedAt ? (
                    <span className="rounded-md border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                      Revoked
                    </span>
                  ) : null}
                </div>

                <div className="mt-3 grid grid-cols-1 gap-2 text-xs text-muted-foreground sm:grid-cols-2">
                  <SessionDetail
                    icon={MapPin}
                    label={session.location ?? "Unknown location"}
                    detail={session.ipAddress ?? "Unknown IP"}
                  />
                  <SessionDetail
                    icon={Clock}
                    label={`Last seen ${formatRelativeTime(session.lastSeenAt)}`}
                    detail={`Expires ${formatDateTime(session.expiresAt)}`}
                  />
                  <SessionDetail
                    icon={ShieldCheck}
                    label={`Created ${formatDateTime(session.createdAt)}`}
                    detail={session.device ?? "Unknown device"}
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => revokeSession(session)}
                disabled={
                  Boolean(session.revokedAt) || revokingId === session.id
                }
                className={cn(
                  "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                  session.isCurrent
                    ? "border-destructive/40 text-destructive hover:bg-destructive/10"
                    : "border-border text-foreground hover:bg-secondary",
                )}
              >
                <Trash size={13} />
                {revokingId === session.id ? "Revoking..." : "Revoke"}
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function DeviceIcon({ device }: { device: string | null }) {
  const Icon =
    device === "Mobile" || device === "Tablet" ? DeviceMobile : Desktop;

  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-secondary text-muted-foreground">
      <Icon size={15} />
    </span>
  );
}

function SessionDetail({
  icon: Icon,
  label,
  detail,
}: {
  icon: PhosphorIcon;
  label: string;
  detail: string;
}) {
  return (
    <div className="flex min-w-0 items-start gap-2">
      <Icon size={14} className="mt-0.5 shrink-0" />
      <span className="min-w-0">
        <span className="block truncate text-foreground">{label}</span>
        <span className="block truncate">{detail}</span>
      </span>
    </div>
  );
}

function Field({
  label,
  defaultValue,
  value,
  placeholder,
  type = "text",
  disabled,
  onChange,
}: {
  label: string;
  defaultValue?: string;
  value?: string;
  placeholder?: string;
  type?: string;
  disabled?: boolean;
  onChange?: (value: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
        {label}
      </span>
      <input
        type={type}
        defaultValue={defaultValue}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(event) => onChange?.(event.target.value)}
        className="rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-foreground focus:outline-none focus:ring-1 focus:ring-foreground disabled:cursor-not-allowed disabled:opacity-60"
      />
    </label>
  );
}

function StatusMessage({
  tone,
  message,
}: {
  tone: "success" | "error";
  message: string;
}) {
  return (
    <div
      className={cn(
        "rounded-md border px-3 py-2 text-xs",
        tone === "success"
          ? "border-chart-2/30 bg-chart-2/10 text-chart-2"
          : "border-destructive/30 bg-destructive/10 text-destructive",
      )}
    >
      {message}
    </div>
  );
}

function formatDateTime(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Unknown";
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function formatRelativeTime(value: string): string {
  const date = new Date(value);
  const deltaSeconds = Math.round((date.getTime() - Date.now()) / 1000);

  if (Number.isNaN(date.getTime())) {
    return "unknown";
  }

  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ["year", 60 * 60 * 24 * 365],
    ["month", 60 * 60 * 24 * 30],
    ["day", 60 * 60 * 24],
    ["hour", 60 * 60],
    ["minute", 60],
  ];

  for (const [unit, secondsInUnit] of units) {
    if (Math.abs(deltaSeconds) >= secondsInUnit) {
      return new Intl.RelativeTimeFormat(undefined, {
        numeric: "auto",
      }).format(Math.round(deltaSeconds / secondsInUnit), unit);
    }
  }

  return "just now";
}

function matchesWildcard(hostname: string, wildcard: string): boolean {
  const normalizedHost = hostname.trim().toLowerCase();
  const normalizedWildcard = wildcard.trim().toLowerCase();

  if (!normalizedWildcard.startsWith("*.")) {
    return normalizedHost === normalizedWildcard;
  }

  const baseDomain = normalizedWildcard.slice(2);
  return (
    normalizedHost.endsWith(`.${baseDomain}`) && normalizedHost !== baseDomain
  );
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}
