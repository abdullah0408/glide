import type { RouteRecord } from "../project/project.types.js";

export type CaddyRouteOperation =
  | {
      action: "reverse_proxy";
      hostname: string;
      upstream: string;
      projectId: string | null;
    }
  | {
      action: "static_response";
      hostname: string;
      response: string;
    };

function safeHostnamePart(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);

  return slug || "release";
}

export function previewHostname(input: {
  serviceSlug: string;
  serviceReleaseId: string;
  wildcardDomain: string;
}): string {
  const wildcardDomain = input.wildcardDomain.replace(/^\*\./, "");
  return `${safeHostnamePart(input.serviceSlug)}-${safeHostnamePart(
    input.serviceReleaseId,
  )}.${wildcardDomain}`;
}

export function routeOperationForRoute(
  route: RouteRecord,
): CaddyRouteOperation {
  if (route.targetType === "static_response") {
    return {
      action: "static_response",
      hostname: route.hostname,
      response: route.staticResponse ?? "Route target unavailable",
    };
  }

  if (route.targetHost && route.targetPort) {
    return {
      action: "reverse_proxy",
      hostname: route.hostname,
      upstream: `${route.targetHost}:${route.targetPort}`,
      projectId: route.projectId,
    };
  }

  return {
    action: "static_response",
    hostname: route.hostname,
    response: "Route target unavailable",
  };
}

export const routeSyncService = {
  previewHostname,
  routeOperationForRoute,
};
