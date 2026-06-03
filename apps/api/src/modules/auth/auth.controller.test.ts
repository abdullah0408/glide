import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "../user/user.types.js";

// Mock the service (we test the HTTP layer, not the business logic) and the
// rate limiter (so we can force the allowed/blocked branch deterministically).
// Validation, cookie serialization and api-response stay REAL, so these tests
// exercise the controller's true wiring.
vi.mock("./auth.service.js", () => ({
  authService: {
    getStatus: vi.fn(),
    setupRoot: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(async () => undefined),
    getSession: vi.fn(),
    changePassword: vi.fn(),
    listSessions: vi.fn(),
    revokeSession: vi.fn(),
  },
}));

vi.mock("./auth-rate-limit.js", () => ({
  checkRateLimit: vi.fn(() => ({ allowed: true })),
  clearRateLimit: vi.fn(),
}));

import { authController } from "./auth.controller.js";
import { authService } from "./auth.service.js";
import { checkRateLimit } from "./auth-rate-limit.js";

const service = vi.mocked(authService);
const rateLimit = vi.mocked(checkRateLimit);

const STRONG_PASSWORD = "Tr0ubadour-River-92";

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
  } = {},
): Request {
  const headers = opts.headers ?? {};
  return {
    body: opts.body,
    headers,
    params: opts.params ?? {},
    ip: "10.0.0.1",
    socket: { remoteAddress: "10.0.0.1" },
    secure: false,
    get: (name: string) => headers[name.toLowerCase()],
  } as unknown as Request;
}

// Records status code, JSON body and any Set-Cookie header for assertions.
function fakeRes() {
  const res: Record<string, unknown> = {};
  res.statusCode = 200;
  res.body = undefined;
  res.cookie = "";
  res.status = vi.fn((code: number) => {
    res.statusCode = code;
    return res;
  });
  res.json = vi.fn((payload: unknown) => {
    res.body = payload;
    return res;
  });
  res.setHeader = vi.fn((name: string, value: string) => {
    if (name === "Set-Cookie") res.cookie = value;
    return res;
  });
  return res as unknown as Response & {
    statusCode: number;
    body: any;
    cookie: string;
  };
}

const next = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  rateLimit.mockReturnValue({ allowed: true });
});

describe("status", () => {
  it("returns the service status payload", async () => {
    const status = { needsSetup: true, user: null };
    service.getStatus.mockResolvedValue(status);
    const res = fakeRes();

    await authController.status(fakeReq(), res, next);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, data: status });
  });
});

describe("setup", () => {
  const validBody = {
    name: "Root",
    email: "root@test.com",
    password: STRONG_PASSWORD,
  };

  it("returns 400 for an invalid body", async () => {
    const res = fakeRes();

    await authController.setup(fakeReq({ body: { email: "x" } }), res, next);

    expect(res.statusCode).toBe(400);
    expect(service.setupRoot).not.toHaveBeenCalled();
  });

  it("returns 409 when a root account already exists", async () => {
    service.setupRoot.mockResolvedValue(null);
    const res = fakeRes();

    await authController.setup(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(409);
  });

  it("returns 201 with the created user on success", async () => {
    const user = makeUser({ role: "admin" });
    service.setupRoot.mockResolvedValue(user);
    const res = fakeRes();

    await authController.setup(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({ success: true, data: user });
  });

  it("returns 429 with Retry-After when rate limited", async () => {
    rateLimit.mockReturnValue({ allowed: false, retryAfterSeconds: 900 });
    const res = fakeRes();

    await authController.setup(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(429);
    expect(res.setHeader).toHaveBeenCalledWith("Retry-After", "900");
    expect(service.setupRoot).not.toHaveBeenCalled();
  });
});

describe("login", () => {
  const validBody = { email: "user@test.com", password: "any-password" };

  it("returns 400 for an invalid email", async () => {
    const res = fakeRes();

    await authController.login(fakeReq({ body: { email: "bad" } }), res, next);

    expect(res.statusCode).toBe(400);
  });

  it("returns 401 on invalid credentials", async () => {
    service.login.mockResolvedValue(null);
    const res = fakeRes();

    await authController.login(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(401);
    expect(res.cookie).toBe("");
  });

  it("sets the session cookie and returns the user on success", async () => {
    service.login.mockResolvedValue({
      user: makeUser(),
      token: "tok-123",
      expiresAt: new Date(Date.now() + 1_000_000),
    });
    const res = fakeRes();

    await authController.login(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(200);
    expect(res.cookie).toContain("glide_session=tok-123");
    expect(res.body.data.user).toBeDefined();
  });

  it("parses the user-agent and client IP into session metadata", async () => {
    service.login.mockResolvedValue({
      user: makeUser(),
      token: "t",
      expiresAt: new Date(Date.now() + 1_000_000),
    });
    const res = fakeRes();

    await authController.login(
      fakeReq({
        body: validBody,
        headers: {
          "user-agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Chrome/120.0 Safari/537.36",
          "x-forwarded-for": "203.0.113.5, 10.0.0.1",
        },
      }),
      res,
      next,
    );

    // The controller's internal UA/IP parsing is verified through the metadata
    // it hands to the service.
    expect(service.login).toHaveBeenCalledWith(
      validBody,
      expect.objectContaining({
        browser: "Chrome 120",
        os: "macOS",
        ipAddress: "203.0.113.5",
      }),
    );
  });
});

describe("logout", () => {
  it("clears the session cookie and returns ok", async () => {
    const res = fakeRes();

    await authController.logout(fakeReq(), res, next);

    expect(service.logout).toHaveBeenCalledOnce();
    expect(res.cookie).toContain("glide_session=;");
    expect(res.body).toEqual({ success: true, data: { ok: true } });
  });
});

describe("changePassword", () => {
  const session = { id: "s1", user: makeUser(), expiresAt: new Date() };
  const validBody = {
    currentPassword: "old-password-1",
    newPassword: STRONG_PASSWORD,
  };

  it("returns 401 when not authenticated", async () => {
    service.getSession.mockResolvedValue(null);
    const res = fakeRes();

    await authController.changePassword(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(401);
  });

  it("returns 400 for an invalid body", async () => {
    service.getSession.mockResolvedValue(session);
    const res = fakeRes();

    await authController.changePassword(
      fakeReq({ body: { newPassword: STRONG_PASSWORD } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(400);
  });

  it("returns 401 when the current password is wrong", async () => {
    service.getSession.mockResolvedValue(session);
    service.changePassword.mockResolvedValue("invalid_password");
    const res = fakeRes();

    await authController.changePassword(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: "Current password is incorrect" });
  });

  it("rotates the cookie and returns the user on success", async () => {
    service.getSession.mockResolvedValue(session);
    service.changePassword.mockResolvedValue({
      user: makeUser(),
      token: "new-tok",
      expiresAt: new Date(Date.now() + 1_000_000),
    });
    const res = fakeRes();

    await authController.changePassword(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(200);
    expect(res.cookie).toContain("glide_session=new-tok");
  });
});

describe("listSessions", () => {
  it("returns 401 when unauthenticated", async () => {
    service.listSessions.mockResolvedValue(null);
    const res = fakeRes();

    await authController.listSessions(fakeReq(), res, next);

    expect(res.statusCode).toBe(401);
  });

  it("returns the sessions list when authenticated", async () => {
    service.listSessions.mockResolvedValue([]);
    const res = fakeRes();

    await authController.listSessions(fakeReq(), res, next);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, data: [] });
  });
});

describe("revokeSession", () => {
  it("returns 400 when no session id is provided", async () => {
    const res = fakeRes();

    await authController.revokeSession(
      fakeReq({ params: { sessionId: "  " } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(400);
  });

  it("returns 401 and clears the cookie when unauthorized", async () => {
    service.revokeSession.mockResolvedValue({ status: "unauthorized" });
    const res = fakeRes();

    await authController.revokeSession(
      fakeReq({ params: { sessionId: "s2" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(401);
    expect(res.cookie).toContain("glide_session=;");
  });

  it("returns 404 when the session is not found", async () => {
    service.revokeSession.mockResolvedValue({ status: "not_found" });
    const res = fakeRes();

    await authController.revokeSession(
      fakeReq({ params: { sessionId: "s2" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
  });

  it("clears the cookie when revoking the current session", async () => {
    service.revokeSession.mockResolvedValue({
      status: "revoked",
      isCurrent: true,
    });
    const res = fakeRes();

    await authController.revokeSession(
      fakeReq({ params: { sessionId: "s1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
    expect(res.cookie).toContain("glide_session=;");
    expect(res.body).toEqual({
      success: true,
      data: { ok: true, isCurrent: true },
    });
  });

  it("keeps the cookie when revoking another session", async () => {
    service.revokeSession.mockResolvedValue({
      status: "revoked",
      isCurrent: false,
    });
    const res = fakeRes();

    await authController.revokeSession(
      fakeReq({ params: { sessionId: "s2" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
    expect(res.cookie).toBe("");
  });
});
