import {
  ArrowUpRight,
  GitBranch,
  Globe,
  MagnifyingGlass,
  Plus,
} from "@phosphor-icons/react";
import { Link } from "react-router";

import { DeploymentStatusBadge } from "@/components/ui/deployment-status-badge";
import { PageHeading } from "@/components/ui/page-heading";
import { mockProjects } from "@/lib/mock-data";

export function ProjectsPage() {
  return (
    <>
      <PageHeading
        eyebrow="Resources"
        title="Projects"
        description="Every Git repository Glide is keeping alive on this cluster."
        action={
          <button className="flex items-center gap-1 rounded-md bg-foreground px-4 py-1.5 text-xs font-medium text-background transition-all hover:opacity-90 active:scale-95">
            <Plus size={14} weight="bold" />
            New Project
          </button>
        }
      />

      <section className="flex items-center gap-3">
        <div className="relative w-full max-w-md">
          <MagnifyingGlass
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="text"
            placeholder="Filter projects..."
            className="w-full rounded-md border border-border bg-background py-1.5 pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-foreground focus:outline-none focus:ring-1 focus:ring-foreground"
          />
        </div>
        <span className="font-mono text-[11px] text-muted-foreground">
          {mockProjects.length} total
        </span>
      </section>

      <section className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {mockProjects.map((project) => (
          <Link
            key={project.id}
            to={`/projects/${project.id}`}
            className="group flex flex-col gap-4 rounded-md border border-border bg-background p-5 transition-colors hover:border-foreground"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col">
                <span className="text-sm font-semibold text-foreground">
                  {project.name}
                </span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {project.repository}
                </span>
              </div>
              <ArrowUpRight
                size={16}
                className="text-muted-foreground transition-colors group-hover:text-foreground"
              />
            </div>

            <div className="flex items-center justify-between border-t border-border pt-3">
              <div className="flex items-center gap-3 text-[11px] font-mono text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <GitBranch size={12} />
                  {project.branch}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Globe size={12} />
                  {project.domain}
                </span>
              </div>
              <DeploymentStatusBadge status={project.status} />
            </div>
          </Link>
        ))}
      </section>
    </>
  );
}
