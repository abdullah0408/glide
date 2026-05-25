import { useState } from "react";
import {
  Cube,
  Database,
  DownloadSimple,
  FlowArrow,
  Lightning,
  Pulse,
  Star,
  TreeStructure,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";

import { PageHeading } from "@/components/ui/page-heading";
import { cn } from "@/lib/utils";

type Category = "all" | "databases" | "monitoring" | "cms" | "devtools";

type MarketItem = {
  name: string;
  description: string;
  icon: PhosphorIcon;
  watermark: PhosphorIcon;
  category: Exclude<Category, "all">;
  badge: string;
  installs: string;
  stars: string;
};

const ITEMS: MarketItem[] = [
  {
    name: "PostgreSQL",
    description:
      "Advanced, enterprise-class open source relational database. Optimized for persistent, high-performance workloads.",
    icon: Database,
    watermark: Database,
    category: "databases",
    badge: "Database",
    installs: "124k",
    stars: "4.9",
  },
  {
    name: "MongoDB",
    description:
      "Document-oriented NoSQL database program. Designed for ease of development and scaling.",
    icon: TreeStructure,
    watermark: TreeStructure,
    category: "databases",
    badge: "Database",
    installs: "98k",
    stars: "4.8",
  },
  {
    name: "Redis",
    description:
      "In-memory data structure store, used as a distributed key-value database, cache, and message broker.",
    icon: Lightning,
    watermark: Lightning,
    category: "databases",
    badge: "Cache",
    installs: "156k",
    stars: "4.9",
  },
  {
    name: "WordPress",
    description:
      "Free and open-source content management system written in PHP and paired with a MySQL or MariaDB database.",
    icon: Cube,
    watermark: Cube,
    category: "cms",
    badge: "CMS",
    installs: "210k",
    stars: "4.5",
  },
  {
    name: "Uptime Kuma",
    description:
      "A fancy self-hosted monitoring tool. Monitor HTTP(s), TCP, Ping, DNS records, and game servers.",
    icon: Pulse,
    watermark: Pulse,
    category: "monitoring",
    badge: "Monitoring",
    installs: "45k",
    stars: "4.9",
  },
  {
    name: "n8n",
    description:
      "Fair-code licensed workflow automation tool. Easily automate tasks across different services.",
    icon: FlowArrow,
    watermark: FlowArrow,
    category: "devtools",
    badge: "Dev Tools",
    installs: "62k",
    stars: "4.7",
  },
];

const TABS: { id: Category; label: string }[] = [
  { id: "all", label: "All apps" },
  { id: "databases", label: "Databases" },
  { id: "monitoring", label: "Monitoring" },
  { id: "cms", label: "CMS" },
  { id: "devtools", label: "Developer tools" },
];

export function MarketplacePage() {
  const [active, setActive] = useState<Category>("all");

  const visible =
    active === "all" ? ITEMS : ITEMS.filter((item) => item.category === active);

  return (
    <>
      <PageHeading
        eyebrow="Templates"
        title="Marketplace"
        description="One-click installs for the databases, queues, and tools your projects depend on."
      />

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

      <section className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {visible.map((item) => (
          <MarketCard key={item.name} item={item} />
        ))}
      </section>
    </>
  );
}

function MarketCard({ item }: { item: MarketItem }) {
  const Icon = item.icon;
  const Watermark = item.watermark;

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
          {item.badge}
        </span>
      </div>

      <h3 className="relative z-10 text-base font-semibold text-foreground">
        {item.name}
      </h3>
      <p className="relative z-10 mt-1 flex-1 text-sm text-muted-foreground">
        {item.description}
      </p>

      <div className="relative z-10 mt-6 flex items-center justify-between border-t border-border pt-4">
        <div className="flex items-center gap-3 font-mono text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <DownloadSimple size={12} />
            {item.installs}
          </span>
          <span className="inline-flex items-center gap-1">
            <Star size={12} weight="fill" className="text-chart-2" />
            {item.stars}
          </span>
        </div>
        <button className="rounded-md border border-border bg-background px-4 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary group-hover:border-foreground">
          Install
        </button>
      </div>
    </article>
  );
}
