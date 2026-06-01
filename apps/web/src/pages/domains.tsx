import type { Domain, DomainDnsInstructions, Project } from "@glide/shared";
import {
  ArrowClockwise,
  CheckCircle,
  CircleNotch,
  Copy,
  Globe,
  LinkBreak,
  PencilSimple,
  Plus,
  ShieldCheck,
  Trash,
  Warning,
  X,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import { DomainStatusPill } from "@/components/ui/domain-status-pill";
import { PageHeading } from "@/components/ui/page-heading";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { cn } from "@/lib/utils";

type DomainDialogState = { mode: "create" } | { mode: "edit"; domain: Domain };
type DomainWizardStep = "domain" | "dns" | "ssl" | "assign";

type DnsState = {
  isLoading: boolean;
  instructions: DomainDnsInstructions | null;
  error: string | null;
};

const POLL_INTERVAL_MS = 5000;
const DOMAIN_WIZARD_STEPS: Array<{ id: DomainWizardStep; label: string }> = [
  { id: "domain", label: "Domain" },
  { id: "dns", label: "DNS" },
  { id: "ssl", label: "SSL" },
  { id: "assign", label: "Project" },
];

export function DomainsPage() {
  const { hasPermission } = useAuth();
  const [domains, setDomains] = useState<Domain[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedDomainId, setSelectedDomainId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"records" | "assignment">(
    "records",
  );
  const [dnsByDomainId, setDnsByDomainId] = useState<Record<string, DnsState>>(
    {},
  );
  const [dialog, setDialog] = useState<DomainDialogState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [copiedValue, setCopiedValue] = useState<string | null>(null);
  const canCreateDomain = hasPermission("domains:create");
  const canEditDomain = hasPermission("domains:edit");
  const canDeleteDomain = hasPermission("domains:delete");
  const canRetryDomain = hasPermission("domains:retry");

  const loadData = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      if (!hasPermission("domains:view")) {
        setDomains([]);
        setProjects([]);
        setError("You do not have permission to view domains.");
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }

      if (silent) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }

      try {
        const [nextDomains, nextProjects] = await Promise.all([
          apiFetch<Domain[]>("/domains"),
          hasPermission("projects:view")
            ? apiFetch<Project[]>("/projects")
            : Promise.resolve([]),
        ]);

        setDomains(nextDomains);
        setProjects(nextProjects);
        setError(null);
        setSelectedDomainId((current) => {
          if (current && nextDomains.some((domain) => domain.id === current)) {
            return current;
          }

          return nextDomains[0]?.id ?? null;
        });
      } catch (err) {
        setError(errorMessage(err, "Unable to load domains."));
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [hasPermission],
  );

  const loadDnsInstructions = useCallback(
    async (domainId: string, { force = false }: { force?: boolean } = {}) => {
      const existing = dnsByDomainId[domainId];

      if (!force && (existing?.instructions || existing?.isLoading)) {
        return;
      }

      setDnsByDomainId((current) => ({
        ...current,
        [domainId]: {
          isLoading: true,
          instructions: current[domainId]?.instructions ?? null,
          error: null,
        },
      }));

      try {
        const instructions = await apiFetch<DomainDnsInstructions>(
          `/domains/${domainId}/dns-records`,
        );

        setDnsByDomainId((current) => ({
          ...current,
          [domainId]: {
            isLoading: false,
            instructions,
            error: null,
          },
        }));
      } catch (err) {
        setDnsByDomainId((current) => ({
          ...current,
          [domainId]: {
            isLoading: false,
            instructions: current[domainId]?.instructions ?? null,
            error: errorMessage(err, "Unable to load DNS records."),
          },
        }));
      }
    },
    [dnsByDomainId],
  );

  useEffect(() => {
    void loadData();

    const intervalId = window.setInterval(() => {
      void loadData({ silent: true });
    }, POLL_INTERVAL_MS);

    return () => window.clearInterval(intervalId);
  }, [loadData]);

  useEffect(() => {
    if (selectedDomainId) {
      void loadDnsInstructions(selectedDomainId);
    }
  }, [loadDnsInstructions, selectedDomainId]);

  const selectedDomain = useMemo(
    () => domains.find((domain) => domain.id === selectedDomainId) ?? null,
    [domains, selectedDomainId],
  );

  const stats = useMemo(() => {
    const assigned = domains.filter((domain) => domain.projectId).length;
    const active = domains.filter(
      (domain) => domain.status === "active",
    ).length;
    const needsConfig = domains.filter((domain) =>
      ["domain_not_found", "failed"].includes(domain.status),
    ).length;

    return { assigned, active, needsConfig, total: domains.length };
  }, [domains]);

  async function createDomain(
    domain: string,
    projectId: string | null,
  ): Promise<Domain> {
    const created = await apiFetch<Domain>("/domains", {
      method: "POST",
      body: JSON.stringify({ domain, projectId }),
    });

    setSelectedDomainId(created.id);
    setDnsByDomainId((current) => {
      const next = { ...current };
      delete next[created.id];
      return next;
    });
    await loadData({ silent: true });
    await loadDnsInstructions(created.id, { force: true });
    return created;
  }

  async function assignProject(domainId: string, projectId: string | null) {
    const updated = await apiFetch<Domain>(`/domains/${domainId}`, {
      method: "PATCH",
      body: JSON.stringify({ projectId }),
    });

    setSelectedDomainId(updated.id);
    await loadData({ silent: true });
  }

  async function retryProvisioning(domainId: string) {
    const updated = await apiFetch<Domain>(`/domains/${domainId}/retry`, {
      method: "POST",
    });

    setSelectedDomainId(updated.id);
    await loadData({ silent: true });
    await loadDnsInstructions(updated.id, { force: true });
  }

  async function deleteDomain(domain: Domain) {
    if (!window.confirm(`Delete ${domain.domain}?`)) {
      return;
    }

    await apiFetch<Domain>(`/domains/${domain.id}`, {
      method: "DELETE",
    });

    setDnsByDomainId((current) => {
      const next = { ...current };
      delete next[domain.id];
      return next;
    });
    setSelectedDomainId(null);
    await loadData({ silent: true });
  }

  async function copyToClipboard(value: string) {
    await navigator.clipboard.writeText(value);
    setCopiedValue(value);
    window.setTimeout(() => setCopiedValue(null), 1500);
  }

  return (
    <>
      <PageHeading
        eyebrow="Networking"
        title="Domains"
        description="Add hostnames, connect them to projects, and verify DNS records from one place."
        action={
          canCreateDomain ? (
            <button
              type="button"
              onClick={() => setDialog({ mode: "create" })}
              className="flex items-center gap-1 rounded-md bg-foreground px-4 py-1.5 text-xs font-medium text-background transition-all hover:opacity-90 active:scale-95"
            >
              <Plus size={14} weight="bold" />
              Add Domain
            </button>
          ) : null
        }
      />

      {error ? (
        <StatusBanner
          tone="error"
          title="Domains unavailable"
          message={error}
        />
      ) : null}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Total domains" value={stats.total} />
        <StatTile label="Assigned" value={stats.assigned} />
        <StatTile label="Active SSL" value={stats.active} />
        <StatTile
          label="Needs config"
          value={stats.needsConfig}
          tone={stats.needsConfig > 0 ? "warning" : "default"}
        />
      </section>

      <section className="grid min-h-[520px] grid-cols-1 gap-5 xl:grid-cols-[380px_1fr]">
        <DomainList
          canCreate={canCreateDomain}
          domains={domains}
          isLoading={isLoading}
          selectedDomainId={selectedDomainId}
          onSelect={(domainId) => {
            setSelectedDomainId(domainId);
            setActiveTab("records");
          }}
          onAdd={() => setDialog({ mode: "create" })}
        />

        {selectedDomain ? (
          <DomainDetail
            activeTab={activeTab}
            canDelete={canDeleteDomain}
            canEdit={canEditDomain}
            canRetry={canRetryDomain}
            copiedValue={copiedValue}
            dnsState={dnsByDomainId[selectedDomain.id]}
            domain={selectedDomain}
            isRefreshing={isRefreshing}
            projects={projects}
            onAssignProject={assignProject}
            onCopy={copyToClipboard}
            onDelete={() => void deleteDomain(selectedDomain)}
            onEdit={() => setDialog({ mode: "edit", domain: selectedDomain })}
            onRefresh={() => void loadData({ silent: true })}
            onRetry={() => void retryProvisioning(selectedDomain.id)}
            onTabChange={setActiveTab}
          />
        ) : (
          <EmptyDetail
            canCreate={canCreateDomain}
            onAdd={() => setDialog({ mode: "create" })}
          />
        )}
      </section>

      {dialog && (dialog.mode === "edit" ? canEditDomain : canCreateDomain) ? (
        <DomainDialog
          domains={domains}
          projects={projects}
          state={dialog}
          onAssignProject={assignProject}
          onClose={() => setDialog(null)}
          onCreateDomain={createDomain}
          onSelectDomain={(domainId) => setSelectedDomainId(domainId)}
        />
      ) : null}
    </>
  );
}

function DomainList({
  canCreate,
  domains,
  isLoading,
  selectedDomainId,
  onAdd,
  onSelect,
}: {
  canCreate: boolean;
  domains: Domain[];
  isLoading: boolean;
  selectedDomainId: string | null;
  onAdd: () => void;
  onSelect: (domainId: string) => void;
}) {
  if (isLoading && domains.length === 0) {
    return (
      <section className="flex min-h-[520px] items-center justify-center rounded-md border border-border bg-background text-muted-foreground">
        <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em]">
          <CircleNotch size={14} className="animate-spin" />
          Loading domains
        </span>
      </section>
    );
  }

  if (domains.length === 0) {
    return (
      <section className="flex min-h-[520px] flex-col items-center justify-center gap-4 rounded-md border border-dashed border-border bg-background p-8 text-center">
        <div className="flex size-10 items-center justify-center rounded-md border border-border text-muted-foreground">
          <Globe size={18} />
        </div>
        <div>
          <h2 className="text-sm font-semibold text-foreground">
            No domains yet
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Add a hostname now, then attach it to a project later.
          </p>
        </div>
        {canCreate ? (
          <button
            type="button"
            onClick={onAdd}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            <Plus size={14} weight="bold" />
            Add Domain
          </button>
        ) : null}
      </section>
    );
  }

  return (
    <section className="flex min-h-[520px] flex-col overflow-hidden rounded-md border border-border bg-background">
      <header className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <Globe size={15} className="text-muted-foreground" />
          <h2 className="text-xs font-semibold text-foreground">Domains</h2>
        </div>
        <span className="font-mono text-[11px] text-muted-foreground">
          {domains.length}
        </span>
      </header>

      <div className="flex flex-col">
        {domains.map((domain) => (
          <button
            key={domain.id}
            type="button"
            onClick={() => onSelect(domain.id)}
            className={cn(
              "flex w-full flex-col gap-2 border-b border-border px-4 py-3 text-left transition-colors last:border-b-0 hover:bg-secondary/50",
              selectedDomainId === domain.id && "bg-secondary",
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <span className="break-all font-mono text-sm text-foreground">
                {domain.domain}
              </span>
              <StatusIcon domain={domain} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <DomainStatusPill status={domain.status} />
              <span className="truncate text-xs text-muted-foreground">
                {domain.projectName ?? "Unassigned"}
              </span>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}

function DomainDetail({
  activeTab,
  canDelete,
  canEdit,
  canRetry,
  copiedValue,
  dnsState,
  domain,
  isRefreshing,
  projects,
  onAssignProject,
  onCopy,
  onDelete,
  onEdit,
  onRefresh,
  onRetry,
  onTabChange,
}: {
  activeTab: "records" | "assignment";
  canDelete: boolean;
  canEdit: boolean;
  canRetry: boolean;
  copiedValue: string | null;
  dnsState: DnsState | undefined;
  domain: Domain;
  isRefreshing: boolean;
  projects: Project[];
  onAssignProject: (
    domainId: string,
    projectId: string | null,
  ) => Promise<void>;
  onCopy: (value: string) => Promise<void>;
  onDelete: () => void;
  onEdit: () => void;
  onRefresh: () => void;
  onRetry: () => void;
  onTabChange: (tab: "records" | "assignment") => void;
}) {
  const health = domainHealth(domain);
  const HealthIcon = health.icon;

  return (
    <section className="flex min-h-[520px] flex-col overflow-hidden rounded-md border border-border bg-background">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border px-5 py-5">
        <div className="flex min-w-0 gap-3">
          <div
            className={cn(
              "mt-1 flex size-8 shrink-0 items-center justify-center rounded-md border",
              health.iconClass,
            )}
          >
            <HealthIcon size={18} weight={health.weight} />
          </div>
          <div className="min-w-0">
            <h2 className="break-all text-xl font-semibold tracking-tight text-foreground">
              {domain.domain}
            </h2>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <span
                className={cn("rounded-md px-2 py-1 text-xs", health.badge)}
              >
                {health.label}
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
                <ShieldCheck size={13} />
                {domain.projectName ?? "Unassigned"}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
          >
            {isRefreshing ? (
              <CircleNotch size={15} className="animate-spin" />
            ) : (
              <ArrowClockwise size={15} />
            )}
            Refresh
          </button>
          {canEdit ? (
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
            >
              <PencilSimple size={15} />
              Edit
            </button>
          ) : null}
        </div>
      </header>

      <div className="flex border-b border-border px-5">
        <TabButton
          active={activeTab === "records"}
          onClick={() => onTabChange("records")}
        >
          DNS Records
        </TabButton>
        <TabButton
          active={activeTab === "assignment"}
          onClick={() => onTabChange("assignment")}
        >
          Project Link
        </TabButton>
      </div>

      <div className="flex flex-1 flex-col gap-5 p-5">
        {activeTab === "records" ? (
          <DnsRecordsPanel
            canRetry={canRetry}
            copiedValue={copiedValue}
            dnsState={dnsState}
            domain={domain}
            onCopy={onCopy}
            onRetry={onRetry}
          />
        ) : (
          <AssignmentPanel
            canDelete={canDelete}
            canEdit={canEdit}
            domain={domain}
            projects={projects}
            onAssignProject={onAssignProject}
            onDelete={onDelete}
          />
        )}
      </div>
    </section>
  );
}

function DnsRecordsPanel({
  canRetry,
  copiedValue,
  dnsState,
  domain,
  onCopy,
  onRetry,
}: {
  canRetry: boolean;
  copiedValue: string | null;
  dnsState: DnsState | undefined;
  domain: Domain;
  onCopy: (value: string) => Promise<void>;
  onRetry: () => void;
}) {
  const instructions = dnsState?.instructions;
  const isLoading = dnsState?.isLoading && !instructions;

  return (
    <>
      <p className="text-sm leading-6 text-muted-foreground">
        Match these records at your DNS provider to verify and connect this
        domain to Glide.
      </p>

      {domain.lastError ? (
        <StatusBanner
          tone="error"
          title="Latest check failed"
          message={domain.lastError}
        />
      ) : null}

      <div className="overflow-x-auto rounded-md border border-border">
        <div className="min-w-[680px]">
          <div className="grid grid-cols-[120px_minmax(180px,1fr)_minmax(180px,1.4fr)_120px] border-b border-border bg-muted/30 px-4 py-3 text-xs font-semibold text-muted-foreground">
            <span>Type</span>
            <span>Name</span>
            <span>Value</span>
            <span>Status</span>
          </div>

          {isLoading ? (
            <div className="flex items-center gap-2 px-4 py-5 text-sm text-muted-foreground">
              <CircleNotch size={15} className="animate-spin" />
              Loading DNS records
            </div>
          ) : instructions ? (
            instructions.records.map((record) => (
              <div
                key={`${record.type}-${record.name}-${record.value}`}
                className="grid grid-cols-[120px_minmax(180px,1fr)_minmax(180px,1.4fr)_120px] items-center gap-4 px-4 py-4"
              >
                <span className="font-mono text-sm font-semibold text-foreground">
                  {record.type}
                </span>
                <CopyableValue
                  copied={copiedValue === record.name}
                  value={record.name}
                  onCopy={onCopy}
                />
                <CopyableValue
                  copied={copiedValue === record.value}
                  value={record.value}
                  onCopy={onCopy}
                />
                <span
                  className={cn(
                    "inline-flex w-fit items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium",
                    instructions.verified
                      ? "border-chart-2/30 text-chart-2"
                      : "border-destructive/30 text-destructive",
                  )}
                >
                  {instructions.verified ? (
                    <CheckCircle size={12} weight="fill" />
                  ) : (
                    <Warning size={12} weight="fill" />
                  )}
                  {instructions.verified ? "Matched" : "Missing"}
                </span>
              </div>
            ))
          ) : (
            <div className="px-4 py-5 text-sm text-muted-foreground">
              {dnsState?.error ?? "DNS records are unavailable."}
            </div>
          )}
        </div>
      </div>

      {dnsState?.error ? (
        <StatusBanner
          tone="error"
          title="DNS guidance unavailable"
          message={dnsState.error}
        />
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border px-4 py-3">
        <span className="text-sm text-muted-foreground">
          DNS changes can take a few minutes to propagate.
        </span>
        {canRetry ? (
          <button
            type="button"
            onClick={onRetry}
            disabled={["pending", "validating_dns", "generating_ssl"].includes(
              domain.status,
            )}
            className="inline-flex h-8 items-center justify-center gap-2 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ArrowClockwise size={13} />
            Recheck DNS
          </button>
        ) : null}
      </div>
    </>
  );
}

function AssignmentPanel({
  canDelete,
  canEdit,
  domain,
  projects,
  onAssignProject,
  onDelete,
}: {
  canDelete: boolean;
  canEdit: boolean;
  domain: Domain;
  projects: Project[];
  onAssignProject: (
    domainId: string,
    projectId: string | null,
  ) => Promise<void>;
  onDelete: () => void;
}) {
  const [projectId, setProjectId] = useState(domain.projectId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setProjectId(domain.projectId ?? "");
    setError(null);
  }, [domain.id, domain.projectId]);

  const targetProject = projects.find((project) => project.id === projectId);
  const isMoving =
    Boolean(projectId) &&
    Boolean(domain.projectId) &&
    projectId !== domain.projectId;
  const isChanged = projectId !== (domain.projectId ?? "");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit || !isChanged || isSaving) return;

    setError(null);
    setIsSaving(true);

    try {
      await onAssignProject(domain.id, projectId || null);
    } catch (err) {
      setError(errorMessage(err, "Unable to update domain assignment."));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex max-w-2xl flex-col gap-5">
      <div className="flex flex-col gap-2">
        <label
          htmlFor="domain-project"
          className="text-sm font-medium text-foreground"
        >
          Project
        </label>
        <select
          id="domain-project"
          value={projectId}
          onChange={(event) => setProjectId(event.target.value)}
          disabled={!canEdit}
          className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-xs focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30"
        >
          <option value="">Unassigned</option>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
        <p className="text-xs text-muted-foreground">
          Multiple domains can point to the same project.
        </p>
      </div>

      {projects.length === 0 ? (
        <StatusBanner
          tone="default"
          title="No projects found"
          message="You can keep this domain unassigned and attach it after projects are created."
        />
      ) : null}

      {isMoving && targetProject ? (
        <StatusBanner
          tone="warning"
          title="Domain will move"
          message={`${domain.domain} will be removed from ${
            domain.projectName ?? "the current project"
          } and attached to ${targetProject.name}.`}
        />
      ) : null}

      {error ? (
        <StatusBanner tone="error" title="Update failed" message={error} />
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {canEdit ? (
          <button
            type="submit"
            disabled={!isChanged || isSaving}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSaving ? (
              <CircleNotch size={14} className="animate-spin" />
            ) : null}
            Save Link
          </button>
        ) : null}
        {domain.projectId && canEdit ? (
          <button
            type="button"
            onClick={() => setProjectId("")}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
          >
            <LinkBreak size={14} />
            Detach
          </button>
        ) : null}
        {canDelete ? (
          <button
            type="button"
            onClick={onDelete}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-destructive/40 bg-background px-4 text-sm font-medium text-destructive transition-colors hover:bg-destructive/10"
          >
            <Trash size={14} />
            Delete
          </button>
        ) : null}
      </div>
    </form>
  );
}

function DomainDialog({
  domains,
  projects,
  state,
  onAssignProject,
  onClose,
  onCreateDomain,
  onSelectDomain,
}: {
  domains: Domain[];
  projects: Project[];
  state: DomainDialogState;
  onAssignProject: (
    domainId: string,
    projectId: string | null,
  ) => Promise<void>;
  onClose: () => void;
  onCreateDomain: (
    domain: string,
    projectId: string | null,
  ) => Promise<Domain>;
  onSelectDomain: (domainId: string) => void;
}) {
  const editingDomain = state.mode === "edit" ? state.domain : null;
  const [activeStep, setActiveStep] = useState<DomainWizardStep>(
    state.mode === "edit" ? "assign" : "domain",
  );
  const [wizardDomain, setWizardDomain] = useState<Domain | null>(
    editingDomain,
  );
  const [wizardDns, setWizardDns] = useState<DomainDnsInstructions | null>(null);
  const [isCheckingDns, setIsCheckingDns] = useState(false);
  const [domainValue, setDomainValue] = useState(editingDomain?.domain ?? "");
  const [projectId, setProjectId] = useState(editingDomain?.projectId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const normalizedDomain = normalizeDomainInput(domainValue);
  const existingDomain =
    state.mode === "create"
      ? (domains.find((domain) => domain.domain === normalizedDomain) ?? null)
      : editingDomain;
  const selectedProject = projects.find((project) => project.id === projectId);
  const isWildcard = normalizedDomain.startsWith("*.");
  const isMoving =
    Boolean(existingDomain?.projectId) &&
    Boolean(projectId) &&
    existingDomain?.projectId !== projectId;
  const isAlreadyAssigned =
    Boolean(existingDomain?.projectId) &&
    existingDomain?.projectId === (projectId || null);

  async function loadWizardDns(domainId: string) {
    const instructions = await apiFetch<DomainDnsInstructions>(
      `/domains/${domainId}/dns-records`,
    );
    setWizardDns(instructions);
  }

  async function checkWizardDns(): Promise<boolean> {
    if (!wizardDomain || isCheckingDns) {
      return false;
    }

    setError(null);
    setIsCheckingDns(true);

    try {
      const updated = await apiFetch<Domain>(
        `/domains/${wizardDomain.id}/retry`,
        { method: "POST" },
      );
      setWizardDomain(updated);
      await loadWizardDns(updated.id);
      onSelectDomain(updated.id);
      return true;
    } catch (err) {
      setError(errorMessage(err, "Unable to check DNS."));
      return false;
    } finally {
      setIsCheckingDns(false);
    }
  }

  async function refreshWizardStatus(): Promise<boolean> {
    if (!wizardDomain || isCheckingDns) {
      return false;
    }

    setError(null);
    setIsCheckingDns(true);

    try {
      const updated = await apiFetch<Domain>(
        `/domains/${wizardDomain.id}/status`,
      );
      setWizardDomain(updated);
      onSelectDomain(updated.id);
      return true;
    } catch (err) {
      setError(errorMessage(err, "Unable to refresh domain status."));
      return false;
    } finally {
      setIsCheckingDns(false);
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    if (!normalizedDomain) {
      setError("Domain is required.");
      return;
    }

    if (isWildcard) {
      setError("Wildcard domains are not supported. Add a specific hostname.");
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      if (state.mode === "create" && activeStep === "domain") {
        const nextDomain =
          existingDomain ??
          (await onCreateDomain(normalizedDomain, null));

        setWizardDomain(nextDomain);
        setProjectId(nextDomain.projectId ?? "");
        onSelectDomain(nextDomain.id);
        await loadWizardDns(nextDomain.id);
        setActiveStep("dns");
        return;
      }

      if (state.mode === "create" && activeStep === "dns") {
        if (await checkWizardDns()) {
          setActiveStep("ssl");
        }
        return;
      }

      if (state.mode === "create" && activeStep === "ssl") {
        if (await refreshWizardStatus()) {
          setActiveStep("assign");
        }
        return;
      }

      if (existingDomain || wizardDomain) {
        const targetDomain = wizardDomain ?? existingDomain;
        const nextProjectId = projectId || null;

        if (targetDomain && nextProjectId !== targetDomain.projectId) {
          await onAssignProject(targetDomain.id, nextProjectId);
        }

        if (targetDomain) {
          onSelectDomain(targetDomain.id);
        }
      } else {
        await onCreateDomain(normalizedDomain, projectId || null);
      }

      onClose();
    } catch (err) {
      setError(errorMessage(err, "Unable to save domain."));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 px-4 backdrop-blur-sm">
      <form
        onSubmit={onSubmit}
        className="flex w-full max-w-lg flex-col gap-5 rounded-md border border-border bg-background p-5 shadow-xl"
      >
        <header className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              {state.mode === "create" ? "Add Domain" : "Edit Domain"}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {state.mode === "create"
                ? "Create the hostname, verify DNS, confirm SSL, then attach it."
                : "Domains can stay unassigned or point to any existing project."}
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

        {state.mode === "create" ? (
          <DomainWizardStepper activeStep={activeStep} />
        ) : null}

        {state.mode === "edit" || activeStep === "domain" ? (
          <div className="flex flex-col gap-2">
            <label htmlFor="domain-name" className="text-sm font-medium">
              Domain
            </label>
            <input
              id="domain-name"
              type="text"
              value={domainValue}
              onChange={(event) => setDomainValue(event.target.value)}
              disabled={state.mode === "edit"}
              placeholder="app.example.com"
              className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-xs placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-60"
            />
          </div>
        ) : null}

        {state.mode === "create" && activeStep === "dns" ? (
          <DomainWizardDnsStep
            dns={wizardDns}
            domain={wizardDomain}
            isChecking={isCheckingDns}
            onCheck={() => void checkWizardDns()}
          />
        ) : null}

        {state.mode === "create" && activeStep === "ssl" ? (
          <DomainWizardSslStep
            domain={wizardDomain}
            isChecking={isCheckingDns}
            onRefresh={() => void refreshWizardStatus()}
          />
        ) : null}

        {activeStep === "assign" ? (
          <div className="flex flex-col gap-2">
            <label htmlFor="project-id" className="text-sm font-medium">
              Project
            </label>
            <select
              id="project-id"
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-xs focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30"
            >
              <option value="">Unassigned</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {existingDomain && state.mode === "create" && activeStep === "domain" ? (
          <StatusBanner
            tone={isMoving ? "warning" : "default"}
            title="Domain already exists"
            message={existingDomainMessage({
              domain: existingDomain,
              isAlreadyAssigned,
              isMoving,
              selectedProjectName: selectedProject?.name,
            })}
          />
        ) : null}

        {isWildcard && activeStep === "domain" ? (
          <StatusBanner
            tone="error"
            title="Wildcard not supported"
            message="Add an individual domain such as app.example.com."
          />
        ) : null}

        {error ? (
          <StatusBanner tone="error" title="Save failed" message={error} />
        ) : null}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={
              state.mode === "create" && activeStep !== "domain"
                ? () => setActiveStep(previousDomainStep(activeStep))
                : onClose
            }
            className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
          >
            {state.mode === "create" && activeStep !== "domain"
              ? "Back"
              : "Cancel"}
          </button>
          <button
            type="submit"
            disabled={
              isSubmitting ||
              isCheckingDns ||
              (activeStep === "domain" && !normalizedDomain)
            }
            className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting || isCheckingDns ? (
              <CircleNotch size={14} className="animate-spin" />
            ) : null}
            {domainWizardSubmitLabel({
              activeStep,
              existingDomain,
              isMoving,
              projectId,
              state,
            })}
          </button>
        </div>
      </form>
    </div>
  );
}

function DomainWizardStepper({
  activeStep,
}: {
  activeStep: DomainWizardStep;
}) {
  const activeIndex = DOMAIN_WIZARD_STEPS.findIndex(
    (step) => step.id === activeStep,
  );

  return (
    <ol className="grid grid-cols-4 gap-1 rounded-md border border-border bg-secondary/20 p-1">
      {DOMAIN_WIZARD_STEPS.map((step, index) => (
        <li
          key={step.id}
          className={cn(
            "rounded-sm px-2 py-2 text-center text-[11px] font-medium",
            step.id === activeStep
              ? "bg-background text-foreground shadow-xs"
              : index < activeIndex
                ? "text-foreground"
                : "text-muted-foreground",
          )}
        >
          {step.label}
        </li>
      ))}
    </ol>
  );
}

function DomainWizardDnsStep({
  dns,
  domain,
  isChecking,
  onCheck,
}: {
  dns: DomainDnsInstructions | null;
  domain: Domain | null;
  isChecking: boolean;
  onCheck: () => void;
}) {
  return (
    <section className="flex flex-col gap-3 rounded-md border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium text-foreground">DNS record</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {domain?.domain ?? "Domain"} should point to Glide.
          </p>
        </div>
        <button
          type="button"
          onClick={onCheck}
          disabled={!domain || isChecking}
          className="inline-flex h-8 items-center gap-2 rounded-md border border-border px-3 text-xs font-medium text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isChecking ? (
            <CircleNotch size={13} className="animate-spin" />
          ) : (
            <ArrowClockwise size={13} />
          )}
          Check DNS
        </button>
      </div>
      {dns ? (
        <div className="rounded-md border border-border">
          {dns.records.map((record) => (
            <div
              key={`${record.type}-${record.name}`}
              className="grid grid-cols-[64px_1fr] gap-3 border-b border-border px-3 py-2 last:border-b-0"
            >
              <span className="font-mono text-xs font-semibold text-foreground">
                {record.type}
              </span>
              <span className="min-w-0 font-mono text-xs text-muted-foreground">
                <span className="block truncate">{record.name}</span>
                <span className="block truncate text-foreground">
                  {record.value}
                </span>
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          DNS instructions will appear after the domain is created.
        </p>
      )}
      <DomainStatusPill status={domain?.status ?? "pending"} />
    </section>
  );
}

function DomainWizardSslStep({
  domain,
  isChecking,
  onRefresh,
}: {
  domain: Domain | null;
  isChecking: boolean;
  onRefresh: () => void;
}) {
  return (
    <section className="grid grid-cols-1 gap-3 rounded-md border border-border p-4 md:grid-cols-2">
      <WizardStatusBox
        label="DNS"
        value={domain?.dnsResolved ? "Resolved" : "Pending"}
      />
      <WizardStatusBox
        label="SSL"
        value={domain?.sslStatus ?? "pending"}
      />
      <WizardStatusBox
        label="HTTPS"
        value={domain?.httpsReachable ? "Reachable" : "Pending"}
      />
      <div className="flex items-end">
        <button
          type="button"
          onClick={onRefresh}
          disabled={!domain || isChecking}
          className="inline-flex h-9 items-center gap-2 rounded-md border border-border px-3 text-xs font-medium text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isChecking ? (
            <CircleNotch size={13} className="animate-spin" />
          ) : (
            <ArrowClockwise size={13} />
          )}
          Refresh state
        </button>
      </div>
    </section>
  );
}

function WizardStatusBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border bg-secondary/20 p-3">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="mt-1 font-mono text-xs text-foreground">{value}</p>
    </div>
  );
}

function EmptyDetail({
  canCreate,
  onAdd,
}: {
  canCreate: boolean;
  onAdd: () => void;
}) {
  return (
    <section className="flex min-h-[520px] flex-col items-center justify-center gap-4 rounded-md border border-border bg-background p-8 text-center">
      <div className="flex size-10 items-center justify-center rounded-md border border-border text-muted-foreground">
        <Globe size={18} />
      </div>
      <div>
        <h2 className="text-sm font-semibold text-foreground">
          Select a domain
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Domain configuration and project links will appear here.
        </p>
      </div>
      {canCreate ? (
        <button
          type="button"
          onClick={onAdd}
          className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
        >
          <Plus size={14} weight="bold" />
          Add Domain
        </button>
      ) : null}
    </section>
  );
}

function CopyableValue({
  copied,
  value,
  onCopy,
}: {
  copied: boolean;
  value: string;
  onCopy: (value: string) => Promise<void>;
}) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <span className="truncate font-mono text-sm text-foreground">
        {value}
      </span>
      <button
        type="button"
        onClick={() => void onCopy(value)}
        className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        aria-label={`Copy ${value}`}
      >
        {copied ? <CheckCircle size={15} weight="fill" /> : <Copy size={15} />}
      </button>
    </span>
  );
}

function TabButton({
  active,
  children,
  onClick,
}: {
  active: boolean;
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "-mb-px border-b-2 px-0 py-4 text-sm font-medium transition-colors",
        active
          ? "border-foreground text-foreground"
          : "border-transparent text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function StatTile({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: number;
  tone?: "default" | "warning";
}) {
  return (
    <div className="rounded-md border border-border bg-background p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-1 font-mono text-2xl font-semibold",
          tone === "warning" ? "text-destructive" : "text-foreground",
        )}
      >
        {value}
      </p>
    </div>
  );
}

function StatusBanner({
  message,
  title,
  tone,
}: {
  message: string;
  title: string;
  tone: "default" | "error" | "warning";
}) {
  const cls =
    tone === "error"
      ? "border-destructive/40 bg-destructive/10 text-destructive"
      : tone === "warning"
        ? "border-yellow-500/40 bg-yellow-500/10 text-yellow-600 dark:text-yellow-400"
        : "border-border bg-secondary/40 text-muted-foreground";
  const Icon = tone === "error" || tone === "warning" ? Warning : CheckCircle;

  return (
    <div
      className={cn("flex items-start gap-3 rounded-md border px-4 py-3", cls)}
    >
      <Icon size={15} weight={tone === "default" ? "regular" : "fill"} />
      <div>
        <p className="text-sm font-medium">{title}</p>
        <p className="mt-0.5 text-sm leading-6 opacity-90">{message}</p>
      </div>
    </div>
  );
}

function StatusIcon({ domain }: { domain: Domain }) {
  const health = domainHealth(domain);
  const HealthIcon = health.icon;

  return (
    <span className={cn("mt-0.5 shrink-0", health.iconOnlyClass)}>
      <HealthIcon size={16} weight={health.weight} />
    </span>
  );
}

function domainHealth(domain: Domain): {
  badge: string;
  icon: PhosphorIcon;
  iconClass: string;
  iconOnlyClass: string;
  label: string;
  weight: "fill" | "regular";
} {
  if (domain.status === "active") {
    return {
      badge: "bg-chart-2/10 text-chart-2",
      icon: CheckCircle,
      iconClass: "border-chart-2/30 bg-chart-2/10 text-chart-2",
      iconOnlyClass: "text-chart-2",
      label: "Valid Configuration",
      weight: "fill",
    };
  }

  if (domain.status === "domain_not_found" || domain.status === "failed") {
    return {
      badge: "bg-destructive/10 text-destructive",
      icon: Warning,
      iconClass: "border-destructive/40 bg-destructive/10 text-destructive",
      iconOnlyClass: "text-destructive",
      label: "Invalid Configuration",
      weight: "fill",
    };
  }

  return {
    badge: "bg-secondary text-muted-foreground",
    icon: CircleNotch,
    iconClass: "border-border bg-secondary text-muted-foreground",
    iconOnlyClass: "text-muted-foreground",
    label: "Verification Pending",
    weight: "regular",
  };
}

function normalizeDomainInput(value: string): string {
  return value.trim().toLowerCase().replace(/\.$/, "");
}

function existingDomainMessage({
  domain,
  isAlreadyAssigned,
  isMoving,
  selectedProjectName,
}: {
  domain: Domain;
  isAlreadyAssigned: boolean;
  isMoving: boolean;
  selectedProjectName: string | undefined;
}): string {
  if (isAlreadyAssigned) {
    return `${domain.domain} is already assigned to ${
      domain.projectName ?? "this project"
    }.`;
  }

  if (isMoving && selectedProjectName) {
    return `${domain.domain} is currently assigned to ${
      domain.projectName ?? "another project"
    }. Saving will remove it from that project and attach it to ${selectedProjectName}.`;
  }

  if (domain.projectName) {
    return `${domain.domain} is already assigned to ${domain.projectName}. Choose a project to move it.`;
  }

  return `${domain.domain} already exists and is currently unassigned. Choose a project to attach it.`;
}

function submitLabel({
  existingDomain,
  isMoving,
  projectId,
  state,
}: {
  existingDomain: Domain | null;
  isMoving: boolean;
  projectId: string;
  state: DomainDialogState;
}): string {
  if (state.mode === "edit") {
    return "Save Domain";
  }

  if (isMoving) {
    return "Move Domain";
  }

  if (existingDomain && projectId) {
    return "Attach Domain";
  }

  if (existingDomain) {
    return "Open Domain";
  }

  return "Add Domain";
}

function previousDomainStep(step: DomainWizardStep): DomainWizardStep {
  const index = DOMAIN_WIZARD_STEPS.findIndex((item) => item.id === step);
  return DOMAIN_WIZARD_STEPS[Math.max(0, index - 1)]?.id ?? "domain";
}

function domainWizardSubmitLabel({
  activeStep,
  existingDomain,
  isMoving,
  projectId,
  state,
}: {
  activeStep: DomainWizardStep;
  existingDomain: Domain | null;
  isMoving: boolean;
  projectId: string;
  state: DomainDialogState;
}): string {
  if (state.mode === "edit") {
    return submitLabel({ existingDomain, isMoving, projectId, state });
  }

  if (activeStep === "domain") {
    return existingDomain ? "Open Domain" : "Create Domain";
  }

  if (activeStep === "dns") {
    return "Check DNS";
  }

  if (activeStep === "ssl") {
    return "Confirm SSL";
  }

  return projectId ? "Assign Domain" : "Finish";
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    return error.message;
  }

  return fallback;
}
