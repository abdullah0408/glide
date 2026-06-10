import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../config/logger.js", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("../email/email.dispatcher.js", () => ({
  emailDispatcher: {
    dispatch: vi.fn(),
  },
}));

vi.mock("./caddy.service.js", () => ({
  caddyService: {
    applyDomain: vi.fn(),
  },
}));

vi.mock("./dns.service.js", () => ({
  dnsService: {
    verifyDomain: vi.fn(),
  },
}));

vi.mock("./domain.repository.js", () => ({
  domainRepository: {
    updateProvisioning: vi.fn(),
    findById: vi.fn(),
  },
}));

vi.mock("./ssl-monitor.worker.js", () => ({
  sslMonitorWorker: {
    waitForSsl: vi.fn(),
  },
}));

import { emailDispatcher } from "../email/email.dispatcher.js";
import { caddyService } from "./caddy.service.js";
import { dnsService } from "./dns.service.js";
import { domainProvisioningWorker } from "./domain-provisioning.worker.js";
import { domainRepository } from "./domain.repository.js";
import { sslMonitorWorker } from "./ssl-monitor.worker.js";
import type { DomainRecord } from "./domain.types.js";
import type { User } from "../user/user.types.js";

const mockDomainRepo = vi.mocked(domainRepository);
const mockDns = vi.mocked(dnsService);
const mockCaddy = vi.mocked(caddyService);
const mockSsl = vi.mocked(sslMonitorWorker);
const mockEmail = vi.mocked(emailDispatcher);

function makeDomain(overrides: Partial<DomainRecord> = {}): DomainRecord {
  return {
    id: "d1",
    domain: "example.com",
    projectId: "p1",
    projectName: "My Project",
    status: "pending",
    sslStatus: "pending",
    dnsResolved: false,
    httpsReachable: false,
    lastError: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeUser(): User {
  return {
    id: "u1",
    name: "Test",
    email: "t@test.com",
    avatar: null,
    role: "admin",
    permissions: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("provision", () => {
  it("sets validating_dns status and verifies DNS", async () => {
    mockDns.verifyDomain.mockResolvedValue({
      verified: true,
      expectedIp: "1.2.3.4",
      aRecords: ["1.2.3.4"],
      cnameRecords: [],
    });
    mockDomainRepo.findById.mockResolvedValue(makeDomain({ status: "active", sslStatus: "active" }));

    await domainProvisioningWorker.provision(makeDomain(), makeUser());

    expect(mockDomainRepo.updateProvisioning).toHaveBeenCalledWith(
      "d1",
      expect.objectContaining({ status: "validating_dns" }),
    );
    expect(mockDns.verifyDomain).toHaveBeenCalledWith("example.com");
  });

  it("fails when DNS is not verified", async () => {
    mockDns.verifyDomain.mockResolvedValue({
      verified: false,
      expectedIp: "1.2.3.4",
      aRecords: ["5.6.7.8"],
      cnameRecords: [],
    });

    await domainProvisioningWorker.provision(makeDomain(), makeUser());

    expect(mockDomainRepo.updateProvisioning).toHaveBeenCalledWith(
      "d1",
      expect.objectContaining({
        status: "domain_not_found",
        dnsResolved: false,
      }),
    );
    expect(mockEmail.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "domain.failed" }),
    );
    expect(mockCaddy.applyDomain).not.toHaveBeenCalled();
  });

  it("applies caddy domain and waits for SSL when DNS is verified", async () => {
    mockDns.verifyDomain.mockResolvedValue({
      verified: true,
      expectedIp: "1.2.3.4",
      aRecords: ["1.2.3.4"],
      cnameRecords: [],
    });
    mockDomainRepo.findById.mockResolvedValue(makeDomain({ status: "active", sslStatus: "active" }));

    await domainProvisioningWorker.provision(makeDomain(), makeUser());

    expect(mockCaddy.applyDomain).toHaveBeenCalledWith("example.com");
    expect(mockSsl.waitForSsl).toHaveBeenCalled();
  });

  it("dispatches domain.activated email when final status is active", async () => {
    mockDns.verifyDomain.mockResolvedValue({
      verified: true,
      expectedIp: "1.2.3.4",
      aRecords: ["1.2.3.4"],
      cnameRecords: [],
    });
    mockDomainRepo.findById.mockResolvedValue(makeDomain({ status: "active", sslStatus: "active" }));

    await domainProvisioningWorker.provision(makeDomain(), makeUser());

    expect(mockEmail.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "domain.activated" }),
    );
  });

  it("dispatches domain.failed email when final status is failed", async () => {
    mockDns.verifyDomain.mockResolvedValue({
      verified: true,
      expectedIp: "1.2.3.4",
      aRecords: ["1.2.3.4"],
      cnameRecords: [],
    });
    mockDomainRepo.findById.mockResolvedValue(
      makeDomain({ status: "failed", lastError: "SSL timeout" }),
    );

    await domainProvisioningWorker.provision(makeDomain(), makeUser());

    expect(mockEmail.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "domain.failed" }),
    );
  });

  it("does not dispatch email when final domain is not found", async () => {
    mockDns.verifyDomain.mockResolvedValue({
      verified: true,
      expectedIp: "1.2.3.4",
      aRecords: ["1.2.3.4"],
      cnameRecords: [],
    });
    mockDomainRepo.findById.mockResolvedValueOnce(makeDomain({ status: "active", sslStatus: "active" })); // after caddy
    mockDomainRepo.findById.mockResolvedValueOnce(null); // final

    await domainProvisioningWorker.provision(makeDomain(), makeUser());

    // No domain.activated or domain.failed dispatched
    expect(mockEmail.dispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "domain.activated" }),
    );
  });

  it("throws when domain disappears during provisioning", async () => {
    mockDns.verifyDomain.mockResolvedValue({
      verified: true,
      expectedIp: "1.2.3.4",
      aRecords: ["1.2.3.4"],
      cnameRecords: [],
    });
    mockDomainRepo.findById.mockResolvedValue(null);

    await expect(
      domainProvisioningWorker.provision(makeDomain(), makeUser()),
    ).rejects.toThrow("Domain disappeared during provisioning");
  });
});

describe("start", () => {
  it("catches unhandled errors and updates provisioning to failed", async () => {
    mockDns.verifyDomain.mockRejectedValue(new Error("unexpected"));

    domainProvisioningWorker.start(makeDomain(), makeUser());

    // Wait for the async catch handler
    await new Promise((r) => setTimeout(r, 10));

    expect(mockDomainRepo.updateProvisioning).toHaveBeenCalledWith(
      "d1",
      expect.objectContaining({ status: "failed", lastError: "unexpected" }),
    );
    expect(mockEmail.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "domain.failed" }),
    );
  });
});
