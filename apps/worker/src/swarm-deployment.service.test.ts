import { describe, expect, it } from "vitest";
import {
  createSwarmServicePlan,
  swarmServiceName,
} from "./swarm-deployment.service.js";

describe("swarmServiceName", () => {
  it("creates a safe bounded Docker service name", () => {
    expect(
      swarmServiceName({
        projectId: "Project_ABC",
        environmentSlug: "production",
        serviceSlug: "web/api",
        serviceReleaseId: "release_1234567890abcdefghijklmnopqrstuvwxyz",
      }),
    ).toMatch(/^glide-project_abc-production-web-api-release_1234567890/);
  });
});

describe("createSwarmServicePlan", () => {
  it("creates one swarm service command for a service release", () => {
    const plan = createSwarmServicePlan({
      projectId: "project_1",
      environmentSlug: "production",
      serviceSlug: "web",
      releaseGroupId: "rg_1",
      serviceReleaseId: "sr_1",
      imageTag: "registry.local/glide/project_1:web",
      environmentVariables: ["NODE_ENV=production", "PORT=3000"],
      port: 3000,
      network: "glide_runtime",
      replicas: 2,
    });

    expect(plan).toMatchObject({
      serviceName: "glide-project_1-production-web-sr_1",
      targetHost: "glide-project_1-production-web-sr_1",
      targetPort: 3000,
    });
    expect(plan.args).toEqual([
      "service",
      "create",
      "--detach=true",
      "--name",
      "glide-project_1-production-web-sr_1",
      "--label",
      "glide.project-id=project_1",
      "--label",
      "glide.release-group-id=rg_1",
      "--label",
      "glide.service-release-id=sr_1",
      "--network",
      "glide_runtime",
      "--replicas",
      "2",
      "--with-registry-auth",
      "--env",
      "NODE_ENV=production",
      "--env",
      "PORT=3000",
      "registry.local/glide/project_1:web",
    ]);
  });
});
