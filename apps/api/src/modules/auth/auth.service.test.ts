import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionMetadata } from "./auth.types.js";
import type { UserWithPasswordHash } from "../user/user.types.js";

// --- Mocks -----------------------------------------------------------------
// `vi.mock(path, factory)` replaces a whole module with fakes. Vitest hoists
// these calls above the imports, so when auth.service imports these modules it
// receives our fakes instead of the real DB-backed code. This lets us test the
// service logic in isolation, with no database and no slow scrypt hashing.
vi.mock("../../utils/password.js", () => ({
  hashPassword: vi.fn(async (password: string) => `hashed:${password}`),
  verifyPassword: vi.fn(),
}));

vi.mock("../user/user.repository.js", () => ({
  userRepository: {
    count: vi.fn(),
    findByEmailForAuth: vi.fn(),
    findByIdForAuth: vi.fn(),
    createRootIfNoUsers: vi.fn(),
    updatePasswordHash: vi.fn(),
  },
}));

vi.mock("./auth.repository.js", () => ({
  authRepository: {
    createSession: vi.fn(async () => undefined),
    deleteExpiredSessions: vi.fn(async () => undefined),
    findValidSessionByTokenHash: vi.fn(),
    touchSession: vi.fn(async () => undefined),
    revokeByTokenHash: vi.fn(async () => undefined),
    revokeUserSessions: vi.fn(async () => undefined),
    listUserSessions: vi.fn(),
    revokeUserSession: vi.fn(),
  },
}));

// Import AFTER the mocks are declared. `vi.mocked` just adds mock typings.
import { authService } from "./auth.service.js";
import { hashPassword, verifyPassword } from "../../utils/password.js";
import { userRepository } from "../user/user.repository.js";
import { authRepository } from "./auth.repository.js";

const verify = vi.mocked(verifyPassword);
const userRepo = vi.mocked(userRepository);
const authRepo = vi.mocked(authRepository);

const METADATA: SessionMetadata = {
  ipAddress: "1.1.1.1",
  userAgent: "test",
  browser: "Chrome 1",
  os: "macOS",
  device: "Desktop",
  location: null,
};

function makeAuthUser(
  overrides: Partial<UserWithPasswordHash> = {},
): UserWithPasswordHash {
  return {
    id: "u1",
    name: "Test",
    email: "t@test.com",
    avatar: null,
    role: "user",
    permissions: [],
    passwordHash: "hashed:old",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

// Reset call history and any per-test return values before each test so tests
// never leak state into one another.
beforeEach(() => {
  vi.clearAllMocks();
});

describe("authService.login", () => {
  it("returns null and still hashes when the user does not exist", async () => {
    userRepo.findByEmailForAuth.mockResolvedValue(null);

    const result = await authService.login(
      { email: "missing@test.com", password: "secret" },
      METADATA,
    );

    expect(result).toBeNull();
    // It hashes anyway to keep response timing constant (anti-enumeration).
    expect(hashPassword).toHaveBeenCalledOnce();
    expect(verify).not.toHaveBeenCalled();
  });

  it("returns null when the password is wrong", async () => {
    userRepo.findByEmailForAuth.mockResolvedValue(makeAuthUser());
    verify.mockResolvedValue(false);

    const result = await authService.login(
      { email: "t@test.com", password: "wrong" },
      METADATA,
    );

    expect(result).toBeNull();
    expect(authRepo.createSession).not.toHaveBeenCalled();
  });

  it("creates a session and returns a token on success", async () => {
    userRepo.findByEmailForAuth.mockResolvedValue(makeAuthUser());
    verify.mockResolvedValue(true);

    const result = await authService.login(
      { email: "t@test.com", password: "right" },
      METADATA,
    );

    expect(result).not.toBeNull();
    expect(typeof result?.token).toBe("string");
    expect(result?.expiresAt).toBeInstanceOf(Date);
    expect(authRepo.createSession).toHaveBeenCalledOnce();
  });
});

describe("authService.setupRoot", () => {
  it("returns null when a user already exists", async () => {
    userRepo.count.mockResolvedValue(1);

    const result = await authService.setupRoot({
      name: "Root",
      email: "root@test.com",
      password: "secret",
    });

    expect(result).toBeNull();
    expect(userRepo.createRootIfNoUsers).not.toHaveBeenCalled();
  });

  it("creates the root admin when there are no users", async () => {
    userRepo.count.mockResolvedValue(0);
    const created = { ...makeAuthUser({ role: "admin" }) };
    userRepo.createRootIfNoUsers.mockResolvedValue(created);

    const result = await authService.setupRoot({
      name: "Root",
      email: "root@test.com",
      password: "secret",
    });

    expect(result).toBe(created);
    expect(userRepo.createRootIfNoUsers).toHaveBeenCalledWith(
      expect.objectContaining({ role: "admin", passwordHash: "hashed:secret" }),
    );
  });

  it("returns null on a unique-violation race (code 23505)", async () => {
    userRepo.count.mockResolvedValue(0);
    userRepo.createRootIfNoUsers.mockRejectedValue({ code: "23505" });

    const result = await authService.setupRoot({
      name: "Root",
      email: "root@test.com",
      password: "secret",
    });

    expect(result).toBeNull();
  });
});

describe("authService.getSession", () => {
  it("returns null for a null token without touching the DB", async () => {
    expect(await authService.getSession(null)).toBeNull();
    expect(authRepo.findValidSessionByTokenHash).not.toHaveBeenCalled();
  });

  it("returns null when no matching session is found", async () => {
    authRepo.findValidSessionByTokenHash.mockResolvedValue(null);

    expect(await authService.getSession("tok")).toBeNull();
  });

  it("returns the session and refreshes lastSeen on a hit", async () => {
    const session = { id: "s1", user: makeAuthUser(), expiresAt: new Date() };
    authRepo.findValidSessionByTokenHash.mockResolvedValue(session);

    const result = await authService.getSession("tok");

    expect(result).toBe(session);
    expect(authRepo.touchSession).toHaveBeenCalledWith("s1");
  });
});

describe("authService.changePassword", () => {
  const session = { id: "s1", user: makeAuthUser(), expiresAt: new Date() };

  it("returns 'unauthorized' when there is no session", async () => {
    authRepo.findValidSessionByTokenHash.mockResolvedValue(null);

    expect(
      await authService.changePassword(
        "tok",
        { currentPassword: "a", newPassword: "b" },
        METADATA,
      ),
    ).toBe("unauthorized");
  });

  it("returns 'invalid_password' when the current password is wrong", async () => {
    authRepo.findValidSessionByTokenHash.mockResolvedValue(session);
    userRepo.findByIdForAuth.mockResolvedValue(makeAuthUser());
    verify.mockResolvedValueOnce(false); // current password check fails

    expect(
      await authService.changePassword(
        "tok",
        { currentPassword: "wrong", newPassword: "new-password-1" },
        METADATA,
      ),
    ).toBe("invalid_password");
  });

  it("rejects reusing the current password", async () => {
    authRepo.findValidSessionByTokenHash.mockResolvedValue(session);
    userRepo.findByIdForAuth.mockResolvedValue(makeAuthUser());
    verify.mockResolvedValueOnce(true); // current password correct
    verify.mockResolvedValueOnce(true); // new password matches old -> reuse

    expect(
      await authService.changePassword(
        "tok",
        { currentPassword: "old", newPassword: "old" },
        METADATA,
      ),
    ).toBe("invalid_password");
  });

  it("updates the password, revokes sessions and issues a new one", async () => {
    authRepo.findValidSessionByTokenHash.mockResolvedValue(session);
    userRepo.findByIdForAuth.mockResolvedValue(makeAuthUser());
    verify.mockResolvedValueOnce(true); // current correct
    verify.mockResolvedValueOnce(false); // new is different
    userRepo.updatePasswordHash.mockResolvedValue(makeAuthUser());

    const result = await authService.changePassword(
      "tok",
      { currentPassword: "old", newPassword: "brand-new-1" },
      METADATA,
    );

    expect(result).not.toBeNull();
    expect(typeof result === "object" && result.token).toBeTypeOf("string");
    expect(userRepo.updatePasswordHash).toHaveBeenCalledOnce();
    expect(authRepo.revokeUserSessions).toHaveBeenCalledWith("u1");
    expect(authRepo.createSession).toHaveBeenCalledOnce();
  });
});

describe("authService.revokeSession", () => {
  const session = { id: "s1", user: makeAuthUser(), expiresAt: new Date() };

  it("returns 'unauthorized' without a session", async () => {
    authRepo.findValidSessionByTokenHash.mockResolvedValue(null);

    expect(await authService.revokeSession("tok", "s2")).toEqual({
      status: "unauthorized",
    });
  });

  it("returns 'not_found' when nothing was revoked", async () => {
    authRepo.findValidSessionByTokenHash.mockResolvedValue(session);
    authRepo.revokeUserSession.mockResolvedValue(null);

    expect(await authService.revokeSession("tok", "s2")).toEqual({
      status: "not_found",
    });
  });

  it("flags isCurrent when revoking the active session", async () => {
    authRepo.findValidSessionByTokenHash.mockResolvedValue(session);
    authRepo.revokeUserSession.mockResolvedValue({} as never);

    expect(await authService.revokeSession("tok", "s1")).toEqual({
      status: "revoked",
      isCurrent: true,
    });
  });
});

describe("authService.getStatus", () => {
  it("reports needsSetup=true when there are no users", async () => {
    userRepo.count.mockResolvedValue(0);

    // Passing a null token means getSession short-circuits to null.
    expect(await authService.getStatus(null)).toEqual({
      needsSetup: true,
      user: null,
    });
  });

  it("reports the logged-in user when a session is valid", async () => {
    const session = { id: "s1", user: makeAuthUser(), expiresAt: new Date() };
    userRepo.count.mockResolvedValue(3);
    authRepo.findValidSessionByTokenHash.mockResolvedValue(session);

    expect(await authService.getStatus("tok")).toEqual({
      needsSetup: false,
      user: session.user,
    });
  });
});

describe("authService.logout", () => {
  it("does nothing when there is no token", async () => {
    await authService.logout(null);

    expect(authRepo.revokeByTokenHash).not.toHaveBeenCalled();
  });

  it("revokes the session for the given token", async () => {
    await authService.logout("tok");

    expect(authRepo.revokeByTokenHash).toHaveBeenCalledOnce();
  });
});

describe("authService.listSessions", () => {
  it("returns null when there is no valid session", async () => {
    authRepo.findValidSessionByTokenHash.mockResolvedValue(null);

    expect(await authService.listSessions("tok")).toBeNull();
    expect(authRepo.listUserSessions).not.toHaveBeenCalled();
  });

  it("returns the user's sessions when authenticated", async () => {
    const session = { id: "s1", user: makeAuthUser(), expiresAt: new Date() };
    authRepo.findValidSessionByTokenHash.mockResolvedValue(session);
    authRepo.listUserSessions.mockResolvedValue([]);

    expect(await authService.listSessions("tok")).toEqual([]);
    expect(authRepo.listUserSessions).toHaveBeenCalledWith("u1", "s1");
  });
});
