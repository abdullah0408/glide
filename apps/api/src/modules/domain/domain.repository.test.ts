import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../database/query.js", () => ({
  query: vi.fn(),
}));

import { query } from "../../database/query.js";
import { domainRepository } from "./domain.repository.js";

const mockQuery = vi.mocked(query);

function makeDomainRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "domain_abc123",
    domain: "example.com",
    projectId: "p1",
    projectName: "My Project",
    status: "pending",
    sslStatus: "pending",
    dnsResolved: false,
    httpsReachable: false,
    lastError: null,
    createdAt: new Date("2025-01-01"),
    updatedAt: new Date("2025-01-01"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("create", () => {
  it("inserts a domain and returns the record", async () => {
    const row = makeDomainRow();
    mockQuery.mockResolvedValueOnce([row]);

    const result = await domainRepository.create("example.com", "p1");

    expect(result.id).toBe("domain_abc123");
    expect(result.domain).toBe("example.com");
    expect(result.projectId).toBe("p1");
    expect(result.status).toBe("pending");
  });

  it("creates a domain without a project", async () => {
    const row = makeDomainRow({ projectId: null, projectName: null });
    mockQuery.mockResolvedValueOnce([row]);

    const result = await domainRepository.create("example.com", null);

    expect(result.projectId).toBeNull();
  });
});

describe("findById", () => {
  it("returns a domain when found", async () => {
    mockQuery.mockResolvedValueOnce([makeDomainRow()]);

    const result = await domainRepository.findById("domain_abc123");

    expect(result).not.toBeNull();
    expect(result!.id).toBe("domain_abc123");
  });

  it("returns null when not found", async () => {
    mockQuery.mockResolvedValueOnce([]);

    const result = await domainRepository.findById("missing");

    expect(result).toBeNull();
  });
});

describe("findByDomain", () => {
  it("returns a domain when found", async () => {
    mockQuery.mockResolvedValueOnce([makeDomainRow()]);

    const result = await domainRepository.findByDomain("example.com");

    expect(result).not.toBeNull();
    expect(result!.domain).toBe("example.com");
  });

  it("returns null when not found", async () => {
    mockQuery.mockResolvedValueOnce([]);

    const result = await domainRepository.findByDomain("missing.com");

    expect(result).toBeNull();
  });
});

describe("findMany", () => {
  it("returns all domains", async () => {
    mockQuery.mockResolvedValueOnce([makeDomainRow(), makeDomainRow({ id: "d2" })]);

    const result = await domainRepository.findMany();

    expect(result.length).toBe(2);
  });

  it("returns empty array when no domains exist", async () => {
    mockQuery.mockResolvedValueOnce([]);

    const result = await domainRepository.findMany();

    expect(result).toEqual([]);
  });
});

describe("assignProject", () => {
  it("assigns a project to a domain", async () => {
    const row = makeDomainRow({ projectId: "p2" });
    mockQuery.mockResolvedValueOnce([row]);

    const result = await domainRepository.assignProject("domain_abc123", "p2");

    expect(result).not.toBeNull();
    expect(result!.projectId).toBe("p2");
  });

  it("unassigns a project when null is passed", async () => {
    const row = makeDomainRow({ projectId: null, projectName: null });
    mockQuery.mockResolvedValueOnce([row]);

    const result = await domainRepository.assignProject("domain_abc123", null);

    expect(result!.projectId).toBeNull();
  });

  it("returns null when domain not found", async () => {
    mockQuery.mockResolvedValueOnce([]);

    const result = await domainRepository.assignProject("missing", "p1");

    expect(result).toBeNull();
  });

  it("uses a custom executor when provided", async () => {
    const executor = vi.fn().mockResolvedValue([makeDomainRow()]);
    const row = makeDomainRow();

    const result = await domainRepository.assignProject("domain_abc123", "p1", executor);

    expect(executor).toHaveBeenCalled();
    expect(result).not.toBeNull();
  });
});

describe("delete", () => {
  it("deletes and returns the domain when found", async () => {
    const row = makeDomainRow();
    mockQuery.mockResolvedValueOnce([row]);

    const result = await domainRepository.delete("domain_abc123");

    expect(result).not.toBeNull();
    expect(result!.id).toBe("domain_abc123");
  });

  it("returns null when domain not found", async () => {
    mockQuery.mockResolvedValueOnce([]);

    const result = await domainRepository.delete("missing");

    expect(result).toBeNull();
  });

  it("uses a custom executor when provided", async () => {
    const executor = vi.fn().mockResolvedValue([makeDomainRow()]);

    const result = await domainRepository.delete("domain_abc123", executor);

    expect(executor).toHaveBeenCalled();
    expect(result).not.toBeNull();
  });
});

describe("resetProvisioning", () => {
  it("resets provisioning state and returns the domain", async () => {
    const row = makeDomainRow({ status: "pending", sslStatus: "pending" });
    mockQuery.mockResolvedValueOnce([row]);

    const result = await domainRepository.resetProvisioning("domain_abc123");

    expect(result).not.toBeNull();
    expect(result!.status).toBe("pending");
  });

  it("returns null when domain not found", async () => {
    mockQuery.mockResolvedValueOnce([]);

    const result = await domainRepository.resetProvisioning("missing");

    expect(result).toBeNull();
  });
});

describe("updateProvisioning", () => {
  it("updates provisioning fields and returns the domain", async () => {
    const row = makeDomainRow({ status: "active", sslStatus: "active" });
    mockQuery.mockResolvedValueOnce([row]);

    const result = await domainRepository.updateProvisioning("domain_abc123", {
      status: "active",
      sslStatus: "active",
    });

    expect(result.status).toBe("active");
    expect(result.sslStatus).toBe("active");
  });

  it("throws when domain not found", async () => {
    mockQuery.mockResolvedValueOnce([]);

    await expect(
      domainRepository.updateProvisioning("missing", { status: "active" }),
    ).rejects.toThrow("Domain not found: missing");
  });

  it("sends lastError flag as true when lastError is in the patch", async () => {
    const row = makeDomainRow({ lastError: "something failed" });
    mockQuery.mockResolvedValueOnce([row]);

    const result = await domainRepository.updateProvisioning("domain_abc123", {
      lastError: "something failed",
    });

    expect(result.lastError).toBe("something failed");
    expect(mockQuery).toHaveBeenCalledWith(
      expect.any(String),
      expect.arrayContaining([true]),
    );
  });

  it("sends lastError flag as false when lastError is not in the patch", async () => {
    const row = makeDomainRow();
    mockQuery.mockResolvedValueOnce([row]);

    await domainRepository.updateProvisioning("domain_abc123", {
      status: "pending",
    });

    expect(mockQuery).toHaveBeenCalledWith(
      expect.any(String),
      expect.arrayContaining([false]),
    );
  });
});
