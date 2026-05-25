import {
  CheckCircle,
  CircleNotch,
  XCircle,
} from "@phosphor-icons/react";
import type { DeploymentStatus } from "@glide/shared";

const LABELS: Record<DeploymentStatus, string> = {
  queued: "Queued",
  cloning: "Cloning",
  building: "Building",
  deploying: "Deploying",
  running: "Running",
  failed: "Failed",
  stopped: "Stopped",
};

export function DeploymentStatusBadge({ status }: { status: DeploymentStatus }) {
  if (status === "running") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-chart-2">
        <CheckCircle size={12} weight="fill" />
        {LABELS.running}
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-destructive">
        <XCircle size={12} weight="fill" />
        {LABELS.failed}
      </span>
    );
  }
  if (status === "stopped") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <XCircle size={12} />
        {LABELS.stopped}
      </span>
    );
  }
  if (status === "building" || status === "cloning" || status === "deploying") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
        <CircleNotch size={12} className="animate-spin" />
        {LABELS[status]}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
      <CircleNotch size={12} />
      {LABELS.queued}
    </span>
  );
}
