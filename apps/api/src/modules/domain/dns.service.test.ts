import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:dns/promises", () => ({
  default: {
    resolve4: vi.fn(),
    resolveCname: vi.fn(),
  },
}));

vi.mock("./public-ip.service.js", () => ({
  publicIpService: {
    getServerPublicIp: vi.fn().mockResolvedValue("1.2.3.4"),
  },
}));

vi.mock("../../config/env.js", () => ({
  env: {
    dnsTimeoutMs: 5000,
  },
}));

vi.mock("../../config/logger.js", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

import dns from "node:dns/promises";
import { dnsService } from "./dns.service.js";

const mockDns = vi.mocked(dns);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("verifyDomain", () => {
  it("returns verified when A record matches expected IP", async () => {
    mockDns.resolve4.mockResolvedValue(["1.2.3.4"]);
    mockDns.resolveCname.mockResolvedValue([]);

    const result = await dnsService.verifyDomain("example.com");

    expect(result.verified).toBe(true);
    expect(result.expectedIp).toBe("1.2.3.4");
    expect(result.aRecords).toEqual(["1.2.3.4"]);
    expect(result.cnameRecords).toEqual([]);
  });

  it("returns not verified when A record does not match", async () => {
    mockDns.resolve4.mockResolvedValue(["5.6.7.8"]);
    mockDns.resolveCname.mockResolvedValue([]);

    const result = await dnsService.verifyDomain("example.com");

    expect(result.verified).toBe(false);
    expect(result.aRecords).toEqual(["5.6.7.8"]);
  });

  it("returns empty A records when DNS lookup fails", async () => {
    mockDns.resolve4.mockRejectedValue(new Error("ENOTFOUND"));
    mockDns.resolveCname.mockRejectedValue(new Error("ENOTFOUND"));

    const result = await dnsService.verifyDomain("example.com");

    expect(result.verified).toBe(false);
    expect(result.aRecords).toEqual([]);
    expect(result.cnameRecords).toEqual([]);
  });

  it("returns CNAME records when available", async () => {
    mockDns.resolve4.mockRejectedValue(new Error("no A"));
    mockDns.resolveCname.mockResolvedValue(["proxy.example.com"]);

    const result = await dnsService.verifyDomain("example.com");

    expect(result.cnameRecords).toEqual(["proxy.example.com"]);
    expect(result.verified).toBe(false);
  });
});
