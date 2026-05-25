import { GitCommit, MagnifyingGlass } from "@phosphor-icons/react";

import { DeploymentStatusBadge } from "@/components/ui/deployment-status-badge";
import { PageHeading } from "@/components/ui/page-heading";
import { Th } from "@/components/ui/table-header";
import { mockDeployments } from "@/lib/mock-data";

export function DeploymentsPage() {
  return (
    <>
      <PageHeading
        eyebrow="History"
        title="Deployments"
        description="Every clone, build, and runtime container Glide has produced."
      />

      <section className="flex items-center justify-between">
        <div className="relative w-full max-w-md">
          <MagnifyingGlass
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="text"
            placeholder="Filter by project, commit, or status..."
            className="w-full rounded-md border border-border bg-background py-1.5 pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-foreground focus:outline-none focus:ring-1 focus:ring-foreground"
          />
        </div>
        <div className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
          <span>{mockDeployments.length} entries</span>
        </div>
      </section>

      <section className="overflow-hidden rounded-md border border-border bg-background">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-border">
                <Th>Project</Th>
                <Th>Branch</Th>
                <Th>Commit</Th>
                <Th>Status</Th>
                <Th align="right">Updated</Th>
              </tr>
            </thead>
            <tbody>
              {mockDeployments.map((row) => (
                <tr
                  key={row.id}
                  className="group h-11 cursor-pointer border-b border-border transition-colors last:border-b-0 hover:bg-secondary/40"
                >
                  <td className="px-4 py-2 text-sm font-medium text-foreground">
                    {row.projectName}
                  </td>
                  <td className="px-4 py-2 font-mono text-xs text-muted-foreground">
                    {row.branch}
                  </td>
                  <td className="px-4 py-2">
                    <span className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground">
                      <GitCommit size={12} />
                      {row.commitSha}
                    </span>
                  </td>
                  <td className="px-4 py-2">
                    <DeploymentStatusBadge status={row.status} />
                  </td>
                  <td className="px-4 py-2 text-right font-mono text-xs text-muted-foreground">
                    {row.updatedAt}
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
