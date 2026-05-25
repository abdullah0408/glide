import { CaretRight, Plus, ShieldCheck } from "@phosphor-icons/react";

import { DomainStatusPill } from "@/components/ui/domain-status-pill";
import { PageHeading } from "@/components/ui/page-heading";
import { mockDomains } from "@/lib/mock-data";
import { cn } from "@/lib/utils";

export function DomainsPage() {
  return (
    <>
      <PageHeading
        eyebrow="Networking"
        title="Domains"
        description="DNS records and SSL state for every public hostname Glide manages."
        action={
          <button className="flex items-center gap-1 rounded-md bg-foreground px-4 py-1.5 text-xs font-medium text-background transition-all hover:opacity-90 active:scale-95">
            <Plus size={14} weight="bold" />
            Add Domain
          </button>
        }
      />

      <section className="flex flex-col overflow-hidden rounded-md border border-border bg-background">
        <ul className="flex flex-col">
          {mockDomains.map((domain) => (
            <li
              key={domain.id}
              className="grid cursor-pointer grid-cols-[1fr_auto_auto_auto] items-center gap-6 border-b border-border px-4 py-4 transition-colors last:border-b-0 hover:bg-secondary/40"
            >
              <div className="flex flex-col">
                <span className="font-mono text-sm text-foreground">
                  {domain.domain}
                </span>
                <span className="text-xs text-muted-foreground">
                  {domain.projectName ?? "Unassigned"}
                </span>
              </div>

              <DomainStatusPill status={domain.status} />

              <div className="flex items-center gap-1.5">
                <ShieldCheck
                  size={12}
                  weight={domain.sslStatus === "active" ? "fill" : "regular"}
                  className={cn(
                    domain.sslStatus === "active"
                      ? "text-chart-2"
                      : "text-muted-foreground",
                  )}
                />
                <span className="font-mono text-[11px] text-muted-foreground">
                  {domain.sslStatus}
                </span>
              </div>

              <CaretRight size={14} className="text-muted-foreground" />
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
