import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  Bell,
  CaretDown,
  GearSix,
  MagnifyingGlass,
  Plus,
  Question,
  SignOut,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";

import { useAuth, type AuthUser } from "@/lib/auth-context";
import { cn } from "@/lib/utils";

export function TopBar() {
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const canCreateProject = hasPermission("projects:create");

  return (
    <header className="fixed left-60 right-0 top-0 z-40 flex h-16 items-center justify-between border-b border-border bg-background/80 px-6 backdrop-blur">
      <div className="flex w-1/3 items-center gap-4">
        <div className="relative w-full max-w-md">
          <MagnifyingGlass
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="text"
            placeholder="Search projects, deployments..."
            className="w-full rounded-md border border-border bg-background py-1.5 pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-foreground focus:outline-none focus:ring-1 focus:ring-foreground"
          />
        </div>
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
          <IconButton icon={Bell} />
          <IconButton icon={Question} />
          <UserMenu />
        </div>
      </div>
    </header>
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
