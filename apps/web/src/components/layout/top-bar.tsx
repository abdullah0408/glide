import {
  Bell,
  MagnifyingGlass,
  Plus,
  Question,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";

export function TopBar() {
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
          <button className="rounded-md border border-border bg-transparent px-4 py-1.5 text-xs font-medium text-foreground transition-all hover:bg-secondary active:scale-95">
            Install
          </button>
          <button className="flex items-center gap-1 rounded-md bg-foreground px-4 py-1.5 text-xs font-medium text-background transition-all hover:opacity-90 active:scale-95">
            <Plus size={14} weight="bold" />
            New Project
          </button>
        </div>

        <div className="flex items-center gap-2 border-l border-border pl-4">
          <IconButton icon={Bell} />
          <IconButton icon={Question} />
          <Avatar />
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

function Avatar() {
  return (
    <button className="ml-2 flex h-8 w-8 items-center justify-center overflow-hidden rounded-full border border-border text-xs font-medium text-foreground transition-colors hover:border-foreground">
      AL
    </button>
  );
}
