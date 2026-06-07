export const USER_ROLES = ["admin", "user"] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const PERMISSIONS = [
  "projects:view",
  "projects:create",
  "projects:edit",
  "projects:delete",
  "projects:deploy",
  "domains:view",
  "domains:create",
  "domains:edit",
  "domains:delete",
  "domains:retry",
  "logs:view",
  "github:view",
  "github:connect",
  "github:edit",
  "marketplace:view",
  "marketplace:install",
  "users:view",
  "users:create",
  "users:edit",
  "users:delete",
  "users:permissions:edit",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const PROJECT_PERMISSIONS = [
  "project:view",
  "project:edit",
  "project:deploy",
  "project:redeploy",
  "project:rollback",
  "project:logs:view",
  "project:domains:manage",
  "project:resources:manage",
] as const;

export type ProjectPermission = (typeof PROJECT_PERMISSIONS)[number];

export const USER_ASSIGNABLE_PERMISSIONS = PERMISSIONS;

export type UserAssignablePermission = Permission;

export function isUserRole(value: unknown): value is UserRole {
  return (
    typeof value === "string" &&
    (USER_ROLES as readonly string[]).includes(value)
  );
}

export function isPermission(value: unknown): value is Permission {
  return (
    typeof value === "string" &&
    (PERMISSIONS as readonly string[]).includes(value)
  );
}

export function isProjectPermission(
  value: unknown,
): value is ProjectPermission {
  return (
    typeof value === "string" &&
    (PROJECT_PERMISSIONS as readonly string[]).includes(value)
  );
}
