import {
  CheckCircle,
  GlobeHemisphereWest,
  Key,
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
  return (
    <section className="flex flex-col gap-5 rounded-md border border-border bg-background p-5">
      <div>
        <h2 className="text-sm font-semibold text-foreground">Sessions</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Review active browser sessions and revoke devices that should no
          longer have access.
        </p>
      </div>
      <div className="rounded-md border border-border bg-secondary/40 px-3 py-2 text-sm text-muted-foreground">
        Session management is not connected yet.
      </div>
    </section>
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
