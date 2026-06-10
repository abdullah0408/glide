import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../config/logger.js", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("../../config/env.js", () => ({
  env: {
    sslMaxAttempts: 3,
    sslPollIntervalMs: 100,
  },
}));

vi.mock("./domain.repository.js", () => ({
  domainRepository: {
    updateProvisioning: vi.fn(),
  },
}));

vi.mock("node:https", () => ({
  default: {
    request: vi.fn(),
  },
}));

import https from "node:https";
import { domainRepository } from "./domain.repository.js";
import { sslMonitorWorker } from "./ssl-monitor.worker.js";
import type { DomainRecord } from "./domain.types.js";

const mockDomainRepo = vi.mocked(domainRepository);
const mockHttps = vi.mocked(https);

function makeDomain(overrides: Partial<DomainRecord> = {}): DomainRecord {
  return {
    id: "d1",
    domain: "example.com",
    projectId: "p1",
    projectName: "My Project",
    status: "pending",
    sslStatus: "pending",
    dnsResolved: true,
    httpsReachable: false,
    lastError: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function mockHttpsRequest(reachable: boolean) {
  const handlers: Record<string, Function> = {};
  const request = {
    on: vi.fn((event: string, handler: Function) => {
      handlers[event] = handler;
    }),
    end: vi.fn(),
    destroy: vi.fn(),
  };

  mockHttps.request.mockImplementation((_opts: any, callback: any) => {
    if (reachable) {
      setTimeout(() => callback({ statusCode: 200, resume: vi.fn() }), 0);
    } else {
      setTimeout(() => handlers["error"]?.(new Error("ECONNREFUSED")), 0);
    }
    return request as any;
  });

  return request;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("waitForSsl", () => {
  it("updates domain to active when HTTPS is reachable", async () => {
    mockHttpsRequest(true);

    await sslMonitorWorker.waitForSsl(makeDomain());

    expect(mockDomainRepo.updateProvisioning).toHaveBeenCalledWith(
      "d1",
      expect.objectContaining({
        httpsReachable: true,
        sslStatus: "active",
        status: "active",
        lastError: null,
      }),
    );
  });

  it("retries when HTTPS is not reachable", async () => {
    // First two attempts fail, third succeeds
    let callCount = 0;
    mockHttps.request.mockImplementation((_opts: any, callback: any) => {
      const request = {
        on: vi.fn((event: string, handler: Function) => {
          if (event === "error") {
            callCount++;
            if (callCount <= 2) {
              setTimeout(() => handler(new Error("ECONNREFUSED")), 0);
            }
          }
        }),
        end: vi.fn(),
        destroy: vi.fn(),
      };

      if (callCount >= 2) {
        setTimeout(() => callback({ statusCode: 200, resume: vi.fn() }), 0);
      }

      return request as any;
    });

    await sslMonitorWorker.waitForSsl(makeDomain());

    expect(mockDomainRepo.updateProvisioning).toHaveBeenCalledWith(
      "d1",
      expect.objectContaining({ status: "active" }),
    );
  });

  it("marks domain as failed after max attempts", async () => {
    mockHttpsRequest(false);

    await sslMonitorWorker.waitForSsl(makeDomain());

    expect(mockDomainRepo.updateProvisioning).toHaveBeenCalledWith(
      "d1",
      expect.objectContaining({
        httpsReachable: false,
        sslStatus: "failed",
        status: "failed",
        lastError: "SSL provisioning timed out",
      }),
    );
  });
});
