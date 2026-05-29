import { createHash, randomBytes } from "node:crypto";
import { env } from "../../config/env.js";
import { hashPassword, verifyPassword } from "../../utils/password.js";
import { userRepository } from "../user/user.repository.js";
import type { User } from "../user/user.types.js";
import { authRepository } from "./auth.repository.js";
import type {
  AuthSession,
  AuthenticatedResult,
  ChangePasswordInput,
  LoginInput,
  SessionMetadata,
  SetupRootInput,
  UserSession,
} from "./auth.types.js";

function createSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function createSessionExpiry(): Date {
  return new Date(Date.now() + env.authSessionDays * 24 * 60 * 60 * 1000);
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "23505"
  );
}

async function createAuthenticatedResult(
  user: User,
  metadata: SessionMetadata,
): Promise<AuthenticatedResult> {
  const token = createSessionToken();
  const expiresAt = createSessionExpiry();

  await authRepository.createSession({
    userId: user.id,
    tokenHash: hashSessionToken(token),
    expiresAt,
    metadata,
  });

  void authRepository.deleteExpiredSessions().catch(() => undefined);

  return {
    user,
    token,
    expiresAt,
  };
}

export const authService = {
  async getSession(token: string | null): Promise<AuthSession | null> {
    if (!token) {
      return null;
    }

    const session = await authRepository.findValidSessionByTokenHash(
      hashSessionToken(token),
    );

    if (!session) {
      return null;
    }

    await authRepository.touchSession(session.id);

    return session;
  },

  async getStatus(token: string | null): Promise<{
    needsSetup: boolean;
    user: User | null;
  }> {
    const [userCount, session] = await Promise.all([
      userRepository.count(),
      this.getSession(token),
    ]);

    return {
      needsSetup: userCount === 0,
      user: session?.user ?? null,
    };
  },

  async setupRoot(input: SetupRootInput): Promise<User | null> {
    if ((await userRepository.count()) > 0) {
      return null;
    }

    const passwordHash = await hashPassword(input.password);

    try {
      return await userRepository.createRootIfNoUsers({
        name: input.name,
        email: input.email,
        passwordHash,
        role: "super_admin",
        permissions: [],
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        return null;
      }

      throw error;
    }
  },

  async login(
    input: LoginInput,
    metadata: SessionMetadata,
  ): Promise<AuthenticatedResult | null> {
    const user = await userRepository.findByEmailForAuth(input.email);

    if (!user) {
      await hashPassword(input.password);
      return null;
    }

    const isValidPassword = await verifyPassword(
      input.password,
      user.passwordHash,
    );

    if (!isValidPassword) {
      return null;
    }

    return createAuthenticatedResult(user, metadata);
  },

  async logout(token: string | null): Promise<void> {
    if (!token) {
      return;
    }

    await authRepository.revokeByTokenHash(hashSessionToken(token));
  },

  async changePassword(
    token: string | null,
    input: ChangePasswordInput,
    metadata: SessionMetadata,
  ): Promise<AuthenticatedResult | "unauthorized" | "invalid_password"> {
    const session = await this.getSession(token);

    if (!session) {
      return "unauthorized";
    }

    const user = await userRepository.findByIdForAuth(session.user.id);

    if (!user) {
      return "unauthorized";
    }

    const isCurrentPasswordValid = await verifyPassword(
      input.currentPassword,
      user.passwordHash,
    );

    if (!isCurrentPasswordValid) {
      return "invalid_password";
    }

    if (await verifyPassword(input.newPassword, user.passwordHash)) {
      return "invalid_password";
    }

    const passwordHash = await hashPassword(input.newPassword);
    const updatedUser = await userRepository.updatePasswordHash(
      user.id,
      passwordHash,
    );

    await authRepository.revokeUserSessions(user.id);

    return createAuthenticatedResult(updatedUser, metadata);
  },

  async listSessions(token: string | null): Promise<UserSession[] | null> {
    const session = await this.getSession(token);

    if (!session) {
      return null;
    }

    return authRepository.listUserSessions(session.user.id, session.id);
  },

  async revokeSession(
    token: string | null,
    sessionId: string,
  ): Promise<
    | { status: "unauthorized" }
    | { status: "not_found" }
    | { status: "revoked"; isCurrent: boolean }
  > {
    const session = await this.getSession(token);

    if (!session) {
      return { status: "unauthorized" };
    }

    const revoked = await authRepository.revokeUserSession({
      userId: session.user.id,
      sessionId,
    });

    if (!revoked) {
      return { status: "not_found" };
    }

    return { status: "revoked", isCurrent: session.id === sessionId };
  },
};
