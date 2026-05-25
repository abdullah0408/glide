import { useMemo } from "react";
import { Funnel, Terminal } from "@phosphor-icons/react";

import { PageHeading } from "@/components/ui/page-heading";
import { cn } from "@/lib/utils";

type LogLevel = "info" | "warn" | "error" | "debug";

type LogLine = {
  timestamp: string;
  level: LogLevel;
  service: string;
  message: string;
};

const LOG_LINES: LogLine[] = [
  {
    timestamp: "12:48:21.103",
    level: "info",
    service: "api",
    message: "deployment d_05 queued for project marketing-site",
  },
  {
    timestamp: "12:48:19.902",
    level: "info",
    service: "worker",
    message: "cloning github.com/acme/api-gateway @ a1b2c3d",
  },
  {
    timestamp: "12:48:14.560",
    level: "warn",
    service: "api",
    message: "rate limit approaching for tenant acme: 92/100",
  },
  {
    timestamp: "12:48:09.211",
    level: "error",
    service: "auth-service",
    message: "Error: Connection refused to redis:6379",
  },
  {
    timestamp: "12:48:05.444",
    level: "info",
    service: "worker",
    message: "container glide-app-p_01 started on host port 3007",
  },
  {
    timestamp: "12:47:58.099",
    level: "debug",
    service: "api",
    message: "issued signed worker job (jobId=job_91, nonce=4f7a)",
  },
  {
    timestamp: "12:47:51.001",
    level: "info",
    service: "caddy",
    message: "reloaded config — 5 sites active",
  },
];

const LEVEL_TONE: Record<LogLevel, string> = {
  info: "text-muted-foreground",
  warn: "text-yellow-500",
  error: "text-destructive",
  debug: "text-chart-2",
};

export function LogsPage() {
  const grouped = useMemo(() => LOG_LINES, []);

  return (
    <>
      <PageHeading
        eyebrow="Observability"
        title="Logs"
        description="Live tail of the API, worker, and per-project deployment streams."
        action={
          <div className="flex items-center gap-2">
            <button className="flex items-center gap-1 rounded-md border border-border bg-background px-3 py-1.5 text-xs text-foreground transition-colors hover:bg-secondary">
              <Funnel size={14} className="text-muted-foreground" />
              All sources
            </button>
            <button className="rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background transition-opacity hover:opacity-90">
              Live
            </button>
          </div>
        }
      />

      <section className="overflow-hidden rounded-md border border-border bg-background">
        <header className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <Terminal size={14} className="text-muted-foreground" />
            <h2 className="text-xs font-semibold text-foreground">stdout</h2>
          </div>
          <span className="font-mono text-[10px] text-muted-foreground">
            tail -f
          </span>
        </header>

        <div className="max-h-[640px] overflow-auto">
          <table className="w-full border-collapse text-left">
            <tbody>
              {grouped.map((line, idx) => (
                <tr
                  key={`${line.timestamp}-${idx}`}
                  className="border-b border-border last:border-b-0 hover:bg-secondary/30"
                >
                  <td className="whitespace-nowrap px-4 py-2 font-mono text-[11px] text-muted-foreground">
                    {line.timestamp}
                  </td>
                  <td className="px-4 py-2">
                    <span
                      className={cn(
                        "font-mono text-[11px] font-semibold uppercase",
                        LEVEL_TONE[line.level],
                      )}
                    >
                      {line.level}
                    </span>
                  </td>
                  <td className="px-4 py-2">
                    <span className="font-mono text-[11px] text-foreground">
                      {line.service}
                    </span>
                  </td>
                  <td className="px-4 py-2 font-mono text-xs text-foreground/80">
                    {line.message}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
