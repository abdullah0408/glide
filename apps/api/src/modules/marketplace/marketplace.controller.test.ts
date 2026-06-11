import type { Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "../user/user.types.js";

vi.mock("./marketplace.service.js", () => ({
  marketplaceService: {
    list: vi.fn(),
    get: vi.fn(),
    install: vi.fn(),
  },
}));

import { marketplaceController } from "./marketplace.controller.js";
import { marketplaceService } from "./marketplace.service.js";

const service = vi.mocked(marketplaceService);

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
) {
  return {
    body: opts.body,
    params: opts.params ?? {},
    auth: "auth" in opts ? opts.auth : { user: makeUser() },
  } as any;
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
  return res as unknown as Response & { statusCode: number; body: any };
}

const next = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
});

describe("list", () => {
  it("returns all templates", async () => {
    const templates = [{ slug: "wordpress" }, { slug: "ghost" }];
    service.list.mockReturnValue(templates as any);
    const res = fakeRes();

    await marketplaceController.list(fakeReq(), res, next);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, data: templates });
  });

  it("forwards unexpected errors to next()", async () => {
    service.list.mockImplementation(() => {
      throw new Error("fail");
    });
    const res = fakeRes();

    await marketplaceController.list(fakeReq(), res, next);

    expect(next).toHaveBeenCalled();
  });
});

describe("get", () => {
  it("returns 400 when slug is missing", async () => {
    const res = fakeRes();

    await marketplaceController.get(fakeReq({ params: {} }), res, next);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: "slug is required" });
  });

  it("returns 404 when template not found", async () => {
    service.get.mockReturnValue(undefined);
    const res = fakeRes();

    await marketplaceController.get(
      fakeReq({ params: { slug: "missing" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: "Template not found" });
  });

  it("returns the template on success", async () => {
    const template = { slug: "wordpress", name: "WordPress" };
    service.get.mockReturnValue(template as any);
    const res = fakeRes();

    await marketplaceController.get(
      fakeReq({ params: { slug: "wordpress" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, data: template });
  });

  it("forwards unexpected errors to next()", async () => {
    service.get.mockImplementation(() => {
      throw new Error("fail");
    });
    const res = fakeRes();

    await marketplaceController.get(
      fakeReq({ params: { slug: "wordpress" } }),
      res,
      next,
    );

    expect(next).toHaveBeenCalled();
  });
});

describe("install", () => {
  const validBody = {
    templateSlug: "wordpress",
    name: "My Blog",
  };

  it("returns 401 when not authenticated", async () => {
    const res = fakeRes();

    await marketplaceController.install(
      fakeReq({ body: validBody, auth: null }),
      res,
      next,
    );

    expect(res.statusCode).toBe(401);
  });

  it("returns 400 for an invalid body", async () => {
    const res = fakeRes();

    await marketplaceController.install(
      fakeReq({ body: { templateSlug: "" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(400);
    expect(service.install).not.toHaveBeenCalled();
  });

  it("returns 404 when template not found", async () => {
    service.install.mockResolvedValue({ ok: false, reason: "template_not_found" });
    const res = fakeRes();

    await marketplaceController.install(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(404);
  });

  it("returns 409 when domain exists", async () => {
    service.install.mockResolvedValue({
      ok: false,
      reason: "domain_exists",
      message: "Project domain already exists",
    });
    const res = fakeRes();

    await marketplaceController.install(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({ error: "Project domain already exists" });
  });

  it("returns 400 for validation errors", async () => {
    service.install.mockResolvedValue({
      ok: false,
      reason: "validation",
      message: "Missing required env var",
    });
    const res = fakeRes();

    await marketplaceController.install(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: "Missing required env var" });
  });

  it("returns 201 with the project on success", async () => {
    const project = { id: "p1", name: "My Blog" };
    service.install.mockResolvedValue({ ok: true, project: project as any });
    const res = fakeRes();

    await marketplaceController.install(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({ success: true, data: project });
  });

  it("forwards unexpected errors to next()", async () => {
    const error = new Error("db down");
    service.install.mockRejectedValue(error);
    const res = fakeRes();

    await marketplaceController.install(fakeReq({ body: validBody }), res, next);

    expect(next).toHaveBeenCalledWith(error);
  });
});
