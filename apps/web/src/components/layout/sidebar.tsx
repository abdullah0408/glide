import { NavLink as RouterNavLink } from "react-router";
import {
  FolderSimple,
  GearSix,
  Globe,
  Lifebuoy,
  ListBullets,
  Plus,
  Rocket,
  StackSimple,
  Storefront,
  Terminal,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";
import type { Permission } from "@glide/shared";

import { useAuth } from "@/lib/auth-context";
import { cn } from "@/lib/utils";

type NavItem = {
  label: string;
  icon: PhosphorIcon;
  to: string;
  permission?: Permission;
};

const navMain: NavItem[] = [
  { label: "Overview", icon: StackSimple, to: "/dashboard" },
  {
    label: "Projects",
    icon: FolderSimple,
    to: "/projects",
    permission: "projects:view",
  },
  {
    label: "Deployments",
    icon: Rocket,
    to: "/deployments",
    permission: "logs:view",
  },
  { label: "Marketplace", icon: Storefront, to: "/marketplace" },
  { label: "Domains", icon: Globe, to: "/domains", permission: "domains:view" },
  { label: "Logs", icon: Terminal, to: "/logs", permission: "logs:view" },
  { label: "Settings", icon: GearSix, to: "/settings" },
];

const navSecondary: NavItem[] = [
  { label: "Documentation", icon: ListBullets, to: "/docs" },
  { label: "Support", icon: Lifebuoy, to: "/support" },
];

export function Sidebar() {
  const { hasPermission } = useAuth();
  const visibleMain = navMain.filter(
    (item) => !item.permission || hasPermission(item.permission),
  );
  const canCreateProject = hasPermission("projects:create");

  return (
    <aside className="fixed left-0 top-0 z-50 flex h-screen w-60 flex-col border-r border-border bg-background py-4">
      <div className="mb-6 flex items-center gap-3 px-4">
        <div className="flex h-8 w-8 items-center justify-center rounded-md bg-foreground">
          <Rocket
            size={18}
            weight="fill"
            className="text-background"
            aria-hidden
          />
        </div>
        <div className="flex flex-col leading-tight">
          <span className="text-sm font-semibold text-foreground">Glide</span>
          <span className="text-[11px] text-muted-foreground">
            Production Cluster
          </span>
        </div>
      </div>

      {canCreateProject ? (
        <div className="mb-4 px-4">
          <RouterNavLink
            to="/projects?new=1"
            className="flex w-full items-center justify-center gap-2 rounded-md bg-foreground py-2 text-sm font-medium text-background transition-opacity hover:opacity-90"
          >
            <Plus size={14} weight="bold" />
            New Project
          </RouterNavLink>
        </div>
      ) : null}

      <nav className="mt-2 flex-1 overflow-y-auto">
        <ul className="flex flex-col gap-0.5 px-2">
          {visibleMain.map((item) => (
            <li key={item.to}>
              <SidebarLink item={item} />
            </li>
          ))}
        </ul>
      </nav>

      <div className="mt-auto border-t border-border px-2 pt-4">
        <ul className="flex flex-col gap-0.5">
          {navSecondary.map((item) => (
            <li key={item.to}>
              <SidebarLink item={item} muted />
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}

function SidebarLink({ item, muted }: { item: NavItem; muted?: boolean }) {
  const Icon = item.icon;

  return (
    <RouterNavLink
      to={item.to}
      className={({ isActive }) =>
        cn(
          "flex items-center gap-3 rounded-md px-2 py-1.5 transition-colors",
          isActive
            ? "border border-border bg-secondary text-foreground"
            : "border border-transparent text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
        )
      }
    >
      {({ isActive }) => (
        <>
          <Icon size={16} weight={isActive ? "fill" : "regular"} />
          <span
            className={cn(
              "text-sm",
              isActive ? "font-medium" : muted ? "text-xs" : "font-normal",
            )}
          >
            {item.label}
          </span>
        </>
      )}
    </RouterNavLink>
  );
}
