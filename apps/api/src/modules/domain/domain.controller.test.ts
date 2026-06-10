import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "../user/user.types.js";

vi.mock("./domain.service.js", () => ({
  domainService: {
    createDomain: vi.fn(),
    getDomains: vi.fn(),
    getDnsInstructions: vi.fn(),
    getDomainStatus: vi.fn(),
    updateDomain: vi.fn(),
    retryProvisioning: vi.fn(),
    deleteDomain: vi.fn(),
  },
}));

import { domainController } from "./domain.controller.js";
import { domainService } from "./domain.service.js";

const service = vi.mocked(domainService);

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: "u1",
    name: "Test",
    email: "t@test.com",
    avatar: null,
    role: "admin",
    permissions: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function fakeReq(
  opts: {
    body?: unknown;
    params?: Record<string, string>;
    auth?: { user: User } | null;
  } = {},
): Request {
  return {
    body: opts.body,
    params: opts.params ?? {},
    auth: "auth" in opts ? opts.auth : { user: makeUser() },
  } as unknown as Request;
}

function fakeRes() {
  const res: Record<string, unknown> = {};
  res.statusCode = 200;
  res.body = undefined;
  res.status = vi.fn((code: number) => {
    res.statusCode = code;
    return res;
  });
  res.json = vi.fn((payload: unknown) => {
    res.body = payload;
    return res;
  });
  return res as unknown as Response & {
    statusCode: number;
    body: any;
  };
}

const next = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
});

describe("create", () => {
  const validBody = { domain: "example.com" };

  it("returns 401 when not authenticated", async () => {
    const res = fakeRes();

    await domainController.create(fakeReq({ body: validBody, auth: null }), res, next);

    expect(res.statusCode).toBe(401);
    expect(service.createDomain).not.toHaveBeenCalled();
  });

  it("returns 400 for an invalid body", async () => {
    const res = fakeRes();

    await domainController.create(fakeReq({ body: { domain: "" } }), res, next);

    expect(res.statusCode).toBe(400);
    expect(service.createDomain).not.toHaveBeenCalled();
  });

  it("returns 404 when project not found", async () => {
    service.createDomain.mockResolvedValue({ ok: false, reason: "project_not_found" });
    const res = fakeRes();

    await domainController.create(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: "Project not found" });
  });

  it("returns 409 when domain already exists", async () => {
    service.createDomain.mockResolvedValue({ ok: false, reason: "domain_exists" });
    const res = fakeRes();

    await domainController.create(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({ error: "Domain already exists" });
  });

  it("returns 201 with the created domain on success", async () => {
    const domain = { id: "d1", domain: "example.com" };
    service.createDomain.mockResolvedValue({ ok: true, domain: domain as any });
    const res = fakeRes();

    await domainController.create(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({ success: true, data: domain });
  });

  it("forwards unexpected errors to next()", async () => {
    const error = new Error("db down");
    service.createDomain.mockRejectedValue(error);
    const res = fakeRes();

    await domainController.create(fakeReq({ body: validBody }), res, next);

    expect(next).toHaveBeenCalledWith(error);
  });
});

describe("getAll", () => {
  it("returns all domains", async () => {
    const domains = [{ id: "d1" }, { id: "d2" }];
    service.getDomains.mockResolvedValue(domains as any);
    const res = fakeRes();

    await domainController.getAll(fakeReq(), res, next);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, data: domains });
  });

  it("forwards unexpected errors to next()", async () => {
    const error = new Error("db down");
    service.getDomains.mockRejectedValue(error);
    const res = fakeRes();

    await domainController.getAll(fakeReq(), res, next);

    expect(next).toHaveBeenCalledWith(error);
  });
});

describe("getDnsInstructions", () => {
  it("returns 400 when id is missing", async () => {
    const res = fakeRes();

    await domainController.getDnsInstructions(fakeReq({ params: {} }), res, next);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: "id is required" });
  });

  it("returns 404 when domain not found", async () => {
    service.getDnsInstructions.mockResolvedValue(null);
    const res = fakeRes();

    await domainController.getDnsInstructions(
      fakeReq({ params: { id: "d1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: "Domain not found" });
  });

  it("returns DNS instructions on success", async () => {
    const instructions = { domain: "example.com", expectedIp: "1.2.3.4" };
    service.getDnsInstructions.mockResolvedValue(instructions as any);
    const res = fakeRes();

    await domainController.getDnsInstructions(
      fakeReq({ params: { id: "d1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, data: instructions });
  });

  it("forwards unexpected errors to next()", async () => {
    const error = new Error("db down");
    service.getDnsInstructions.mockRejectedValue(error);
    const res = fakeRes();

    await domainController.getDnsInstructions(
      fakeReq({ params: { id: "d1" } }),
      res,
      next,
    );

    expect(next).toHaveBeenCalledWith(error);
  });
});

describe("getStatus", () => {
  it("returns 400 when id is missing", async () => {
    const res = fakeRes();

    await domainController.getStatus(fakeReq({ params: {} }), res, next);

    expect(res.statusCode).toBe(400);
  });

  it("returns 404 when domain not found", async () => {
    service.getDomainStatus.mockResolvedValue(null);
    const res = fakeRes();

    await domainController.getStatus(
      fakeReq({ params: { id: "d1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
  });

  it("returns domain status on success", async () => {
    const domain = { id: "d1", status: "active" };
    service.getDomainStatus.mockResolvedValue(domain as any);
    const res = fakeRes();

    await domainController.getStatus(
      fakeReq({ params: { id: "d1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, data: domain });
  });

  it("forwards unexpected errors to next()", async () => {
    const error = new Error("db down");
    service.getDomainStatus.mockRejectedValue(error);
    const res = fakeRes();

    await domainController.getStatus(
      fakeReq({ params: { id: "d1" } }),
      res,
      next,
    );

    expect(next).toHaveBeenCalledWith(error);
  });
});

describe("update", () => {
  const validBody = { projectId: "p1" };

  it("returns 401 when not authenticated", async () => {
    const res = fakeRes();

    await domainController.update(
      fakeReq({ params: { id: "d1" }, body: validBody, auth: null }),
      res,
      next,
    );

    expect(res.statusCode).toBe(401);
  });

  it("returns 400 when id is missing", async () => {
    const res = fakeRes();

    await domainController.update(
      fakeReq({ params: {}, body: validBody }),
      res,
      next,
    );

    expect(res.statusCode).toBe(400);
  });

  it("returns 400 for an invalid body", async () => {
    const res = fakeRes();

    await domainController.update(
      fakeReq({ params: { id: "d1" }, body: { projectId: 123 } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(400);
    expect(service.updateDomain).not.toHaveBeenCalled();
  });

  it("returns 409 when domain already exists", async () => {
    service.updateDomain.mockResolvedValue({ ok: false, reason: "domain_exists" });
    const res = fakeRes();

    await domainController.update(
      fakeReq({ params: { id: "d1" }, body: validBody }),
      res,
      next,
    );

    expect(res.statusCode).toBe(409);
  });

  it("returns 502 when routing sync fails", async () => {
    service.updateDomain.mockResolvedValue({ ok: false, reason: "routing_sync_failed" });
    const res = fakeRes();

    await domainController.update(
      fakeReq({ params: { id: "d1" }, body: validBody }),
      res,
      next,
    );

    expect(res.statusCode).toBe(502);
  });

  it("returns 404 when domain not found", async () => {
    service.updateDomain.mockResolvedValue({ ok: false, reason: "domain_not_found" });
    const res = fakeRes();

    await domainController.update(
      fakeReq({ params: { id: "d1" }, body: validBody }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
  });

  it("returns 404 when project not found", async () => {
    service.updateDomain.mockResolvedValue({ ok: false, reason: "project_not_found" });
    const res = fakeRes();

    await domainController.update(
      fakeReq({ params: { id: "d1" }, body: validBody }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: "Project not found" });
  });

  it("returns updated domain on success", async () => {
    const domain = { id: "d1", domain: "example.com" };
    service.updateDomain.mockResolvedValue({ ok: true, domain: domain as any });
    const res = fakeRes();

    await domainController.update(
      fakeReq({ params: { id: "d1" }, body: validBody }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, data: domain });
  });

  it("forwards unexpected errors to next()", async () => {
    const error = new Error("db down");
    service.updateDomain.mockRejectedValue(error);
    const res = fakeRes();

    await domainController.update(
      fakeReq({ params: { id: "d1" }, body: validBody }),
      res,
      next,
    );

    expect(next).toHaveBeenCalledWith(error);
  });
});

describe("retry", () => {
  it("returns 401 when not authenticated", async () => {
    const res = fakeRes();

    await domainController.retry(
      fakeReq({ params: { id: "d1" }, auth: null }),
      res,
      next,
    );

    expect(res.statusCode).toBe(401);
  });

  it("returns 400 when id is missing", async () => {
    const res = fakeRes();

    await domainController.retry(fakeReq({ params: {} }), res, next);

    expect(res.statusCode).toBe(400);
  });

  it("returns 404 when domain not found", async () => {
    service.retryProvisioning.mockResolvedValue(null);
    const res = fakeRes();

    await domainController.retry(
      fakeReq({ params: { id: "d1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
  });

  it("returns domain on success", async () => {
    const domain = { id: "d1", status: "pending" };
    service.retryProvisioning.mockResolvedValue(domain as any);
    const res = fakeRes();

    await domainController.retry(
      fakeReq({ params: { id: "d1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, data: domain });
  });

  it("forwards unexpected errors to next()", async () => {
    const error = new Error("db down");
    service.retryProvisioning.mockRejectedValue(error);
    const res = fakeRes();

    await domainController.retry(
      fakeReq({ params: { id: "d1" } }),
      res,
      next,
    );

    expect(next).toHaveBeenCalledWith(error);
  });
});

describe("remove", () => {
  it("returns 401 when not authenticated", async () => {
    const res = fakeRes();

    await domainController.remove(
      fakeReq({ params: { id: "d1" }, auth: null }),
      res,
      next,
    );

    expect(res.statusCode).toBe(401);
  });

  it("returns 400 when id is missing", async () => {
    const res = fakeRes();

    await domainController.remove(fakeReq({ params: {} }), res, next);

    expect(res.statusCode).toBe(400);
  });

  it("returns 502 when route delete fails", async () => {
    service.deleteDomain.mockResolvedValue({ ok: false, reason: "route_delete_failed" });
    const res = fakeRes();

    await domainController.remove(
      fakeReq({ params: { id: "d1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(502);
    expect(res.body).toEqual({
      error: "Domain route could not be removed, so the domain was not deleted",
    });
  });

  it("returns 404 when domain not found", async () => {
    service.deleteDomain.mockResolvedValue({ ok: false, reason: "domain_not_found" });
    const res = fakeRes();

    await domainController.remove(
      fakeReq({ params: { id: "d1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
  });

  it("returns deleted domain on success", async () => {
    const domain = { id: "d1", domain: "example.com" };
    service.deleteDomain.mockResolvedValue({ ok: true, domain: domain as any });
    const res = fakeRes();

    await domainController.remove(
      fakeReq({ params: { id: "d1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, data: domain });
  });

  it("forwards unexpected errors to next()", async () => {
    const error = new Error("db down");
    service.deleteDomain.mockRejectedValue(error);
    const res = fakeRes();

    await domainController.remove(
      fakeReq({ params: { id: "d1" } }),
      res,
      next,
    );

    expect(next).toHaveBeenCalledWith(error);
  });
});
