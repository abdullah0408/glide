import type { Icon as PhosphorIcon } from "@phosphor-icons/react";

import { cn } from "@/lib/utils";

export type MetricAccent = "positive" | "negative" | "info" | "neutral";

type MetricCardProps = {
  label: string;
  value: number | string;
  hint: string;
  icon: PhosphorIcon;
  accent?: MetricAccent;
  spinning?: boolean;
};

export function MetricCard({
  label,
  value,
  hint,
  icon: Icon,
  accent = "neutral",
  spinning,
}: MetricCardProps) {
  const accentValue =
    accent === "negative"
      ? "text-destructive"
      : accent === "positive"
        ? "text-chart-2"
        : "text-foreground";
  const accentHint =
    accent === "negative"
      ? "text-destructive"
      : accent === "positive"
        ? "text-chart-2"
        : "text-muted-foreground";
  const accentIcon =
    accent === "negative"
      ? "text-destructive"
      : accent === "positive"
        ? "text-chart-2"
        : "text-muted-foreground";

  return (
    <article className="group flex h-32 flex-col justify-between rounded-md border border-border bg-background p-4 transition-colors hover:border-foreground">
      <div className="flex items-start justify-between">
        <span className="text-xs text-muted-foreground">{label}</span>
        <Icon
          size={16}
          className={cn(accentIcon, spinning && "animate-spin")}
        />
      </div>
      <div className="flex items-end justify-between">
        <span
          className={cn(
            "font-mono text-3xl font-semibold tabular-nums",
            accentValue,
          )}
        >
          {value}
        </span>
        <span className={cn("font-mono text-xs", accentHint)}>{hint}</span>
      </div>
    </article>
  );
}
