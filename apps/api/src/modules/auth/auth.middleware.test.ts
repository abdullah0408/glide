import type { NextFunction, Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "../user/user.types.js";

// requireAuth delegates to authService.getSession, so we fake that module and
// drive each branch by choosing what getSession returns.
vi.mock("./auth.service.js", () => ({
  authService: { getSession: vi.fn() },
}));

import { authService } from "./auth.service.js";
import { requireAdmin, requireAuth } from "./auth.middleware.js";

const getSession = vi.mocked(authService.getSession);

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

function fakeReq(): Request {
  return { headers: {} } as unknown as Request;
}

function fakeRes(): { res: Response; json: ReturnType<typeof vi.fn> } {
  const json = vi.fn();
  const res = { status: vi.fn(() => ({ json })) } as unknown as Response;
  return { res, json };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("requireAuth", () => {
  it("responds 401 when there is no session", async () => {
    getSession.mockResolvedValue(null);
    const { res, json } = fakeRes();
    const next = vi.fn() as unknown as NextFunction;

    await requireAuth(fakeReq(), res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(json).toHaveBeenCalledWith({ error: "Authentication required" });
    expect(next).not.toHaveBeenCalled();
  });

  it("attaches req.auth and calls next() on a valid session", async () => {
    const session = { id: "s1", user: makeUser(), expiresAt: new Date() };
    getSession.mockResolvedValue(session);
    const request = fakeReq();
    const next = vi.fn() as unknown as NextFunction;

    await requireAuth(request, fakeRes().res, next);

    expect(request.auth).toBe(session);
    expect(next).toHaveBeenCalledOnce();
  });

  it("forwards unexpected errors to next()", async () => {
    const error = new Error("db down");
    getSession.mockRejectedValue(error);
    const next = vi.fn() as unknown as NextFunction;

    await requireAuth(fakeReq(), fakeRes().res, next);

    expect(next).toHaveBeenCalledWith(error);
  });
});

describe("requireAdmin", () => {
  function run(user: User | undefined) {
    const request = { auth: user ? { user } : undefined } as unknown as Request;
    const { res, json } = fakeRes();
    const next = vi.fn() as unknown as NextFunction;
    requireAdmin(request, res, next);
    return { res, json, next };
  }

  it("calls next() for an admin user", () => {
    const { res, next } = run(makeUser({ role: "admin" }));

    expect(next).toHaveBeenCalledOnce();
    expect(res.status).not.toHaveBeenCalled();
  });

  it("responds 403 for a non-admin user", () => {
    const { res, json, next } = run(makeUser({ role: "user" }));

    expect(res.status).toHaveBeenCalledWith(403);
    expect(json).toHaveBeenCalledWith({ error: "Admin access required" });
    expect(next).not.toHaveBeenCalled();
  });

  it("responds 403 when there is no authenticated user", () => {
    const { res, next } = run(undefined);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });
});
