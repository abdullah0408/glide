import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import type { User } from "../user/user.types.js";
import {
  hasPermission,
  hasProjectPermission,
  isAdmin,
  requirePermission,
} from "./permissions.js";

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

describe("isAdmin", () => {
  it("is true only for admin users", () => {
    expect(isAdmin(makeUser({ role: "admin" }))).toBe(true);
    expect(isAdmin(makeUser({ role: "user" }))).toBe(false);
    // Handles the "no user" case without throwing.
    expect(isAdmin(undefined)).toBe(false);
  });
});

describe("hasPermission", () => {
  it("grants admins every permission implicitly", () => {
    expect(hasPermission(makeUser({ role: "admin" }), "projects:delete")).toBe(
      true,
    );
  });

  it("checks the permission list for non-admins", () => {
    const user = makeUser({ permissions: ["projects:view"] });

    expect(hasPermission(user, "projects:view")).toBe(true);
    expect(hasPermission(user, "projects:delete")).toBe(false);
  });

  it("returns false for an undefined user", () => {
    expect(hasPermission(undefined, "projects:view")).toBe(false);
  });
});

describe("hasProjectPermission", () => {
  it("grants admins project permissions implicitly", () => {
    expect(
      hasProjectPermission(
        makeUser({ role: "admin" }),
        "project_1",
        "project:rollback",
      ),
    ).toBe(true);
  });

  it("allows global permissions to satisfy project scoped checks", () => {
    expect(
      hasProjectPermission(
        makeUser({ permissions: ["projects:deploy"] }),
        "project_1",
        "project:rollback",
      ),
    ).toBe(true);
  });

  it("allows matching project scoped grants", () => {
    expect(
      hasProjectPermission(makeUser(), "project_1", "project:logs:view", [
        { projectId: "project_1", permission: "project:logs:view" },
      ]),
    ).toBe(true);
  });

  it("denies missing users and unrelated project grants", () => {
    expect(
      hasProjectPermission(undefined, "project_1", "project:view", [
        { projectId: "project_1", permission: "project:view" },
      ]),
    ).toBe(false);
    expect(
      hasProjectPermission(makeUser(), "project_1", "project:view", [
        { projectId: "project_2", permission: "project:view" },
      ]),
    ).toBe(false);
  });
});

describe("requirePermission middleware", () => {
  // Express middleware does not return values; it calls next() or writes a
  // response. So we spy on those to assert which path the code took.
  function runMiddleware(user: User | undefined) {
    const request = { auth: user ? { user } : undefined } as unknown as Request;
    const json = vi.fn();
    const response = {
      status: vi.fn().mockReturnValue({ json }),
    } as unknown as Response;
    const next = vi.fn() as unknown as NextFunction;

    requirePermission("projects:create")(request, response, next);

    return { next, status: response.status, json };
  }

  it("calls next() when the user has the permission", () => {
    const { next, status } = runMiddleware(
      makeUser({ permissions: ["projects:create"] }),
    );

    expect(next).toHaveBeenCalledOnce();
    expect(status).not.toHaveBeenCalled();
  });

  it("responds 403 when the user lacks the permission", () => {
    const { next, status, json } = runMiddleware(makeUser());

    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(403);
    expect(json).toHaveBeenCalledWith({ error: "Permission denied" });
  });
});
