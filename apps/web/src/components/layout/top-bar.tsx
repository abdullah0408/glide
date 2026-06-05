import type {
  Domain,
  MarketplaceTemplateSummary,
  Project,
  UserRole,
} from "@glide/shared";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate } from "react-router";
import {
  Bell,
  CaretDown,
  CircleNotch,
  Cloud,
  FolderSimple,
  GearSix,
  Globe,
  MagnifyingGlass,
  Plus,
  Question,
  ShieldCheck,
  SignOut,
  Storefront,
  Warning,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";

import { apiFetch } from "@/lib/api";
import { useAuth, type AuthUser } from "@/lib/auth-context";
import {
  fetchDeploymentsForProjects,
  formatRelativeTime,
  POLL_INTERVAL_MS,
  type DeploymentWithProject,
} from "@/lib/project-helpers";
import { cn } from "@/lib/utils";

type ManagedUser = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
};

type NotificationItem = {
  id: string;
  icon: PhosphorIcon;
  title: string;
  detail: string;
  timestamp: string;
  to: string;
  tone?: "positive" | "negative" | "warning";
};

type CommandItem = {
  id: string;
  icon: PhosphorIcon;
  label: string;
  detail: string;
  group: string;
  to: string;
  keywords: string;
};

export function TopBar() {
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const [commandOpen, setCommandOpen] = useState(false);
  const canCreateProject = hasPermission("projects:create");

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen(true);
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <header className="fixed left-60 right-0 top-0 z-40 flex h-16 items-center justify-between border-b border-border bg-background/80 px-6 backdrop-blur">
      <div className="flex w-1/3 items-center gap-4">
        <button
          type="button"
          onClick={() => setCommandOpen(true)}
          className="relative w-full max-w-md text-left"
        >
          <MagnifyingGlass
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <span className="block w-full rounded-md border border-border bg-background py-1.5 pl-9 pr-3 text-xs text-muted-foreground transition-colors hover:border-foreground">
            Search projects, domains, deployments...
          </span>
        </button>
      </div>

      <div className="flex items-center gap-4">
        <div className="mr-4 flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate("/marketplace")}
            className="rounded-md border border-border bg-transparent px-4 py-1.5 text-xs font-medium text-foreground transition-all hover:bg-secondary active:scale-95"
          >
            Install
          </button>
          {canCreateProject ? (
            <button
              type="button"
              onClick={() => navigate("/projects?new=1")}
              className="flex items-center gap-1 rounded-md bg-foreground px-4 py-1.5 text-xs font-medium text-background transition-all hover:opacity-90 active:scale-95"
            >
              <Plus size={14} weight="bold" />
              New Project
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-2 border-l border-border pl-4">
          <NotificationsCenter />
          <IconButton icon={Question} />
          <UserMenu />
        </div>
      </div>
      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
      />
    </header>
  );
}

function CommandPalette({
  onClose,
  open,
}: {
  onClose: () => void;
  open: boolean;
}) {
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<CommandItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);

  const loadItems = useCallback(async () => {
    setIsLoading(true);

    try {
      const canViewProjects = hasPermission("projects:view");
      const canViewDomains = hasPermission("domains:view");
      const canViewLogs = hasPermission("logs:view");
      const canViewUsers = hasPermission("users:view");
      const canViewMarketplace = hasPermission("marketplace:view");
      const [projects, domains, users, templates] = await Promise.all([
        canViewProjects
          ? apiFetch<Project[]>("/projects")
          : Promise.resolve([]),
        canViewDomains ? apiFetch<Domain[]>("/domains") : Promise.resolve([]),
        canViewUsers ? apiFetch<ManagedUser[]>("/users") : Promise.resolve([]),
        canViewMarketplace
          ? apiFetch<MarketplaceTemplateSummary[]>("/marketplace/templates")
          : Promise.resolve([]),
      ]);
      const deployments = canViewLogs
        ? await fetchDeploymentsForProjects(projects)
        : [];

      setItems(
        buildCommandItems({ deployments, domains, projects, templates, users }),
      );
    } catch {
      setItems([]);
    } finally {
      setIsLoading(false);
    }
  }, [hasPermission]);

  useEffect(() => {
    if (!open) {
      return;
    }

    setQuery("");
    setActiveIndex(0);
    void loadItems();
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [loadItems, open]);

  const filteredItems = useMemo(() => {
    const normalized = query.trim().toLowerCase();

    if (!normalized) {
      return items.slice(0, 12);
    }

    return items
      .filter((item) => item.keywords.includes(normalized))
      .slice(0, 12);
  }, [items, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) {
    return null;
  }

  function choose(item: CommandItem) {
    onClose();
    navigate(item.to);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      onClose();
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current) =>
        Math.min(current + 1, Math.max(filteredItems.length - 1, 0)),
      );
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) => Math.max(current - 1, 0));
      return;
    }

    if (event.key === "Enter") {
      const item = filteredItems[activeIndex];

      if (item) {
        event.preventDefault();
        choose(item);
      }
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center bg-background/80 px-4 pt-24 backdrop-blur-sm"
      onPointerDown={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-2xl"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="relative border-b border-border">
          <MagnifyingGlass
            size={16}
            className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search projects, domains, deployments, users, templates..."
            className="h-12 w-full bg-transparent pl-11 pr-4 text-sm text-foreground outline-none placeholder:text-muted-foreground"
          />
        </div>

        {isLoading && items.length === 0 ? (
          <div className="flex items-center gap-2 px-4 py-6 text-sm text-muted-foreground">
            <CircleNotch size={14} className="animate-spin" />
            Loading search index...
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-muted-foreground">
            No results found.
          </div>
        ) : (
          <ul className="max-h-[480px] overflow-y-auto p-2">
            {filteredItems.map((item, index) => (
              <CommandResult
                key={item.id}
                active={index === activeIndex}
                item={item}
                onChoose={() => choose(item)}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function CommandResult({
  active,
  item,
  onChoose,
}: {
  active: boolean;
  item: CommandItem;
  onChoose: () => void;
}) {
  const Icon = item.icon;

  return (
    <li>
      <button
        type="button"
        onClick={onChoose}
        className={cn(
          "grid w-full grid-cols-[auto_1fr_auto] items-center gap-3 rounded-md px-3 py-2 text-left transition-colors",
          active ? "bg-secondary text-foreground" : "text-muted-foreground",
        )}
      >
        <span className="flex size-8 items-center justify-center rounded-md border border-border bg-background text-foreground">
          <Icon size={15} />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-foreground">
            {item.label}
          </span>
          <span className="mt-0.5 block truncate font-mono text-[11px] text-muted-foreground">
            {item.detail}
          </span>
        </span>
        <span className="rounded-sm border border-border px-2 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
          {item.group}
        </span>
      </button>
    </li>
  );
}

function NotificationsCenter() {
  const { hasPermission, user } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [readIds, setReadIds] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const storageKey = user ? `glide:notifications:${user.id}` : null;

  const loadNotifications = useCallback(async () => {
    setIsLoading(true);

    try {
      const canViewProjects = hasPermission("projects:view");
      const canViewDomains = hasPermission("domains:view");
      const canViewLogs = hasPermission("logs:view");
      const canViewUsers = hasPermission("users:view");
      const [projects, domains, users] = await Promise.all([
        canViewProjects
          ? apiFetch<Project[]>("/projects")
          : Promise.resolve([]),
        canViewDomains ? apiFetch<Domain[]>("/domains") : Promise.resolve([]),
        canViewUsers ? apiFetch<ManagedUser[]>("/users") : Promise.resolve([]),
      ]);
      const deployments = canViewLogs
        ? await fetchDeploymentsForProjects(projects)
        : [];

      setItems(
        buildNotifications({ deployments, domains, projects, users }).slice(0, 12),
      );
    } catch {
      setItems([]);
    } finally {
      setIsLoading(false);
    }
  }, [hasPermission]);

  useEffect(() => {
    if (!storageKey) {
      setReadIds([]);
      return;
    }

    try {
      setReadIds(JSON.parse(window.localStorage.getItem(storageKey) ?? "[]"));
    } catch {
      setReadIds([]);
    }
  }, [storageKey]);

  useEffect(() => {
    void loadNotifications();
    const intervalId = window.setInterval(
      () => void loadNotifications(),
      POLL_INTERVAL_MS * 3,
    );
    return () => window.clearInterval(intervalId);
  }, [loadNotifications]);

  useEffect(() => {
    if (!open) return;

    function onPointerDown(event: PointerEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const unreadCount = useMemo(
    () => items.filter((item) => !readIds.includes(item.id)).length,
    [items, readIds],
  );

  function persistReadIds(nextReadIds: string[]) {
    setReadIds(nextReadIds);
    if (storageKey) {
      window.localStorage.setItem(storageKey, JSON.stringify(nextReadIds));
    }
  }

  function markRead(id: string) {
    if (readIds.includes(id)) {
      return;
    }

    persistReadIds([...readIds, id]);
  }

  function markAllRead() {
    persistReadIds(Array.from(new Set([...readIds, ...items.map((item) => item.id)])));
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="relative rounded-md p-1.5 text-muted-foreground transition-all hover:bg-secondary hover:text-foreground active:scale-95"
        aria-label="Notifications"
      >
        <Bell size={16} />
        {unreadCount > 0 ? (
          <span className="absolute -right-1 -top-1 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 font-mono text-[9px] font-semibold text-destructive-foreground">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="absolute right-0 top-[calc(100%+8px)] z-50 w-96 overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-2xl">
          <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
            <div>
              <h2 className="text-xs font-semibold text-foreground">
                Notifications
              </h2>
              <p className="mt-1 font-mono text-[10px] text-muted-foreground">
                {unreadCount} unread
              </p>
            </div>
            <button
              type="button"
              onClick={markAllRead}
              disabled={items.length === 0}
              className="rounded-md border border-border px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              Mark all read
            </button>
          </header>

          {isLoading && items.length === 0 ? (
            <div className="flex items-center gap-2 px-4 py-5 text-xs text-muted-foreground">
              <CircleNotch size={13} className="animate-spin" />
              Loading notifications...
            </div>
          ) : items.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-muted-foreground">
              No notifications yet.
            </div>
          ) : (
            <ul className="max-h-[420px] overflow-y-auto">
              {items.map((item) => (
                <NotificationRow
                  key={item.id}
                  item={item}
                  read={readIds.includes(item.id)}
                  onClick={() => {
                    markRead(item.id);
                    setOpen(false);
                    navigate(item.to);
                  }}
                />
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

function NotificationRow({
  item,
  onClick,
  read,
}: {
  item: NotificationItem;
  onClick: () => void;
  read: boolean;
}) {
  const Icon = item.icon;
  const toneClass =
    item.tone === "positive"
      ? "bg-chart-2/10 text-chart-2"
      : item.tone === "negative"
        ? "bg-destructive/10 text-destructive"
        : item.tone === "warning"
          ? "bg-yellow-500/10 text-yellow-500"
          : "bg-secondary text-muted-foreground";

  return (
    <li className="border-b border-border last:border-b-0">
      <button
        type="button"
        onClick={onClick}
        className="grid w-full grid-cols-[auto_1fr_auto] gap-3 px-4 py-3 text-left transition-colors hover:bg-secondary/50"
      >
        <span
          className={cn(
            "mt-0.5 flex size-7 items-center justify-center rounded-md",
            toneClass,
          )}
        >
          <Icon size={14} />
        </span>
        <span className="min-w-0">
          <span className="flex items-center gap-2">
            {!read ? (
              <span className="size-1.5 rounded-full bg-foreground" />
            ) : null}
            <span className="truncate text-xs font-medium text-foreground">
              {item.title}
            </span>
          </span>
          <span className="mt-1 block truncate font-mono text-[11px] text-muted-foreground">
            {item.detail}
          </span>
        </span>
        <span className="font-mono text-[10px] text-muted-foreground">
          {formatRelativeTime(item.timestamp)}
        </span>
      </button>
    </li>
  );
}

function buildCommandItems({
  deployments,
  domains,
  projects,
  templates,
  users,
}: {
  deployments: DeploymentWithProject[];
  domains: Domain[];
  projects: Project[];
  templates: MarketplaceTemplateSummary[];
  users: ManagedUser[];
}): CommandItem[] {
  const projectItems = projects.map((project) => ({
    id: `project:${project.id}`,
    icon: FolderSimple,
    label: project.name,
    detail: project.repositoryUrl || project.domain || "No domain connected",
    group: "Project",
    to: `/projects/${project.id}`,
    keywords: commandKeywords(
      project.name,
      project.repositoryUrl,
      project.domain,
      project.branch,
    ),
  }));
  const domainItems = domains.map((domain) => ({
    id: `domain:${domain.id}`,
    icon: Globe,
    label: domain.domain,
    detail: domain.projectName ?? domain.status,
    group: "Domain",
    to: "/domains",
    keywords: commandKeywords(domain.domain, domain.projectName, domain.status),
  }));
  const deploymentItems = deployments.map((deployment) => ({
    id: `deployment:${deployment.id}`,
    icon: Cloud,
    label: deployment.projectName,
    detail: `${deployment.status} / ${deployment.commitSha ?? "no commit"}`,
    group: "Deploy",
    to: `/projects/${deployment.projectId}`,
    keywords: commandKeywords(
      deployment.id,
      deployment.projectName,
      deployment.status,
      deployment.commitSha,
      deployment.gitRef,
    ),
  }));
  const userItems = users.map((item) => ({
    id: `user:${item.id}`,
    icon: ShieldCheck,
    label: item.name,
    detail: `${item.email} / ${item.role}`,
    group: "User",
    to: "/settings",
    keywords: commandKeywords(item.name, item.email, item.role),
  }));
  const templateItems = templates.map((template) => ({
    id: `template:${template.slug}`,
    icon: Storefront,
    label: template.name,
    detail: template.description,
    group: "Template",
    to: "/marketplace",
    keywords: commandKeywords(
      template.name,
      template.slug,
      template.description,
      template.category,
    ),
  }));

  return [
    ...projectItems,
    ...domainItems,
    ...deploymentItems,
    ...userItems,
    ...templateItems,
  ];
}

function commandKeywords(...values: Array<string | null | undefined>): string {
  return values.filter(Boolean).join(" ").toLowerCase();
}

function buildNotifications({
  deployments,
  domains,
  projects,
  users,
}: {
  deployments: DeploymentWithProject[];
  domains: Domain[];
  projects: Project[];
  users: ManagedUser[];
}): NotificationItem[] {
  const projectCreated = projects.map((project) => ({
    id: `project:${project.id}`,
    icon: FolderSimple,
    title: "Project created",
    detail: project.name,
    timestamp: project.createdAt,
    to: `/projects/${project.id}`,
  }));
  const marketplaceInstalled = projects
    .filter((project) => project.templateSlug)
    .map((project) => ({
      id: `marketplace:${project.id}`,
      icon: Storefront,
      title: "Marketplace app installed",
      detail: `${project.templateSlug} / ${project.name}`,
      timestamp: project.createdAt,
      to: `/projects/${project.id}`,
      tone: "positive" as const,
    }));
  const deploymentEvents = deployments
    .filter((deployment) =>
      ["running", "failed", "stopped"].includes(deployment.status),
    )
    .map((deployment) => ({
      id: `deployment:${deployment.id}:${deployment.status}`,
      icon: deployment.status === "failed" ? Warning : Cloud,
      title:
        deployment.status === "running"
          ? "Deployment succeeded"
          : deployment.status === "failed"
            ? "Deployment failed"
            : "Deployment stopped",
      detail: deployment.projectName,
      timestamp: deployment.updatedAt,
      to: `/projects/${deployment.projectId}`,
      tone:
        deployment.status === "running"
          ? ("positive" as const)
          : deployment.status === "failed"
            ? ("negative" as const)
            : ("warning" as const),
    }));
  const domainEvents = domains
    .filter((domain) => domain.status === "active")
    .map((domain) => ({
      id: `domain:${domain.id}`,
      icon: Globe,
      title: "Domain activated",
      detail: domain.domain,
      timestamp: domain.updatedAt,
      to: "/domains",
      tone: "positive" as const,
    }));
  const userEvents = users.map((item) => ({
    id: `user:${item.id}`,
    icon: ShieldCheck,
    title: "User created",
    detail: `${item.name} / ${item.role}`,
    timestamp: item.createdAt,
    to: "/settings",
  }));

  return [
    ...projectCreated,
    ...marketplaceInstalled,
    ...deploymentEvents,
    ...domainEvents,
    ...userEvents,
  ].sort(
    (left, right) =>
      new Date(right.timestamp).getTime() - new Date(left.timestamp).getTime(),
  );
}

function IconButton({ icon: Icon }: { icon: PhosphorIcon }) {
  return (
    <button className="rounded-md p-1.5 text-muted-foreground transition-all hover:bg-secondary hover:text-foreground active:scale-95">
      <Icon size={16} />
    </button>
  );
}

function UserMenu() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    function onPointerDown(event: PointerEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!user) return <Avatar initials="??" />;

  const initials = getInitials(user);

  async function onLogout() {
    setOpen(false);
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(
          "ml-2 flex items-center gap-1 rounded-full border border-border pl-0.5 pr-2 transition-colors hover:border-foreground",
          open && "border-foreground",
        )}
      >
        <span className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-secondary text-[10px] font-semibold text-foreground">
          {initials}
        </span>
        <CaretDown
          size={10}
          weight="bold"
          className={cn(
            "text-muted-foreground transition-transform",
            open && "rotate-180",
          )}
        />
      </button>

      {open ? (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-60 overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-2xl"
        >
          <div className="flex flex-col gap-0.5 border-b border-border px-3 py-3">
            <span className="truncate text-sm font-medium text-foreground">
              {user.name}
            </span>
            <span className="truncate font-mono text-[11px] text-muted-foreground">
              {user.email}
            </span>
            <span className="mt-2 inline-flex w-fit items-center gap-1 rounded-sm border border-border bg-secondary px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              {user.role}
            </span>
          </div>

          <ul className="flex flex-col py-1" role="none">
            <MenuItem
              icon={GearSix}
              label="Account settings"
              onClick={() => {
                setOpen(false);
                navigate("/settings");
              }}
            />
            <MenuItem
              icon={SignOut}
              label="Sign out"
              destructive
              onClick={onLogout}
            />
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function MenuItem({
  icon: Icon,
  label,
  onClick,
  destructive,
}: {
  icon: PhosphorIcon;
  label: string;
  onClick: () => void;
  destructive?: boolean;
}) {
  return (
    <li role="none">
      <button
        role="menuitem"
        type="button"
        onClick={onClick}
        className={cn(
          "flex w-full items-center gap-2 px-3 py-2 text-left text-xs transition-colors",
          destructive
            ? "text-destructive hover:bg-destructive/10"
            : "text-muted-foreground hover:bg-secondary hover:text-foreground",
        )}
      >
        <Icon size={14} />
        {label}
      </button>
    </li>
  );
}

function Avatar({ initials }: { initials: string }) {
  return (
    <span className="ml-2 flex h-8 w-8 items-center justify-center overflow-hidden rounded-full border border-border text-xs font-medium text-foreground">
      {initials}
    </span>
  );
}

function getInitials(user: AuthUser): string {
  const fromName = user.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  if (fromName) return fromName;

  return user.email.slice(0, 2).toUpperCase();
}
