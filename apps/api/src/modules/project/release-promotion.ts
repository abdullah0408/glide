import type {
  ReleaseGroupStatus,
  ServiceReleaseStatus,
} from "./project.types.js";

export type ServicePromotionState = {
  serviceId: string;
  status: ServiceReleaseStatus;
  requiredForPromotion: boolean;
};

export type PromotionDecision =
  | {
      canPromote: true;
      manualWarningRequired: false;
    }
  | {
      canPromote: true;
      manualWarningRequired: true;
      warning: string;
    }
  | {
      canPromote: false;
      reason:
        | "no_services"
        | "required_services_pending"
        | "required_services_failed";
    };

const HEALTHY_STATUSES = new Set<ServiceReleaseStatus>(["healthy", "running"]);
const FAILED_STATUSES = new Set<ServiceReleaseStatus>([
  "build_failed",
  "failed",
  "stopped",
]);
const PENDING_STATUSES = new Set<ServiceReleaseStatus>([
  "queued",
  "building",
  "deploying",
  "health_checking",
]);

export function evaluateReleaseGroupStatus(
  services: ServicePromotionState[],
): ReleaseGroupStatus {
  if (services.length === 0) {
    return "queued";
  }

  const healthyCount = services.filter((service) =>
    HEALTHY_STATUSES.has(service.status),
  ).length;
  const failedCount = services.filter((service) =>
    FAILED_STATUSES.has(service.status),
  ).length;
  const pendingCount = services.filter((service) =>
    PENDING_STATUSES.has(service.status),
  ).length;

  if (healthyCount === services.length) {
    return "healthy";
  }

  if (failedCount === services.length) {
    return "failed";
  }

  if (failedCount > 0) {
    return "partial_failed";
  }

  if (healthyCount > 0 && pendingCount > 0) {
    return "partially_healthy";
  }

  if (services.some((service) => service.status === "building")) {
    return "building";
  }

  if (
    services.some((service) =>
      ["deploying", "health_checking"].includes(service.status),
    )
  ) {
    return "deploying";
  }

  return "queued";
}

export function decidePromotion(input: {
  services: ServicePromotionState[];
  manualPartialWarningAccepted: boolean;
}): PromotionDecision {
  if (input.services.length === 0) {
    return { canPromote: false, reason: "no_services" };
  }

  const requiredServices = input.services.filter(
    (service) => service.requiredForPromotion,
  );
  const requiredFailed = requiredServices.filter((service) =>
    FAILED_STATUSES.has(service.status),
  );
  const requiredPending = requiredServices.filter(
    (service) => !HEALTHY_STATUSES.has(service.status),
  );

  if (requiredFailed.length > 0) {
    if (!input.manualPartialWarningAccepted) {
      return { canPromote: false, reason: "required_services_failed" };
    }

    return {
      canPromote: true,
      manualWarningRequired: true,
      warning:
        "This release has failed required services. Promoting it may break traffic.",
    };
  }

  if (requiredPending.length > 0) {
    return { canPromote: false, reason: "required_services_pending" };
  }

  return { canPromote: true, manualWarningRequired: false };
}
