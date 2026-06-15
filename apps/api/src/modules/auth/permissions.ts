import type { Permission, ProjectPermission } from "@glide/shared";
import type { RequestHandler } from "express";
import type { User } from "../user/user.types.js";

const PROJECT_PERMISSION_GLOBAL_FALLBACKS: Record<
  ProjectPermission,
  Permission
> = {
  "project:view": "projects:view",
  "project:edit": "projects:edit",
  "project:deploy": "projects:deploy",
  "project:redeploy": "projects:deploy",
  "project:rollback": "projects:deploy",
  "project:logs:view": "logs:view",
  "project:domains:manage": "domains:edit",
  "project:resources:manage": "marketplace:install",
};

export type ProjectPermissionGrant = {
  projectId: string;
  permission: ProjectPermission;
};

export function isAdmin(user: User | undefined): boolean {
  return user?.role === "admin";
}

export function hasPermission(
  user: User | undefined,
  permission: Permission,
): boolean {
  return isAdmin(user) || Boolean(user?.permissions.includes(permission));
}

export function hasProjectPermission(
  user: User | undefined,
  projectId: string,
  permission: ProjectPermission,
  grants: ProjectPermissionGrant[] = [],
): boolean {
  if (isAdmin(user)) {
    return true;
  }

  if (hasPermission(user, PROJECT_PERMISSION_GLOBAL_FALLBACKS[permission])) {
    return true;
  }

  return grants.some(
    (grant) =>
      grant.projectId === projectId &&
      grant.permission === permission &&
      Boolean(user),
  );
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

export function requireAnyPermission(
  permissions: readonly Permission[],
): RequestHandler {
  return (request, response, next) => {
    if (
      !permissions.some((permission) =>
        hasPermission(request.auth?.user, permission),
      )
    ) {
      response.status(403).json({ error: "Permission denied" });
      return;
    }

    next();
  };
}
