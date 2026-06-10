import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../worker/worker-client.js", () => ({
  workerClient: {
    sendApplyCaddyDomainRequest: vi.fn(),
    sendApplyCaddyReverseProxyRequest: vi.fn(),
    sendApplyCaddyDashboardDomainRequest: vi.fn(),
    sendRemoveCaddyDomainRequest: vi.fn(),
  },
}));

vi.mock("../../config/env.js", () => ({
  env: {
    workerId: "w1",
    workerUrl: "http://worker:3000",
    caddyUpstreamHost: "127.0.0.1",
    workerSigningSecret: "secret",
    workerApiToken: "token",
    caddyAccessLogsDir: "/var/log/caddy",
    port: 3000,
    dashboardUpstreamHost: "127.0.0.1",
    dashboardWebPort: 8080,
  },
}));

import { caddyService } from "./caddy.service.js";
import { workerClient } from "../worker/worker-client.js";

const client = vi.mocked(workerClient);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("applyDomain", () => {
  it("sends an apply domain request to the worker", async () => {
    await caddyService.applyDomain("example.com");

    expect(client.sendApplyCaddyDomainRequest).toHaveBeenCalledWith(
      "example.com",
      expect.objectContaining({ id: "w1" }),
    );
  });
});

describe("applyReverseProxy", () => {
  it("sends a reverse proxy request with upstream", async () => {
    await caddyService.applyReverseProxy("example.com", "10.0.0.1:3000", "p1");

    expect(client.sendApplyCaddyReverseProxyRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: "example.com",
        upstream: "10.0.0.1:3000",
        projectId: "p1",
      }),
      expect.objectContaining({ id: "w1" }),
    );
  });

  it("omits projectId when not provided", async () => {
    await caddyService.applyReverseProxy("example.com", "10.0.0.1:3000");

    expect(client.sendApplyCaddyReverseProxyRequest).toHaveBeenCalledWith(
      expect.not.objectContaining({ projectId: expect.anything() }),
      expect.anything(),
    );
  });
});

describe("accessLogPath", () => {
  it("returns a safe log path for the project", () => {
    const result = caddyService.accessLogPath("my-project-123");

    expect(result).toBe("/var/log/caddy/my-project-123.jsonl");
  });

  it("sanitizes unsafe characters in project id", () => {
    const result = caddyService.accessLogPath("My Project@#$!");

    expect(result).toBe("/var/log/caddy/my-project-.jsonl");
  });
});

describe("applyDashboardDomain", () => {
  it("sends dashboard domain request with wildcard domains", async () => {
    await caddyService.applyDashboardDomain(
      "dashboard.example.com",
      ["*.example.com"],
    );

    expect(client.sendApplyCaddyDashboardDomainRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: "dashboard.example.com",
        wildcardDomains: ["*.example.com"],
        apiUpstream: "127.0.0.1:3000",
        dashboardUpstream: "127.0.0.1:8080",
      }),
      expect.objectContaining({ id: "w1" }),
    );
  });
});

describe("removeDomain", () => {
  it("sends a remove domain request and returns true", async () => {
    const result = await caddyService.removeDomain("example.com");

    expect(client.sendRemoveCaddyDomainRequest).toHaveBeenCalledWith(
      "example.com",
      expect.objectContaining({ id: "w1" }),
    );
    expect(result).toBe(true);
  });
});
