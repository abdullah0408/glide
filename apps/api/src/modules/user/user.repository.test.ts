import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../database/query.js", () => ({
  query: vi.fn(),
}));

import { query } from "../../database/query.js";
import { userRepository } from "./user.repository.js";

const mockQuery = vi.mocked(query);

function makeUserRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "u1",
    name: "Test",
    email: "t@test.com",
    avatar: null,
    role: "user",
    createdAt: new Date("2025-01-01"),
    updatedAt: new Date("2025-01-01"),
    permissions: ["users:view"],
    ...overrides,
  };
}

function makeAdminRow(overrides: Record<string, unknown> = {}) {
  return makeUserRow({ role: "admin", permissions: [], ...overrides });
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("create", () => {
  it("inserts a user and sets permissions", async () => {
    const row = makeUserRow({ id: "new-id", permissions: [] });
    mockQuery.mockResolvedValueOnce([row]);
    mockQuery.mockResolvedValueOnce([]); // DELETE permissions
    mockQuery.mockResolvedValueOnce([]); // INSERT permission

    const result = await userRepository.create({
      name: "Test",
      email: "t@test.com",
      passwordHash: "hashed",
      role: "user",
      permissions: ["users:view"],
    });

    expect(result.id).toBe("new-id");
    expect(result.name).toBe("Test");
    expect(result.email).toBe("t@test.com");
    expect(result.role).toBe("user");
    expect(result.permissions).toEqual(["users:view"]);
    expect(mockQuery).toHaveBeenCalledTimes(3);
  });

  it("inserts a user with null avatar when not provided", async () => {
    const row = makeUserRow({ avatar: null });
    mockQuery.mockResolvedValueOnce([row]);
    mockQuery.mockResolvedValueOnce([]);
    mockQuery.mockResolvedValueOnce([]);

    await userRepository.create({
      name: "Test",
      email: "t@test.com",
      passwordHash: "hashed",
      role: "user",
      permissions: [],
    });

    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO"),
      expect.arrayContaining([null]),
    );
  });
});

describe("createRootIfNoUsers", () => {
  it("returns the created user when no users exist", async () => {
    const row = makeAdminRow();
    mockQuery.mockResolvedValueOnce([row]);

    const result = await userRepository.createRootIfNoUsers({
      name: "Root",
      email: "root@test.com",
      passwordHash: "hashed",
      role: "admin",
      permissions: [],
    });

    expect(result).not.toBeNull();
    expect(result!.role).toBe("admin");
  });

  it("returns null when users already exist", async () => {
    mockQuery.mockResolvedValueOnce([]);

    const result = await userRepository.createRootIfNoUsers({
      name: "Root",
      email: "root@test.com",
      passwordHash: "hashed",
      role: "admin",
      permissions: [],
    });

    expect(result).toBeNull();
  });
});

describe("findById", () => {
  it("returns a user when found", async () => {
    mockQuery.mockResolvedValueOnce([makeUserRow()]);

    const result = await userRepository.findById("u1");

    expect(result).not.toBeNull();
    expect(result!.id).toBe("u1");
  });

  it("returns null when not found", async () => {
    mockQuery.mockResolvedValueOnce([]);

    const result = await userRepository.findById("missing");

    expect(result).toBeNull();
  });

  it("normalizes super_admin role to admin", async () => {
    mockQuery.mockResolvedValueOnce([makeUserRow({ role: "super_admin" })]);

    const result = await userRepository.findById("u1");

    expect(result!.role).toBe("admin");
  });

  it("normalizes sub_admin role to user", async () => {
    mockQuery.mockResolvedValueOnce([makeUserRow({ role: "sub_admin" })]);

    const result = await userRepository.findById("u1");

    expect(result!.role).toBe("user");
  });

  it("defaults unknown roles to user", async () => {
    mockQuery.mockResolvedValueOnce([makeUserRow({ role: "unknown_role" })]);

    const result = await userRepository.findById("u1");

    expect(result!.role).toBe("user");
  });

  it("assigns all permissions to admin users", async () => {
    mockQuery.mockResolvedValueOnce([makeAdminRow()]);

    const result = await userRepository.findById("u1");

    expect(result!.role).toBe("admin");
    expect(result!.permissions.length).toBeGreaterThan(0);
  });

  it("filters invalid permissions for non-admin users", async () => {
    mockQuery.mockResolvedValueOnce([
      makeUserRow({ permissions: ["users:view", "invalid:perm"] }),
    ]);

    const result = await userRepository.findById("u1");

    expect(result!.permissions).toEqual(["users:view"]);
  });

  it("handles null permissions array", async () => {
    mockQuery.mockResolvedValueOnce([makeUserRow({ permissions: null })]);

    const result = await userRepository.findById("u1");

    expect(result!.permissions).toEqual([]);
  });
});

describe("findByEmail", () => {
  it("returns a user when found", async () => {
    mockQuery.mockResolvedValueOnce([makeUserRow()]);

    const result = await userRepository.findByEmail("t@test.com");

    expect(result).not.toBeNull();
    expect(result!.email).toBe("t@test.com");
  });

  it("returns null when not found", async () => {
    mockQuery.mockResolvedValueOnce([]);

    const result = await userRepository.findByEmail("missing@test.com");

    expect(result).toBeNull();
  });
});

describe("findByEmailForAuth", () => {
  it("returns user with password hash when found", async () => {
    mockQuery.mockResolvedValueOnce([
      { ...makeUserRow(), passwordHash: "hashed_pw" },
    ]);

    const result = await userRepository.findByEmailForAuth("t@test.com");

    expect(result).not.toBeNull();
    expect(result!.passwordHash).toBe("hashed_pw");
  });

  it("returns null when not found", async () => {
    mockQuery.mockResolvedValueOnce([]);

    const result = await userRepository.findByEmailForAuth("missing@test.com");

    expect(result).toBeNull();
  });
});

describe("findByIdForAuth", () => {
  it("returns user with password hash when found", async () => {
    mockQuery.mockResolvedValueOnce([
      { ...makeUserRow(), passwordHash: "hashed_pw" },
    ]);

    const result = await userRepository.findByIdForAuth("u1");

    expect(result).not.toBeNull();
    expect(result!.passwordHash).toBe("hashed_pw");
  });

  it("returns null when not found", async () => {
    mockQuery.mockResolvedValueOnce([]);

    const result = await userRepository.findByIdForAuth("missing");

    expect(result).toBeNull();
  });
});

describe("updatePasswordHash", () => {
  it("updates the password and returns the user", async () => {
    const row = makeUserRow();
    mockQuery.mockResolvedValueOnce([row]);
    mockQuery.mockResolvedValueOnce([{ permission: "users:view" }]);

    const result = await userRepository.updatePasswordHash("u1", "new_hash");

    expect(result.id).toBe("u1");
    expect(result.permissions).toEqual(["users:view"]);
  });
});

describe("update", () => {
  it("updates name and email fields", async () => {
    const updatedRow = makeUserRow({ name: "Updated", email: "new@test.com" });
    mockQuery.mockResolvedValueOnce(undefined); // UPDATE query
    mockQuery.mockResolvedValueOnce([updatedRow]); // findById

    const result = await userRepository.update("u1", {
      name: "Updated",
      email: "new@test.com",
    });

    expect(result).not.toBeNull();
    expect(result!.name).toBe("Updated");
  });

  it("updates permissions when provided", async () => {
    const updatedRow = makeUserRow();
    mockQuery.mockResolvedValueOnce([]); // DELETE permissions (setPermissions)
    mockQuery.mockResolvedValueOnce([]); // INSERT permission (setPermissions)
    mockQuery.mockResolvedValueOnce([updatedRow]); // findById

    const result = await userRepository.update("u1", {
      permissions: ["users:view"],
    });

    expect(result).not.toBeNull();
  });

  it("skips SQL update when no name/email changes", async () => {
    const row = makeUserRow();
    mockQuery.mockResolvedValueOnce([row]); // findById only

    const result = await userRepository.update("u1", {});

    expect(result).not.toBeNull();
  });

  it("returns null when user not found after update", async () => {
    mockQuery.mockResolvedValueOnce(undefined); // UPDATE
    mockQuery.mockResolvedValueOnce([]); // findById returns empty

    const result = await userRepository.update("missing", { name: "X" });

    expect(result).toBeNull();
  });
});

describe("delete", () => {
  it("deletes and returns the user when found", async () => {
    const row = makeUserRow();
    mockQuery.mockResolvedValueOnce([row]); // findById
    mockQuery.mockResolvedValueOnce([]); // DELETE

    const result = await userRepository.delete("u1");

    expect(result).not.toBeNull();
    expect(result!.id).toBe("u1");
  });

  it("returns null when user not found", async () => {
    mockQuery.mockResolvedValueOnce([]); // findById returns empty

    const result = await userRepository.delete("missing");

    expect(result).toBeNull();
  });
});

describe("findMany", () => {
  it("returns all users", async () => {
    mockQuery.mockResolvedValueOnce([makeUserRow(), makeUserRow({ id: "u2" })]);

    const result = await userRepository.findMany();

    expect(result.length).toBe(2);
  });

  it("returns empty array when no users exist", async () => {
    mockQuery.mockResolvedValueOnce([]);

    const result = await userRepository.findMany();

    expect(result).toEqual([]);
  });
});

describe("findPermissionsByUserId", () => {
  it("returns valid permissions for a user", async () => {
    mockQuery.mockResolvedValueOnce([
      { permission: "users:view" },
      { permission: "users:create" },
    ]);

    const result = await userRepository.findPermissionsByUserId("u1");

    expect(result).toEqual(["users:view", "users:create"]);
  });

  it("filters out invalid permissions", async () => {
    mockQuery.mockResolvedValueOnce([
      { permission: "users:view" },
      { permission: "invalid:perm" },
    ]);

    const result = await userRepository.findPermissionsByUserId("u1");

    expect(result).toEqual(["users:view"]);
  });

  it("returns empty array when no permissions exist", async () => {
    mockQuery.mockResolvedValueOnce([]);

    const result = await userRepository.findPermissionsByUserId("u1");

    expect(result).toEqual([]);
  });
});

describe("setPermissions", () => {
  it("deletes existing permissions and inserts new ones", async () => {
    mockQuery.mockResolvedValueOnce([]); // DELETE
    mockQuery.mockResolvedValueOnce([]); // INSERT 1
    mockQuery.mockResolvedValueOnce([]); // INSERT 2

    await userRepository.setPermissions("u1", ["users:view", "users:create"]);

    expect(mockQuery).toHaveBeenCalledTimes(3);
  });

  it("only deletes when no permissions to insert", async () => {
    mockQuery.mockResolvedValueOnce([]); // DELETE

    await userRepository.setPermissions("u1", []);

    expect(mockQuery).toHaveBeenCalledTimes(1);
  });
});

describe("count", () => {
  it("returns the user count", async () => {
    mockQuery.mockResolvedValueOnce([{ count: "5" }]);

    const result = await userRepository.count();

    expect(result).toBe(5);
  });

  it("returns 0 when no rows", async () => {
    mockQuery.mockResolvedValueOnce([]);

    const result = await userRepository.count();

    expect(result).toBe(0);
  });
});
