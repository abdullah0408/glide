import type {
  MarketplaceCategory,
  MarketplaceTemplate,
  MarketplaceTemplateSummary,
  Project,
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
import { useNavigate } from "react-router";

import { FormAlert } from "@/components/ui/form-alert";
import { FormField } from "@/components/ui/form-field";
import { PageHeading } from "@/components/ui/page-heading";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { errorMessage } from "@/lib/project-helpers";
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
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [installSlug, setInstallSlug] = useState<string | null>(null);

  const canView = hasPermission("marketplace:view");
  const canInstall = hasPermission("marketplace:install");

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
  const [form, setForm] = useState<InstallFormState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setError(null);

    apiFetch<MarketplaceTemplate>(`/marketplace/templates/${slug}`)
      .then((next) => {
        if (cancelled) return;
        const initialEnv: Record<string, string> = {};
        for (const spec of next.env) {
          initialEnv[spec.key] = spec.default ?? "";
        }
        setTemplate(next);
        setForm({
          name: next.slug,
          domain: "",
          envValues: initialEnv,
          composeFile: next.composeFile,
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
            </div>

            {template.env.length > 0 ? (
              <div className="flex flex-col gap-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Configuration
                </h3>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {template.env.map((spec) => {
                    const hint = spec.description;
                    return (
                      <FormField
                        key={spec.key}
                        label={spec.label ?? spec.key}
                        {...(hint ? { hint } : {})}
                        type={spec.secret ? "password" : "text"}
                        value={form.envValues[spec.key] ?? ""}
                        onChange={(event) =>
                          updateEnv(spec.key, event.target.value)
                        }
                        required={spec.required ?? false}
                      />
                    );
                  })}
                </div>
              </div>
            ) : null}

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
