import type { Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./server-node.service.js", () => ({
  serverNodeService: {
    list: vi.fn(),
    get: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    register: vi.fn(),
    testConnection: vi.fn(),
    createRegistrationToken: vi.fn(),
  },
}));

vi.mock("node:fs/promises", () => ({
  default: {
    readFile: vi.fn().mockResolvedValue("#!/bin/bash\necho hello"),
  },
}));

import { serverNodeController } from "./server-node.controller.js";
import { serverNodeService } from "./server-node.service.js";

const service = vi.mocked(serverNodeService);

function fakeReq(
  opts: {
    body?: unknown;
    params?: Record<string, string>;
    headers?: Record<string, string>;
    protocol?: string;
  } = {},
) {
  const headers = opts.headers ?? {};
  return {
    body: opts.body,
    params: opts.params ?? {},
    protocol: opts.protocol ?? "https",
    get: (name: string) => headers[name.toLowerCase()],
    header: (name: string) => headers[name.toLowerCase()],
    socket: { localPort: 3000 },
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
  res.type = vi.fn(() => res);
  res.send = vi.fn(() => res);
  return res as unknown as Response & { statusCode: number; body: any };
}

const next = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
});

describe("list", () => {
  it("returns all server nodes", async () => {
    service.list.mockResolvedValue([{ id: "s1" }] as any);
    const res = fakeRes();

    await serverNodeController.list(fakeReq(), res, next);

    expect(res.statusCode).toBe(200);
  });

  it("forwards errors to next()", async () => {
    service.list.mockRejectedValue(new Error("fail"));
    const res = fakeRes();

    await serverNodeController.list(fakeReq(), res, next);

    expect(next).toHaveBeenCalled();
  });
});

describe("register", () => {
  const validBody = {
    token: "abc123",
    name: "Node 1",
    workerUrl: "https://worker.example.com",
    routingHost: "10.0.0.1",
    capabilities: ["build", "deploy"],
  };

  it("returns 400 for invalid body", async () => {
    const res = fakeRes();

    await serverNodeController.register(fakeReq({ body: {} }), res, next);

    expect(res.statusCode).toBe(400);
  });

  it("returns 401 for invalid token", async () => {
    service.register.mockResolvedValue({ ok: false });
    const res = fakeRes();

    await serverNodeController.register(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(401);
  });

  it("returns 201 with node secrets on success", async () => {
    service.register.mockResolvedValue({
      ok: true,
      node: { id: "s1" },
      workerId: "w1",
      workerSigningSecret: "secret",
      workerApiToken: "token",
    } as any);
    const res = fakeRes();

    await serverNodeController.register(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(201);
  });
});

describe("remove", () => {
  it("returns 400 when id is missing", async () => {
    const res = fakeRes();

    await serverNodeController.remove(fakeReq({ params: {} }), res, next);

    expect(res.statusCode).toBe(400);
  });

  it("returns 404 when not found", async () => {
    service.delete.mockResolvedValue(null);
    const res = fakeRes();

    await serverNodeController.remove(
      fakeReq({ params: { id: "s1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
  });

  it("returns deleted node on success", async () => {
    service.delete.mockResolvedValue({ id: "s1" } as any);
    const res = fakeRes();

    await serverNodeController.remove(
      fakeReq({ params: { id: "s1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
  });
});

describe("test", () => {
  it("returns 400 when id is missing", async () => {
    const res = fakeRes();

    await serverNodeController.test(fakeReq({ params: {} }), res, next);

    expect(res.statusCode).toBe(400);
  });

  it("returns 404 when not found", async () => {
    service.testConnection.mockResolvedValue(null);
    const res = fakeRes();

    await serverNodeController.test(
      fakeReq({ params: { id: "s1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
  });

  it("returns test result on success", async () => {
    service.testConnection.mockResolvedValue({ ok: true } as any);
    const res = fakeRes();

    await serverNodeController.test(
      fakeReq({ params: { id: "s1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
  });
});

describe("update", () => {
  it("returns 400 when id is missing", async () => {
    const res = fakeRes();

    await serverNodeController.update(fakeReq({ params: {} }), res, next);

    expect(res.statusCode).toBe(400);
  });

  it("returns 400 for invalid body", async () => {
    const res = fakeRes();

    await serverNodeController.update(
      fakeReq({ params: { id: "s1" }, body: {} }),
      res,
      next,
    );

    expect(res.statusCode).toBe(400);
  });

  it("returns 404 when not found", async () => {
    service.update.mockResolvedValue(null);
    const res = fakeRes();

    await serverNodeController.update(
      fakeReq({ params: { id: "s1" }, body: { name: "New" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
  });

  it("returns updated node on success", async () => {
    service.update.mockResolvedValue({ id: "s1", name: "New" } as any);
    const res = fakeRes();

    await serverNodeController.update(
      fakeReq({ params: { id: "s1" }, body: { name: "New" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
  });
});

describe("createRegistrationToken", () => {
  it("uses apiUrl from body when provided", async () => {
    service.createRegistrationToken.mockResolvedValue({ token: "abc" } as any);
    const res = fakeRes();

    await serverNodeController.createRegistrationToken(
      fakeReq({ body: { apiUrl: "https://api.example.com" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(201);
    expect(service.createRegistrationToken).toHaveBeenCalledWith(
      expect.objectContaining({ apiUrl: "https://api.example.com" }),
    );
  });

  it("falls back to request origin when apiUrl not provided", async () => {
    service.createRegistrationToken.mockResolvedValue({ token: "abc" } as any);
    const res = fakeRes();

    await serverNodeController.createRegistrationToken(
      fakeReq({ headers: { host: "api.example.com" } }),
      res,
      next,
    );

    expect(service.createRegistrationToken).toHaveBeenCalledWith(
      expect.objectContaining({ apiUrl: "https://api.example.com" }),
    );
  });

  it("forwards errors to next()", async () => {
    service.createRegistrationToken.mockRejectedValue(new Error("fail"));
    const res = fakeRes();

    await serverNodeController.createRegistrationToken(fakeReq(), res, next);

    expect(next).toHaveBeenCalled();
  });
});
