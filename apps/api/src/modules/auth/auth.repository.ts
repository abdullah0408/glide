import { randomBytes } from "node:crypto";
import { query } from "../../database/query.js";
import type { User } from "../user/user.types.js";
import type { AuthSession } from "./auth.types.js";

type SessionRow = {
  id: string;
  expiresAt: Date;
  userId: string;
  name: string;
  email: string;
  avatar: string | null;
  role: string;
  createdAt: Date;
  updatedAt: Date;
};

function createSessionId(): string {
  return `session_${Date.now().toString(36)}${randomBytes(8).toString("hex")}`;
}

function toAuthSession(row: SessionRow): AuthSession {
  const user: User = {
    id: row.userId,
    name: row.name,
    email: row.email,
    avatar: row.avatar,
    role: row.role,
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
  }): Promise<void> {
    await query(
      `
        INSERT INTO "Session" (
          id,
          "userId",
          "tokenHash",
          "expiresAt",
          "createdAt",
          "lastSeenAt"
        )
        VALUES ($1, $2, $3, $4, NOW(), NOW())
      `,
      [createSessionId(), input.userId, input.tokenHash, input.expiresAt],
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
          u."updatedAt"
        FROM "Session" s
        INNER JOIN "User" u ON u.id = s."userId"
        WHERE s."tokenHash" = $1
          AND s."revokedAt" IS NULL
          AND s."expiresAt" > NOW()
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

  async deleteExpiredSessions(): Promise<void> {
    await query(`
      DELETE FROM "Session"
      WHERE "expiresAt" <= NOW()
         OR "revokedAt" IS NOT NULL
    `);
  },
};
