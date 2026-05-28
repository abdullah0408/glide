import {
  CheckCircle,
  Clock,
  Desktop,
  DeviceMobile,
  GlobeHemisphereWest,
  Key,
  MapPin,
  Plus,
  ShieldCheck,
  Trash,
  User,
  WarningCircle,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";
import { type FormEvent, useEffect, useMemo, useState } from "react";

import { PageHeading } from "@/components/ui/page-heading";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { cn } from "@/lib/utils";

type SettingsSection = "profile" | "password" | "sessions" | "dashboard-domain";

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

const settingsTabs: Array<{
  id: SettingsSection;
  icon: PhosphorIcon;
  label: string;
}> = [
  { id: "profile", icon: User, label: "Profile" },
  { id: "password", icon: Key, label: "Password" },
  { id: "sessions", icon: ShieldCheck, label: "Sessions" },
  {
    id: "dashboard-domain",
    icon: GlobeHemisphereWest,
    label: "Dashboard Domain",
  },
];

export function SettingsPage() {
  const [activeSection, setActiveSection] =
    useState<SettingsSection>("dashboard-domain");

  return (
    <>
      <PageHeading
        eyebrow="Account"
        title="Settings"
        description="Workspace defaults, security preferences, and the people who can sign in."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <nav className="flex flex-col gap-1 rounded-md border border-border bg-background p-2">
          {settingsTabs.map((tab) => (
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
          {activeSection === "profile" ? <ProfileCard /> : null}
          {activeSection === "password" ? <PasswordCard /> : null}
          {activeSection === "sessions" ? <SessionsCard /> : null}
          {activeSection === "dashboard-domain" ? (
            <DashboardDomainCard />
          ) : null}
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
          settings.wildcardDomains.length > 0
            ? settings.wildcardDomains
            : [""],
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
  return (
    <section className="flex flex-col gap-5 rounded-md border border-border bg-background p-5">
      <div>
        <h2 className="text-sm font-semibold text-foreground">Password</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Changing your password revokes every active session except this one.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field label="Current password" type="password" />
        <Field label="New password" type="password" />
      </div>

      <div className="flex items-center justify-between border-t border-border pt-4">
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-chart-2">
          <CheckCircle size={12} weight="fill" />
          Stored as scrypt hash
        </span>
        <button className="rounded-md border border-border bg-background px-4 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary">
          Change password
        </button>
      </div>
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
                session.revokedAt ? "bg-secondary/30 opacity-70" : "bg-background",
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
                disabled={Boolean(session.revokedAt) || revokingId === session.id}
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
  const Icon = device === "Mobile" || device === "Tablet" ? DeviceMobile : Desktop;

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
