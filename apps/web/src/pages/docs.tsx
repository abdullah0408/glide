import { BookOpen, FileText, ShieldCheck } from "@phosphor-icons/react";

import { PageHeading } from "@/components/ui/page-heading";

const docs = [
  {
    icon: BookOpen,
    title: "System Architecture",
    path: "docs/v1.0/01-system-architecture.md",
    detail: "Core services, ownership boundaries, and runtime topology.",
  },
  {
    icon: FileText,
    title: "API Contracts",
    path: "docs/v1.0/02-api-routes-and-contracts.md",
    detail: "Route shapes, request bodies, and response contracts.",
  },
  {
    icon: ShieldCheck,
    title: "Worker Runtime",
    path: "docs/v1.0/05-worker-security-and-runtime.md",
    detail: "Worker trust, security headers, and deployment execution.",
  },
];

export function DocsPage() {
  return (
    <>
      <PageHeading
        eyebrow="Reference"
        title="Documentation"
        description="Project docs and v1.0 implementation notes."
      />

      <section className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        {docs.map((item) => {
          const Icon = item.icon;

          return (
            <div
              key={item.path}
              className="rounded-md border border-border bg-background p-4"
            >
              <div className="flex items-center justify-between gap-3">
                <Icon size={18} className="text-muted-foreground" />
                <span className="font-mono text-[10px] uppercase text-muted-foreground">
                  v1.0
                </span>
              </div>
              <h2 className="mt-4 text-sm font-semibold text-foreground">
                {item.title}
              </h2>
              <p className="mt-2 text-xs text-muted-foreground">
                {item.detail}
              </p>
              <p className="mt-3 truncate font-mono text-[11px] text-muted-foreground">
                {item.path}
              </p>
            </div>
          );
        })}
      </section>
    </>
  );
}
