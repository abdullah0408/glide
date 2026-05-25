import { Cpu } from "@phosphor-icons/react";

export function CpuCard({ cpu }: { cpu: number }) {
  return (
    <article className="group flex h-32 flex-col justify-between rounded-md border border-border bg-background p-4 transition-colors hover:border-foreground">
      <div className="flex items-start justify-between">
        <span className="text-xs text-muted-foreground">CPU usage</span>
        <Cpu size={16} className="text-yellow-500" />
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-end justify-between">
          <span className="font-mono text-3xl font-semibold tabular-nums text-yellow-500">
            {cpu}%
          </span>
          <span className="font-mono text-xs text-muted-foreground">
            cluster avg
          </span>
        </div>
        <div className="h-1 overflow-hidden rounded-full bg-border">
          <div
            className="h-full rounded-full bg-yellow-500 transition-[width] duration-500"
            style={{ width: `${cpu}%` }}
          />
        </div>
      </div>
    </article>
  );
}
