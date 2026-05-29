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
import type {
  CreateUserRecord,
  UpdateUserInput,
  User,
  UserWithPasswordHash,
} from "./user.types.js";

function createUserId(): string {
  return `c${Date.now().toString(36)}${randomBytes(8).toString("hex")}`;
}

function createPermissionId(): string {
  return `perm_${Date.now().toString(36)}${randomBytes(8).toString("hex")}`;
}

type UserRow = Omit<User, "role" | "permissions"> & {
  role: string;
  permissions: string[] | null;
};

type UserAuthRow = Omit<UserWithPasswordHash, "role" | "permissions"> & {
  role: string;
  permissions: string[] | null;
};

const userSelect = `
  SELECT
    u.id,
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
  FROM "User" u
  LEFT JOIN "UserPermission" up ON up."userId" = u.id
`;

const userGroupBy = `
  GROUP BY
    u.id,
    u.name,
    u.email,
    u.avatar,
    u.role,
    u."createdAt",
    u."updatedAt"
`;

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

function toUser(row: UserRow): User {
  const role = normalizeRole(row.role);

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    avatar: row.avatar,
    role,
    permissions: normalizePermissions(role, row.permissions),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toUserWithPasswordHash(row: UserAuthRow): UserWithPasswordHash {
  return {
    ...toUser(row),
    passwordHash: row.passwordHash,
  };
}

export const userRepository = {
  async create(input: CreateUserRecord): Promise<User> {
    const id = createUserId();
    const rows = await query<UserRow>(
      `
        INSERT INTO "User" (
          id,
          name,
          email,
          password,
          avatar,
          role,
          "createdAt",
          "updatedAt"
        )
        VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
        RETURNING
          id,
          name,
          email,
          avatar,
          role,
          "createdAt",
          "updatedAt",
          ARRAY[]::text[] AS permissions
      `,
      [
        id,
        input.name,
        input.email,
        input.passwordHash,
        input.avatar ?? null,
        input.role,
      ],
    );

    await this.setPermissions(id, input.permissions);

    return {
      ...toUser(rows[0] as UserRow),
      permissions: input.permissions,
    };
  },

  async createRootIfNoUsers(input: CreateUserRecord): Promise<User | null> {
    const rows = await query<UserRow>(
      `
        INSERT INTO "User" (
          id,
          name,
          email,
          password,
          avatar,
          role,
          "createdAt",
          "updatedAt"
        )
        SELECT $1, $2, $3, $4, $5, 'super_admin', NOW(), NOW()
        WHERE NOT EXISTS (
          SELECT 1
          FROM "User"
        )
        RETURNING
          id,
          name,
          email,
          avatar,
          role,
          "createdAt",
          "updatedAt",
          ARRAY[]::text[] AS permissions
      `,
      [
        createUserId(),
        input.name,
        input.email,
        input.passwordHash,
        input.avatar ?? null,
      ],
    );

    const row = rows[0];

    return row ? toUser(row) : null;
  },

  async findById(id: string): Promise<User | null> {
    const rows = await query<UserRow>(
      `
        ${userSelect}
        WHERE u.id = $1
        ${userGroupBy}
      `,
      [id],
    );

    const row = rows[0];

    return row ? toUser(row) : null;
  },

  async findByEmail(email: string): Promise<User | null> {
    const rows = await query<UserRow>(
      `
        ${userSelect}
        WHERE u.email = $1
        ${userGroupBy}
      `,
      [email],
    );

    const row = rows[0];

    return row ? toUser(row) : null;
  },

  async findByEmailForAuth(
    email: string,
  ): Promise<UserWithPasswordHash | null> {
    const rows = await query<UserAuthRow>(
      `
        SELECT
          u.id,
          u.name,
          u.email,
          u.password AS "passwordHash",
          u.avatar,
          u.role,
          u."createdAt",
          u."updatedAt",
          COALESCE(
            array_remove(array_agg(up.permission ORDER BY up.permission), NULL),
            ARRAY[]::text[]
          ) AS permissions
        FROM "User" u
        LEFT JOIN "UserPermission" up ON up."userId" = u.id
        WHERE u.email = $1
        ${userGroupBy},
          u.password
      `,
      [email],
    );

    const row = rows[0];

    return row ? toUserWithPasswordHash(row) : null;
  },

  async findByIdForAuth(id: string): Promise<UserWithPasswordHash | null> {
    const rows = await query<UserAuthRow>(
      `
        SELECT
          u.id,
          u.name,
          u.email,
          u.password AS "passwordHash",
          u.avatar,
          u.role,
          u."createdAt",
          u."updatedAt",
          COALESCE(
            array_remove(array_agg(up.permission ORDER BY up.permission), NULL),
            ARRAY[]::text[]
          ) AS permissions
        FROM "User" u
        LEFT JOIN "UserPermission" up ON up."userId" = u.id
        WHERE u.id = $1
        ${userGroupBy},
          u.password
      `,
      [id],
    );

    const row = rows[0];

    return row ? toUserWithPasswordHash(row) : null;
  },

  async updatePasswordHash(id: string, passwordHash: string): Promise<User> {
    const rows = await query<UserRow>(
      `
        UPDATE "User"
        SET password = $2,
            "updatedAt" = NOW()
        WHERE id = $1
        RETURNING
          id,
          name,
          email,
          avatar,
          role,
          "createdAt",
          "updatedAt",
          ARRAY[]::text[] AS permissions
      `,
      [id, passwordHash],
    );

    const updated = rows[0] as UserRow;
    const permissions = await this.findPermissionsByUserId(id);
    return toUser({ ...updated, permissions });
  },

  async update(id: string, input: UpdateUserInput): Promise<User | null> {
    const assignments: string[] = [];
    const values: Array<string> = [id];

    function addAssignment(column: string, value: string): void {
      values.push(value);
      assignments.push(`${column} = $${values.length}`);
    }

    if (input.name !== undefined) {
      addAssignment("name", input.name);
    }

    if (input.email !== undefined) {
      addAssignment("email", input.email);
    }

    if (input.role !== undefined) {
      addAssignment("role", input.role);
    }

    if (assignments.length > 0) {
      await query(
        `
          UPDATE "User"
          SET
            ${assignments.join(",\n            ")},
            "updatedAt" = NOW()
          WHERE id = $1
        `,
        values,
      );
    }

    if (input.permissions !== undefined) {
      await this.setPermissions(id, input.permissions);
    }

    return this.findById(id);
  },

  async delete(id: string): Promise<User | null> {
    const user = await this.findById(id);

    if (!user) {
      return null;
    }

    await query(
      `
        DELETE FROM "User"
        WHERE id = $1
      `,
      [id],
    );

    return user;
  },

  async findMany(): Promise<User[]> {
    const rows = await query<UserRow>(`
      ${userSelect}
      ${userGroupBy}
      ORDER BY u."createdAt" DESC
    `);

    return rows.map(toUser);
  },

  async findPermissionsByUserId(userId: string): Promise<Permission[]> {
    const rows = await query<{ permission: string }>(
      `
        SELECT permission
        FROM "UserPermission"
        WHERE "userId" = $1
        ORDER BY permission
      `,
      [userId],
    );

    return rows.map((row) => row.permission).filter(isPermission);
  },

  async setPermissions(userId: string, permissions: Permission[]): Promise<void> {
    await query(
      `
        DELETE FROM "UserPermission"
        WHERE "userId" = $1
      `,
      [userId],
    );

    await Promise.all(
      permissions.map((permission) =>
        query(
          `
            INSERT INTO "UserPermission" (
              id,
              "userId",
              permission,
              "createdAt"
            )
            VALUES ($1, $2, $3, NOW())
            ON CONFLICT ("userId", permission) DO NOTHING
          `,
          [createPermissionId(), userId, permission],
        ),
      ),
    );
  },

  async count(): Promise<number> {
    const rows = await query<{ count: string }>(`
      SELECT COUNT(*) AS count
      FROM "User"
    `);

    return Number(rows[0]?.count ?? 0);
  },
};
