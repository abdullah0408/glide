import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "./user.types.js";

vi.mock("./user.service.js", () => ({
  userService: {
    createUser: vi.fn(),
    getUserById: vi.fn(),
    getUsers: vi.fn(),
    updateUser: vi.fn(),
    deleteUser: vi.fn(),
  },
}));

import { userController } from "./user.controller.js";
import { userService } from "./user.service.js";

const service = vi.mocked(userService);

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: "u1",
    name: "Test",
    email: "t@test.com",
    avatar: null,
    role: "user",
    permissions: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function fakeReq(
  opts: {
    body?: unknown;
    headers?: Record<string, string>;
    params?: Record<string, string>;
    auth?: { user: User } | null;
  } = {},
): Request {
  const headers = opts.headers ?? {};
  return {
    body: opts.body,
    headers,
    params: opts.params ?? {},
    auth: "auth" in opts ? opts.auth : { user: makeUser() },
    ip: "10.0.0.1",
    socket: { remoteAddress: "10.0.0.1" },
    secure: false,
    get: (name: string) => headers[name.toLowerCase()],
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
  const validBody = {
    name: "New User",
    email: "new@example.com",
    password: "StrongPassword123!@",
    permissions: [],
  };

  it("returns 401 when not authenticated", async () => {
    const req = fakeReq({ body: validBody, auth: null });
    const res = fakeRes();

    await userController.create(req, res, next);

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: "Authentication required" });
    expect(service.createUser).not.toHaveBeenCalled();
  });

  it("returns 400 for an invalid body", async () => {
    const res = fakeRes();

    await userController.create(fakeReq({ body: { email: "bad" } }), res, next);

    expect(res.statusCode).toBe(400);
    expect(service.createUser).not.toHaveBeenCalled();
  });

  it("returns 409 when user already exists", async () => {
    service.createUser.mockResolvedValue({ ok: false, reason: "user_exists" });
    const res = fakeRes();

    await userController.create(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({ error: "User already exists" });
  });

  it("returns 403 when forbidden", async () => {
    service.createUser.mockResolvedValue({ ok: false, reason: "forbidden" });
    const res = fakeRes();

    await userController.create(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ error: "Permission denied" });
  });

  it("returns 403 on permission escalation", async () => {
    service.createUser.mockResolvedValue({ ok: false, reason: "escalation" });
    const res = fakeRes();

    await userController.create(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ error: "You cannot assign permissions you do not have" });
  });

  it("returns 400 for unknown error reason", async () => {
    service.createUser.mockResolvedValue({ ok: false, reason: "unknown" as any });
    const res = fakeRes();

    await userController.create(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: "User request failed" });
  });

  it("returns 201 with the created user on success", async () => {
    const user = makeUser({ id: "new-id" });
    service.createUser.mockResolvedValue({ ok: true, user });
    const res = fakeRes();

    await userController.create(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({ success: true, data: user });
  });

  it("forwards unexpected errors to next()", async () => {
    const error = new Error("db down");
    service.createUser.mockRejectedValue(error);
    const res = fakeRes();

    await userController.create(fakeReq({ body: validBody }), res, next);

    expect(next).toHaveBeenCalledWith(error);
  });
});

describe("getById", () => {
  it("returns 401 when not authenticated", async () => {
    const req = fakeReq({ params: { id: "u1" }, auth: null });
    const res = fakeRes();

    await userController.getById(req, res, next);

    expect(res.statusCode).toBe(401);
  });

  it("returns 400 when id is missing", async () => {
    const res = fakeRes();

    await userController.getById(fakeReq({ params: {} }), res, next);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: "id is required" });
  });

  it("returns 404 when user not found", async () => {
    service.getUserById.mockResolvedValue(null);
    const res = fakeRes();

    await userController.getById(fakeReq({ params: { id: "missing" } }), res, next);

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: "User not found" });
  });

  it("returns the user on success", async () => {
    const user = makeUser();
    service.getUserById.mockResolvedValue(user);
    const res = fakeRes();

    await userController.getById(fakeReq({ params: { id: "u1" } }), res, next);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, data: user });
  });

  it("forwards unexpected errors to next()", async () => {
    const error = new Error("db down");
    service.getUserById.mockRejectedValue(error);
    const res = fakeRes();

    await userController.getById(fakeReq({ params: { id: "u1" } }), res, next);

    expect(next).toHaveBeenCalledWith(error);
  });
});

describe("getAll", () => {
  it("returns 401 when not authenticated", async () => {
    const req = fakeReq({ auth: null });
    const res = fakeRes();

    await userController.getAll(req, res, next);

    expect(res.statusCode).toBe(401);
  });

  it("returns all users on success", async () => {
    const users = [makeUser(), makeUser({ id: "u2" })];
    service.getUsers.mockResolvedValue(users);
    const res = fakeRes();

    await userController.getAll(fakeReq(), res, next);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, data: users });
  });

  it("forwards unexpected errors to next()", async () => {
    const error = new Error("db down");
    service.getUsers.mockRejectedValue(error);
    const res = fakeRes();

    await userController.getAll(fakeReq(), res, next);

    expect(next).toHaveBeenCalledWith(error);
  });
});

describe("update", () => {
  it("returns 401 when not authenticated", async () => {
    const req = fakeReq({ params: { id: "u1" }, auth: null });
    const res = fakeRes();

    await userController.update(req, res, next);

    expect(res.statusCode).toBe(401);
  });

  it("returns 400 when id is missing", async () => {
    const res = fakeRes();

    await userController.update(fakeReq({ params: {}, body: { name: "New" } }), res, next);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: "id is required" });
  });

  it("returns 400 for an invalid body", async () => {
    const res = fakeRes();

    await userController.update(
      fakeReq({ params: { id: "u1" }, body: {} }),
      res,
      next,
    );

    expect(res.statusCode).toBe(400);
    expect(service.updateUser).not.toHaveBeenCalled();
  });

  it("returns 404 when user not found", async () => {
    service.updateUser.mockResolvedValue({ ok: false, reason: "user_not_found" });
    const res = fakeRes();

    await userController.update(
      fakeReq({ params: { id: "missing" }, body: { name: "New" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: "User not found" });
  });

  it("returns 403 when admin is protected", async () => {
    service.updateUser.mockResolvedValue({ ok: false, reason: "admin_protected" });
    const res = fakeRes();

    await userController.update(
      fakeReq({ params: { id: "admin" }, body: { name: "New" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ error: "The admin account is protected" });
  });

  it("returns 403 on self permission change", async () => {
    service.updateUser.mockResolvedValue({ ok: false, reason: "self_permission_change" });
    const res = fakeRes();

    await userController.update(
      fakeReq({ params: { id: "u1" }, body: { name: "New" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({
      error: "You cannot change your own permissions or delete yourself",
    });
  });

  it("returns the updated user on success", async () => {
    const user = makeUser({ name: "Updated" });
    service.updateUser.mockResolvedValue({ ok: true, user });
    const res = fakeRes();

    await userController.update(
      fakeReq({ params: { id: "u1" }, body: { name: "Updated" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, data: user });
  });

  it("forwards unexpected errors to next()", async () => {
    const error = new Error("db down");
    service.updateUser.mockRejectedValue(error);
    const res = fakeRes();

    await userController.update(
      fakeReq({ params: { id: "u1" }, body: { name: "New" } }),
      res,
      next,
    );

    expect(next).toHaveBeenCalledWith(error);
  });
});

describe("remove", () => {
  it("returns 401 when not authenticated", async () => {
    const req = fakeReq({ params: { id: "u1" }, auth: null });
    const res = fakeRes();

    await userController.remove(req, res, next);

    expect(res.statusCode).toBe(401);
  });

  it("returns 400 when id is missing", async () => {
    const res = fakeRes();

    await userController.remove(fakeReq({ params: {} }), res, next);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: "id is required" });
  });

  it("returns 403 when admin is protected", async () => {
    service.deleteUser.mockResolvedValue({ ok: false, reason: "admin_protected" });
    const res = fakeRes();

    await userController.remove(fakeReq({ params: { id: "admin" } }), res, next);

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ error: "The admin account is protected" });
  });

  it("returns 403 on self deletion", async () => {
    service.deleteUser.mockResolvedValue({ ok: false, reason: "self_permission_change" });
    const res = fakeRes();

    await userController.remove(fakeReq({ params: { id: "u1" } }), res, next);

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({
      error: "You cannot change your own permissions or delete yourself",
    });
  });

  it("returns 403 when forbidden", async () => {
    service.deleteUser.mockResolvedValue({ ok: false, reason: "forbidden" });
    const res = fakeRes();

    await userController.remove(fakeReq({ params: { id: "u2" } }), res, next);

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ error: "Permission denied" });
  });

  it("returns the deleted user on success", async () => {
    const user = makeUser();
    service.deleteUser.mockResolvedValue({ ok: true, user });
    const res = fakeRes();

    await userController.remove(fakeReq({ params: { id: "u1" } }), res, next);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, data: user });
  });

  it("forwards unexpected errors to next()", async () => {
    const error = new Error("db down");
    service.deleteUser.mockRejectedValue(error);
    const res = fakeRes();

    await userController.remove(fakeReq({ params: { id: "u1" } }), res, next);

    expect(next).toHaveBeenCalledWith(error);
  });
});
