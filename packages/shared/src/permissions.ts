export const USER_ROLES = ["super_admin", "sub_admin", "user"] as const;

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
  "sub_admins:view",
  "sub_admins:create",
  "sub_admins:edit",
  "sub_admins:delete",
  "sub_admins:permissions:edit",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const USER_ASSIGNABLE_PERMISSIONS = [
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
] as const satisfies readonly Permission[];

export type UserAssignablePermission =
  (typeof USER_ASSIGNABLE_PERMISSIONS)[number];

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
