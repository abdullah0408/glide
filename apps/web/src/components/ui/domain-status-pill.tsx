import type { DomainStatus } from "@glide/shared";

import { cn } from "@/lib/utils";

type Tone = { label: string; cls: string; dot: string };

const TONES: Record<DomainStatus, Tone> = {
  active: {
    label: "Active",
    cls: "text-chart-2 border-current",
    dot: "bg-chart-2",
  },
  pending: {
    label: "Pending",
    cls: "text-muted-foreground border-border",
    dot: "bg-muted-foreground",
  },
  validating_dns: {
    label: "Validating DNS",
    cls: "text-foreground border-border",
    dot: "bg-foreground",
  },
  generating_ssl: {
    label: "Generating SSL",
    cls: "text-yellow-500 border-yellow-500/30",
    dot: "bg-yellow-500",
  },
  failed: {
    label: "Failed",
    cls: "text-destructive border-destructive/40",
    dot: "bg-destructive",
  },
  domain_not_found: {
    label: "DNS not found",
    cls: "text-destructive border-destructive/40",
    dot: "bg-destructive",
  },
};

export function DomainStatusPill({ status }: { status: DomainStatus }) {
  const { label, cls, dot } = TONES[status];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium",
        cls,
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", dot)} />
      {label}
    </span>
  );
}
