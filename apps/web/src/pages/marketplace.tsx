import type {
  MarketplaceCategory,
  MarketplaceTemplate,
  MarketplaceTemplateSummary,
  Project,
  ServerNode,
} from "@glide/shared";
import {
  CircleNotch,
  Cube,
  Database,
  FlowArrow,
  Lightning,
  Pulse,
  TreeStructure,
  X,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";

import { FormAlert } from "@/components/ui/form-alert";
import { FormField } from "@/components/ui/form-field";
import { PageHeading } from "@/components/ui/page-heading";
import { ServerSelect } from "@/components/ui/server-select";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { errorMessage, formatRelativeTime, projectUrl } from "@/lib/project-helpers";
import { cn } from "@/lib/utils";

type Tab = "all" | MarketplaceCategory;

const CATEGORY_LABELS: Record<MarketplaceCategory, string> = {
  databases: "Databases",
  monitoring: "Monitoring",
  cms: "CMS",
  devtools: "Developer tools",
};

const ICONS: Record<string, PhosphorIcon> = {
  Database,
  Lightning,
  TreeStructure,
  Cube,
  Pulse,
  FlowArrow,
};

function iconFor(name: string): PhosphorIcon {
  return ICONS[name] ?? Cube;
}

const TABS: { id: Tab; label: string }[] = [
  { id: "all", label: "All apps" },
  { id: "databases", label: CATEGORY_LABELS.databases },
  { id: "monitoring", label: CATEGORY_LABELS.monitoring },
  { id: "cms", label: CATEGORY_LABELS.cms },
  { id: "devtools", label: CATEGORY_LABELS.devtools },
];

export function MarketplacePage() {
  const { hasPermission } = useAuth();
  const [active, setActive] = useState<Tab>("all");
  const [items, setItems] = useState<MarketplaceTemplateSummary[]>([]);
  const [installedApps, setInstalledApps] = useState<Project[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [installSlug, setInstallSlug] = useState<string | null>(null);

  const canView = hasPermission("marketplace:view");
  const canInstall = hasPermission("marketplace:install");
  const canViewProjects = hasPermission("projects:view");

  const loadCatalog = useCallback(async () => {
    if (!canView) {
      setItems([]);
      setError("You do not have permission to browse the marketplace.");
      setIsLoading(false);
      return;
    }

    try {
      const next = await apiFetch<MarketplaceTemplateSummary[]>(
        "/marketplace/templates",
      );
      setItems(next);
      setError(null);
    } catch (err) {
      setError(errorMessage(err, "Unable to load marketplace catalog."));
    } finally {
      setIsLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    if (!canViewProjects) {
      setInstalledApps([]);
      return;
    }

    let cancelled = false;

    apiFetch<Project[]>("/projects")
      .then((projects) => {
        if (!cancelled) {
          setInstalledApps(projects.filter((project) => project.templateSlug));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setInstalledApps([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [canViewProjects]);

  const visible = useMemo(
    () =>
      active === "all" ? items : items.filter((item) => item.category === active),
    [active, items],
  );

  return (
    <>
      <PageHeading
        eyebrow="Templates"
        title="Marketplace"
        description="One-click installs for the databases, queues, and tools your projects depend on."
      />

      {error ? <FormAlert message={error} /> : null}

      {installedApps.length > 0 ? (
        <InstalledApps apps={installedApps} templates={items} />
      ) : null}

      <nav className="-mb-2 flex items-center gap-1 overflow-x-auto border-b border-border">
        {TABS.map((tab) => {
          const isActive = tab.id === active;
          return (
            <button
              key={tab.id}
              onClick={() => setActive(tab.id)}
              className={cn(
                "relative whitespace-nowrap px-4 py-2 text-xs font-medium transition-colors",
                isActive
                  ? "text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
              {isActive ? (
                <span className="absolute inset-x-2 -bottom-px h-px bg-foreground" />
              ) : null}
            </button>
          );
        })}
      </nav>

      {isLoading ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <CircleNotch size={14} className="animate-spin" />
          Loading catalog…
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-md border border-dashed border-border px-4 py-8 text-center text-xs text-muted-foreground">
          No templates in this category yet.
        </div>
      ) : (
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {visible.map((item) => (
            <MarketCard
              key={item.slug}
              item={item}
              canInstall={canInstall}
              onInstall={() => setInstallSlug(item.slug)}
            />
          ))}
        </section>
      )}

      {installSlug ? (
        <InstallTemplateDialog
          slug={installSlug}
          onClose={() => setInstallSlug(null)}
        />
      ) : null}
    </>
  );
}

function InstalledApps({
  apps,
  templates,
}: {
  apps: Project[];
  templates: MarketplaceTemplateSummary[];
}) {
  const templateBySlug = new Map(templates.map((template) => [template.slug, template]));

  return (
    <section className="rounded-md border border-border bg-background">
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-xs font-semibold text-foreground">
            Installed apps
          </h2>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {apps.length} marketplace install{apps.length === 1 ? "" : "s"}
          </p>
        </div>
      </header>
      <div className="grid grid-cols-1 divide-y divide-border lg:grid-cols-3 lg:divide-x lg:divide-y-0">
        {apps.slice(0, 3).map((project) => {
          const template = project.templateSlug
            ? templateBySlug.get(project.templateSlug)
            : undefined;
          const Icon = iconFor(template?.icon ?? "Cube");

          return (
            <Link
              key={project.id}
              to={`/projects/${project.id}`}
              className="group grid grid-cols-[auto_1fr] gap-3 p-4 transition-colors hover:bg-secondary/40"
            >
              <span className="flex size-9 items-center justify-center rounded-md border border-border bg-secondary text-foreground">
                <Icon size={17} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-foreground group-hover:underline">
                  {project.name}
                </span>
                <span className="mt-1 block truncate font-mono text-[11px] text-muted-foreground">
                  {project.templateSlug ?? "template"} / {formatRelativeTime(project.updatedAt)}
                </span>
                <span className="mt-1 block truncate font-mono text-[11px] text-muted-foreground">
                  {projectUrl(project) ?? "No runtime URL"}
                </span>
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

function MarketCard({
  item,
  canInstall,
  onInstall,
}: {
  item: MarketplaceTemplateSummary;
  canInstall: boolean;
  onInstall: () => void;
}) {
  const Icon = iconFor(item.icon);
  const Watermark = Icon;

  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-md border border-border bg-background p-5 transition-colors hover:border-foreground">
      <div className="pointer-events-none absolute -right-6 -top-6 opacity-[0.04] transition-opacity duration-300 group-hover:opacity-[0.08]">
        <Watermark size={160} weight="duotone" />
      </div>

      <div className="relative z-10 mb-5 flex items-start justify-between">
        <div className="flex h-11 w-11 items-center justify-center rounded-md border border-border bg-secondary">
          <Icon size={20} className="text-foreground" weight="regular" />
        </div>
        <span className="rounded-md border border-border bg-background px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
          {CATEGORY_LABELS[item.category]}
        </span>
      </div>

      <h3 className="relative z-10 text-base font-semibold text-foreground">
        {item.name}
      </h3>
      <p className="relative z-10 mt-1 flex-1 text-sm text-muted-foreground">
        {item.description}
      </p>

      <div className="relative z-10 mt-6 flex items-center justify-between border-t border-border pt-4">
        <div className="font-mono text-[11px] text-muted-foreground">
          {item.ports.length} port{item.ports.length === 1 ? "" : "s"}
        </div>
        <button
          type="button"
          disabled={!canInstall}
          onClick={onInstall}
          className="rounded-md border border-border bg-background px-4 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary group-hover:border-foreground disabled:cursor-not-allowed disabled:opacity-50"
        >
          Install
        </button>
      </div>
    </article>
  );
}

type InstallFormState = {
  name: string;
  domain: string;
  envValues: Record<string, string>;
  composeFile: string;
  deployServerId: string;
};

function InstallTemplateDialog({
  slug,
  onClose,
}: {
  slug: string;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [template, setTemplate] = useState<MarketplaceTemplate | null>(null);
  const [serverNodes, setServerNodes] = useState<ServerNode[]>([]);
  const [form, setForm] = useState<InstallFormState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setError(null);

    Promise.all([
      apiFetch<MarketplaceTemplate>(`/marketplace/templates/${slug}`),
      apiFetch<ServerNode[]>("/server-nodes"),
    ])
      .then(([next, nodes]) => {
        if (cancelled) return;
        const initialEnv: Record<string, string> = {};
        for (const spec of next.env) {
          initialEnv[spec.key] = spec.default ?? "";
        }
        setTemplate(next);
        setServerNodes(nodes);
        setForm({
          name: next.slug,
          domain: "",
          envValues: initialEnv,
          composeFile: next.composeFile,
          deployServerId: "",
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setError(errorMessage(err, "Unable to load template."));
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [slug]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  function updateEnv(key: string, value: string) {
    setForm((current) =>
      current
        ? { ...current, envValues: { ...current.envValues, [key]: value } }
        : current,
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!template || !form || isSubmitting) {
      return;
    }

    setError(null);
    setIsSubmitting(true);

    const environmentVariables = Object.entries(form.envValues)
      .filter(([, value]) => value.length > 0)
      .map(([key, value]) => `${key}=${value}`)
      .join("\n");

    try {
      const project = await apiFetch<Project>("/marketplace/install", {
        method: "POST",
        body: JSON.stringify({
          templateSlug: template.slug,
          name: form.name.trim(),
          domain: form.domain.trim() || undefined,
          environmentVariables,
          defaultDeployServerId: form.deployServerId || undefined,
          composeFile:
            form.composeFile === template.composeFile ? undefined : form.composeFile,
        }),
      });

      onClose();
      navigate(`/projects/${project.id}`);
    } catch (err) {
      setError(errorMessage(err, "Unable to install template."));
      setIsSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-background/80 px-4 py-10 backdrop-blur-sm">
      <form
        onSubmit={submit}
        className="flex w-full max-w-2xl flex-col gap-5 rounded-md border border-border bg-background p-5 shadow-xl"
      >
        <header className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              {template ? `Install ${template.name}` : "Install template"}
            </h2>
            {template ? (
              <p className="mt-1 text-sm text-muted-foreground">
                {template.description}
              </p>
            ) : null}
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

        {error ? <FormAlert message={error} /> : null}

        {isLoading || !template || !form ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <CircleNotch size={14} className="animate-spin" />
            Loading template…
          </div>
        ) : (
          <>
            <TemplatePreview template={template} />

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <FormField
                label="Project name"
                value={form.name}
                onChange={(event) =>
                  setForm((current) =>
                    current ? { ...current, name: event.target.value } : current,
                  )
                }
                required
              />
              <FormField
                label="Domain (optional)"
                value={form.domain}
                onChange={(event) =>
                  setForm((current) =>
                    current ? { ...current, domain: event.target.value } : current,
                  )
                }
                placeholder="generated from name"
              />
              <ServerSelect
                label="Deploy server"
                nodes={serverNodes.filter((node) =>
                  node.capabilities.includes("deploy"),
                )}
                value={form.deployServerId}
                onChange={(value) =>
                  setForm((current) =>
                    current
                      ? { ...current, deployServerId: value }
                      : current,
                  )
                }
              />
            </div>

            {template.env.length > 0 ? (
              <div className="flex flex-col gap-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Configuration
                </h3>
                <MarketplaceEnvGroup
                  specs={template.env.filter((spec) => spec.required)}
                  title="Required"
                  values={form.envValues}
                  onGenerate={(key) => updateEnv(key, generatePassword())}
                  onUpdate={updateEnv}
                />
                <MarketplaceEnvGroup
                  specs={template.env.filter((spec) => !spec.required)}
                  title="Optional"
                  values={form.envValues}
                  onGenerate={(key) => updateEnv(key, generatePassword())}
                  onUpdate={updateEnv}
                />
              </div>
            ) : null}

            <PostInstallInstructions form={form} template={template} />

            <div className="flex flex-col gap-3">
              <button
                type="button"
                onClick={() => setShowAdvanced((current) => !current)}
                className="self-start text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                {showAdvanced ? "Hide" : "Show"} compose file
              </button>
              {showAdvanced ? (
                <div className="flex flex-col gap-2">
                  <label
                    htmlFor="compose-yaml"
                    className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                  >
                    docker-compose.yaml
                  </label>
                  <textarea
                    id="compose-yaml"
                    value={form.composeFile}
                    onChange={(event) =>
                      setForm((current) =>
                        current
                          ? { ...current, composeFile: event.target.value }
                          : current,
                      )
                    }
                    spellCheck={false}
                    rows={Math.min(28, form.composeFile.split("\n").length + 2)}
                    className="rounded-md border border-input bg-background px-3 py-2 font-mono text-xs leading-relaxed text-foreground shadow-xs focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Use <code>{"${GLIDE_PORT}"}</code>
                    {template.ports.length > 1
                      ? `, ${template.ports
                          .slice(1)
                          .map((port) => `\${${port.name}}`)
                          .join(", ")}`
                      : ""}{" "}
                    for host ports. Glide allocates free ports at deploy time.
                  </p>
                </div>
              ) : null}
            </div>

            <footer className="flex items-center justify-end gap-2 border-t border-border pt-4">
              <button
                type="button"
                onClick={onClose}
                className="h-9 rounded-md border border-border bg-background px-4 text-xs font-medium text-foreground transition-colors hover:bg-secondary"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex h-9 items-center gap-2 rounded-md bg-foreground px-4 text-xs font-medium text-background transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSubmitting ? (
                  <CircleNotch size={14} className="animate-spin" />
                ) : null}
                Install
              </button>
            </footer>
          </>
        )}
      </form>
    </div>
  );
}

function TemplatePreview({ template }: { template: MarketplaceTemplate }) {
  const Icon = iconFor(template.icon);

  return (
    <section className="grid grid-cols-1 overflow-hidden rounded-md border border-border bg-secondary/20 md:grid-cols-[160px_1fr]">
      <div className="flex min-h-36 items-center justify-center border-b border-border bg-background md:border-b-0 md:border-r">
        <div className="flex size-20 items-center justify-center rounded-md border border-border bg-secondary">
          <Icon size={36} weight="duotone" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
        <TemplateFact label="Category" value={CATEGORY_LABELS[template.category]} />
        <TemplateFact
          label="Ports"
          value={
            template.ports.length > 0
              ? template.ports.map((port) => `${port.label}:${port.container}`).join(", ")
              : "None"
          }
        />
        <TemplateFact label="Env fields" value={String(template.env.length)} />
        <TemplateFact label="Project kind" value="Compose app" />
      </div>
    </section>
  );
}

function TemplateFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-md border border-border bg-background p-3">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="mt-1 truncate font-mono text-xs text-foreground">{value}</p>
    </div>
  );
}

function MarketplaceEnvGroup({
  onGenerate,
  onUpdate,
  specs,
  title,
  values,
}: {
  onGenerate: (key: string) => void;
  onUpdate: (key: string, value: string) => void;
  specs: MarketplaceTemplate["env"];
  title: string;
  values: Record<string, string>;
}) {
  if (specs.length === 0) {
    return null;
  }

  return (
    <div className="rounded-md border border-border p-3">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h4 className="text-xs font-medium text-foreground">{title}</h4>
        <span className="font-mono text-[10px] text-muted-foreground">
          {specs.length} fields
        </span>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {specs.map((spec) => (
          <div key={spec.key} className="flex flex-col gap-2">
            <FormField
              label={spec.label ?? spec.key}
              {...(spec.description ? { hint: spec.description } : {})}
              type={spec.secret ? "password" : "text"}
              value={values[spec.key] ?? ""}
              onChange={(event) => onUpdate(spec.key, event.target.value)}
              required={spec.required ?? false}
            />
            {spec.secret ? (
              <button
                type="button"
                onClick={() => onGenerate(spec.key)}
                className="self-start rounded-md border border-border px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                Generate password
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

function PostInstallInstructions({
  form,
  template,
}: {
  form: InstallFormState;
  template: MarketplaceTemplate;
}) {
  return (
    <section className="rounded-md border border-border bg-secondary/20 p-4">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Post-install
      </h3>
      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
        <TemplateFact
          label="Project"
          value={form.name.trim() || template.slug}
        />
        <TemplateFact
          label="Domain"
          value={form.domain.trim() || "Generated from name"}
        />
        <TemplateFact
          label="Primary port"
          value={
            template.ports[0]
              ? `${template.ports[0].label}:${template.ports[0].container}`
              : "None"
          }
        />
      </div>
    </section>
  );
}

function generatePassword(length = 28): string {
  const alphabet =
    "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789_-";
  const bytes = new Uint8Array(length);

  if (window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }

  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}
