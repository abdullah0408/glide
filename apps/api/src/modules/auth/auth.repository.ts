import { randomBytes } from "node:crypto";
import {
  isPermission,
  isUserRole,
  PERMISSIONS,
  USER_ASSIGNABLE_PERMISSIONS,
  type Permission,
  type UserRole,
} from "@glide/shared";
import { query } from "../../database/query.js";
import type { User } from "../user/user.types.js";
import type {
  AuthSession,
  SessionMetadata,
  UserSession,
} from "./auth.types.js";

type SessionRow = {
  id: string;
  expiresAt: Date;
  userId: string;
  name: string;
  email: string;
  avatar: string | null;
  role: string;
  permissions: string[] | null;
  createdAt: Date;
  updatedAt: Date;
};

type UserSessionRow = {
  id: string;
  expiresAt: Date;
  createdAt: Date;
  lastSeenAt: Date;
  revokedAt: Date | null;
  ipAddress: string | null;
  userAgent: string | null;
  browser: string | null;
  os: string | null;
  device: string | null;
  location: string | null;
};

function createSessionId(): string {
  return `session_${Date.now().toString(36)}${randomBytes(8).toString("hex")}`;
}

function normalizeRole(role: string): UserRole {
  if (role === "admin") {
    return "super_admin";
  }

  return isUserRole(role) ? role : "user";
}

function normalizePermissions(
  role: UserRole,
  permissions: string[] | null,
): Permission[] {
  if (role === "super_admin") {
    return [...PERMISSIONS];
  }

  const allowed =
    role === "user" ? new Set<string>(USER_ASSIGNABLE_PERMISSIONS) : null;

  return (permissions ?? []).filter(
    (permission): permission is Permission =>
      isPermission(permission) && (!allowed || allowed.has(permission)),
  );
}

function toAuthSession(row: SessionRow): AuthSession {
  const role = normalizeRole(row.role);
  const user: User = {
    id: row.userId,
    name: row.name,
    email: row.email,
    avatar: row.avatar,
    role,
    permissions: normalizePermissions(role, row.permissions),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };

  return {
    id: row.id,
    user,
    expiresAt: row.expiresAt,
  };
}

export const authRepository = {
  async createSession(input: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
    metadata: SessionMetadata;
  }): Promise<void> {
    await query(
      `
        INSERT INTO "Session" (
          id,
          "userId",
          "tokenHash",
          "expiresAt",
          "ipAddress",
          "userAgent",
          browser,
          os,
          device,
          location,
          "createdAt",
          "lastSeenAt"
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), NOW())
      `,
      [
        createSessionId(),
        input.userId,
        input.tokenHash,
        input.expiresAt,
        input.metadata.ipAddress,
        input.metadata.userAgent,
        input.metadata.browser,
        input.metadata.os,
        input.metadata.device,
        input.metadata.location,
      ],
    );
  },

  async findValidSessionByTokenHash(
    tokenHash: string,
  ): Promise<AuthSession | null> {
    const rows = await query<SessionRow>(
      `
        SELECT
          s.id,
          s."expiresAt",
          u.id AS "userId",
          u.name,
          u.email,
          u.avatar,
          u.role,
          u."createdAt",
          u."updatedAt",
          COALESCE(
            array_remove(array_agg(up.permission ORDER BY up.permission), NULL),
            ARRAY[]::text[]
          ) AS permissions
        FROM "Session" s
        INNER JOIN "User" u ON u.id = s."userId"
        LEFT JOIN "UserPermission" up ON up."userId" = u.id
        WHERE s."tokenHash" = $1
          AND s."revokedAt" IS NULL
          AND s."expiresAt" > NOW()
        GROUP BY
          s.id,
          s."expiresAt",
          u.id,
          u.name,
          u.email,
          u.avatar,
          u.role,
          u."createdAt",
          u."updatedAt"
        LIMIT 1
      `,
      [tokenHash],
    );

    const row = rows[0];

    return row ? toAuthSession(row) : null;
  },

  async touchSession(id: string): Promise<void> {
    await query(
      `
        UPDATE "Session"
        SET "lastSeenAt" = NOW()
        WHERE id = $1
          AND "revokedAt" IS NULL
          AND "expiresAt" > NOW()
      `,
      [id],
    );
  },

  async revokeByTokenHash(tokenHash: string): Promise<void> {
    await query(
      `
        UPDATE "Session"
        SET "revokedAt" = NOW()
        WHERE "tokenHash" = $1
          AND "revokedAt" IS NULL
      `,
      [tokenHash],
    );
  },

  async revokeUserSessions(userId: string): Promise<void> {
    await query(
      `
        UPDATE "Session"
        SET "revokedAt" = NOW()
        WHERE "userId" = $1
          AND "revokedAt" IS NULL
      `,
      [userId],
    );
  },

  async listUserSessions(
    userId: string,
    currentSessionId: string,
  ): Promise<UserSession[]> {
    const rows = await query<UserSessionRow>(
      `
        SELECT
          id,
          "expiresAt",
          "createdAt",
          "lastSeenAt",
          "revokedAt",
          "ipAddress",
          "userAgent",
          browser,
          os,
          device,
          location
        FROM "Session"
        WHERE "userId" = $1
        ORDER BY
          CASE WHEN id = $2 THEN 0 ELSE 1 END,
          "lastSeenAt" DESC,
          "createdAt" DESC
      `,
      [userId, currentSessionId],
    );

    return rows.map((row) => ({
      ...row,
      isCurrent: row.id === currentSessionId,
    }));
  },

  async revokeUserSession(input: {
    userId: string;
    sessionId: string;
  }): Promise<UserSession | null> {
    const rows = await query<UserSessionRow>(
      `
        UPDATE "Session"
        SET "revokedAt" = NOW()
        WHERE id = $1
          AND "userId" = $2
          AND "revokedAt" IS NULL
          AND "expiresAt" > NOW()
        RETURNING
          id,
          "expiresAt",
          "createdAt",
          "lastSeenAt",
          "revokedAt",
          "ipAddress",
          "userAgent",
          browser,
          os,
          device,
          location
      `,
      [input.sessionId, input.userId],
    );

    const row = rows[0];

    return row ? { ...row, isCurrent: false } : null;
  },

  async deleteExpiredSessions(): Promise<void> {
    await query(`
      DELETE FROM "Session"
      WHERE "expiresAt" <= NOW()
         OR "revokedAt" IS NOT NULL
    `);
  },
};
