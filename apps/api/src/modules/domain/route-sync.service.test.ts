import { describe, expect, it } from "vitest";
import {
  previewHostname,
  routeOperationForRoute,
} from "./route-sync.service.js";
import type { RouteRecord } from "../project/project.types.js";

function route(overrides: Partial<RouteRecord> = {}): RouteRecord {
  return {
    id: "route_1",
    projectId: "project_1",
    environmentId: "env_1",
    projectServiceId: "svc_1",
    serviceReleaseId: "sr_1",
    hostname: "app.example.com",
    kind: "primary",
    targetType: "service_release",
    targetHost: "glide-project-production-web-sr-1",
    targetPort: 3000,
    staticResponse: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

describe("previewHostname", () => {
  it("creates per-service release hostnames under a wildcard domain", () => {
    expect(
      previewHostname({
        serviceSlug: "api",
        serviceReleaseId: "sr_123",
        wildcardDomain: "*.preview.example.com",
      }),
    ).toBe("api-sr-123.preview.example.com");
  });
});

describe("routeOperationForRoute", () => {
  it("maps service release targets to reverse proxy operations", () => {
    expect(routeOperationForRoute(route())).toEqual({
      action: "reverse_proxy",
      hostname: "app.example.com",
      upstream: "glide-project-production-web-sr-1:3000",
      projectId: "project_1",
    });
  });

  it("maps static routes to static response operations", () => {
    expect(
      routeOperationForRoute(
        route({
          targetType: "static_response",
          targetHost: null,
          targetPort: null,
          staticResponse: "SSL Active",
        }),
      ),
    ).toEqual({
      action: "static_response",
      hostname: "app.example.com",
      response: "SSL Active",
    });
  });

  it("falls back to a static response when a service target is missing", () => {
    expect(
      routeOperationForRoute(
        route({
          targetHost: null,
          targetPort: null,
        }),
      ),
    ).toEqual({
      action: "static_response",
      hostname: "app.example.com",
      response: "Route target unavailable",
    });
  });
});
