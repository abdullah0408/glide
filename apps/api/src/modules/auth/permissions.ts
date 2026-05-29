import type { Permission, UserRole } from "@glide/shared";
import type { RequestHandler } from "express";
import type { User } from "../user/user.types.js";

export function isSuperAdmin(user: User | undefined): boolean {
  return user?.role === "super_admin";
}

export function hasPermission(
  user: User | undefined,
  permission: Permission,
): boolean {
  return isSuperAdmin(user) || Boolean(user?.permissions.includes(permission));
}

export function requirePermission(permission: Permission): RequestHandler {
  return (request, response, next) => {
    if (!hasPermission(request.auth?.user, permission)) {
      response.status(403).json({ error: "Permission denied" });
      return;
    }

    next();
  };
}

export function createPermissionForRole(
  role: Exclude<UserRole, "super_admin">,
): Permission {
  return role === "sub_admin" ? "sub_admins:create" : "users:create";
}

export function viewPermissionForRole(role: UserRole): Permission | null {
  if (role === "super_admin") {
    return null;
  }

  return role === "sub_admin" ? "sub_admins:view" : "users:view";
}

export function editPermissionForRole(role: UserRole): Permission | null {
  if (role === "super_admin") {
    return null;
  }

  return role === "sub_admin" ? "sub_admins:edit" : "users:edit";
}

export function deletePermissionForRole(role: UserRole): Permission | null {
  if (role === "super_admin") {
    return null;
  }

  return role === "sub_admin" ? "sub_admins:delete" : "users:delete";
}

export function permissionsEditPermissionForRole(
  role: UserRole,
): Permission | null {
  if (role === "super_admin") {
    return null;
  }

  return role === "sub_admin"
    ? "sub_admins:permissions:edit"
    : "users:permissions:edit";
}
