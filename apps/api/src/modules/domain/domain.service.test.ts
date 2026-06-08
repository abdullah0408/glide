import { beforeEach, describe, expect, it, vi } from "vitest";
import { withTransaction } from "../../database/query.js";
import { emailDispatcher } from "../email/email.dispatcher.js";
import { projectRepository } from "../project/project.repository.js";
import { caddyService } from "./caddy.service.js";
import { domainProvisioningWorker } from "./domain-provisioning.worker.js";
import { domainRepository } from "./domain.repository.js";
import { domainService } from "./domain.service.js";
import { publicIpService } from "./public-ip.service.js";
import type { User } from "../user/user.types.js";
import type { DomainRecord } from "./domain.types.js";

vi.mock("../../database/query.js", () => ({
  withTransaction: vi.fn(async (cb) => await cb({})),
}));
vi.mock("../email/email.dispatcher.js");
vi.mock("../project/project.repository.js");
vi.mock("./caddy.service.js");
vi.mock("./domain-provisioning.worker.js", () => ({
  domainProvisioningWorker: { start: vi.fn() },
}));
vi.mock("./domain.repository.js");
vi.mock("./public-ip.service.js");
vi.mock("../../config/logger.js", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const mockActor: User = {
  id: "actor-id",
  name: "Actor",
  avatar: "",
  email: "actor@example.com",
  role: "user",
  permissions: [],
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockDomainRecord: DomainRecord = {
  id: "domain-1",
  domain: "example.com",
  projectId: null,
  projectName: null,
  status: "pending",
  sslStatus: "pending",
  dnsResolved: false,
  httpsReachable: false,
  lastError: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("Domain Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("createDomain", () => {
    it("should return domain_exists if domain already exists", async () => {
      vi.mocked(domainRepository.findByDomain).mockResolvedValue(mockDomainRecord);
      
      const result = await domainService.createDomain({ domain: "example.com" }, mockActor);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe("domain_exists");
    });

    it("should create domain and start provisioning", async () => {
      vi.mocked(domainRepository.findByDomain).mockResolvedValue(null);
      vi.mocked(domainRepository.create).mockResolvedValue(mockDomainRecord);

      const result = await domainService.createDomain({ domain: "example.com" }, mockActor);
      
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.domain.domain).toBe("example.com");
      }
      expect(domainProvisioningWorker.start).toHaveBeenCalledWith(mockDomainRecord, mockActor);
      expect(emailDispatcher.dispatch).toHaveBeenCalled();
    });

    it("should catch unique violation and return domain_exists", async () => {
      vi.mocked(domainRepository.findByDomain).mockResolvedValue(null);
      vi.mocked(domainRepository.create).mockRejectedValue({ code: "23505" });

      const result = await domainService.createDomain({ domain: "example.com" }, mockActor);
      
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe("domain_exists");
    });
  });

  describe("getDnsInstructions", () => {
    it("should return null if domain not found", async () => {
      vi.mocked(domainRepository.findById).mockResolvedValue(null);
      const result = await domainService.getDnsInstructions("domain-1");
      expect(result).toBeNull();
    });

    it("should return dns instructions", async () => {
      vi.mocked(domainRepository.findById).mockResolvedValue(mockDomainRecord);
      vi.mocked(publicIpService.getServerPublicIp).mockResolvedValue("1.2.3.4");

      const result = await domainService.getDnsInstructions("domain-1");
      expect(result).not.toBeNull();
      expect(result?.expectedIp).toBe("1.2.3.4");
      expect(result?.records[0].value).toBe("1.2.3.4");
    });
  });

  describe("updateDomain", () => {
    it("should return project_not_found if projectId is provided but invalid", async () => {
      vi.mocked(projectRepository.findProjectById).mockResolvedValue(null);
      
      const result = await domainService.updateDomain("domain-1", { projectId: "invalid" });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe("project_not_found");
    });

    it("should remove caddy domain if projectId is null", async () => {
      vi.mocked(domainRepository.assignProject).mockResolvedValue({ ...mockDomainRecord, projectId: null });
      
      const result = await domainService.updateDomain("domain-1", { projectId: null });
      expect(result.ok).toBe(true);
      expect(caddyService.removeDomain).toHaveBeenCalledWith("example.com");
    });

    it("should apply caddy proxy if assigning to project with active deployment", async () => {
      vi.mocked(projectRepository.findProjectById).mockResolvedValue({ id: "proj-1" } as any);
      vi.mocked(domainRepository.assignProject).mockResolvedValue({ ...mockDomainRecord, projectId: "proj-1" });
      vi.mocked(projectRepository.findLatestRunningDeployment).mockResolvedValue({
        runtimeHost: "10.0.0.1",
        runtimePort: 3000
      } as any);

      const result = await domainService.updateDomain("domain-1", { projectId: "proj-1" });
      expect(result.ok).toBe(true);
      expect(caddyService.applyReverseProxy).toHaveBeenCalledWith("example.com", "10.0.0.1:3000", "proj-1");
    });

    it("should return routing_sync_failed if caddy throws error", async () => {
      vi.mocked(projectRepository.findProjectById).mockResolvedValue({ id: "proj-1" } as any);
      vi.mocked(domainRepository.assignProject).mockResolvedValue({ ...mockDomainRecord, projectId: "proj-1" });
      vi.mocked(projectRepository.findLatestRunningDeployment).mockResolvedValue({
        runtimeHost: "10.0.0.1",
        runtimePort: 3000
      } as any);
      vi.mocked(caddyService.applyReverseProxy).mockRejectedValue(new Error("Caddy error"));

      const result = await domainService.updateDomain("domain-1", { projectId: "proj-1" });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe("routing_sync_failed");
    });
  });

  describe("deleteDomain", () => {
    it("should return domain_not_found if not exists", async () => {
      vi.mocked(domainRepository.delete).mockResolvedValue(null);
      const result = await domainService.deleteDomain("domain-1", mockActor);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe("domain_not_found");
    });

    it("should delete domain and remove from caddy", async () => {
      vi.mocked(domainRepository.delete).mockResolvedValue(mockDomainRecord);
      
      const result = await domainService.deleteDomain("domain-1", mockActor);
      expect(result.ok).toBe(true);
      expect(caddyService.removeDomain).toHaveBeenCalledWith("example.com");
      expect(emailDispatcher.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: "domain.deleted" })
      );
    });

    it("should return route_delete_failed if caddy remove fails", async () => {
      vi.mocked(domainRepository.delete).mockResolvedValue(mockDomainRecord);
      vi.mocked(caddyService.removeDomain).mockRejectedValue(new Error("caddy err"));

      const result = await domainService.deleteDomain("domain-1", mockActor);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe("route_delete_failed");
    });
  });

  describe("retryProvisioning", () => {
    it("should reset provisioning and start worker", async () => {
      vi.mocked(domainRepository.resetProvisioning).mockResolvedValue(mockDomainRecord);
      
      const result = await domainService.retryProvisioning("domain-1", mockActor);
      expect(result).not.toBeNull();
      expect(domainProvisioningWorker.start).toHaveBeenCalledWith(mockDomainRecord, mockActor);
    });

    it("should return null if domain not found", async () => {
      vi.mocked(domainRepository.resetProvisioning).mockResolvedValue(null);
      const result = await domainService.retryProvisioning("invalid", mockActor);
      expect(result).toBeNull();
    });
  });
});
