import type { Permission } from "@glide/shared";
import type { RequestHandler } from "express";
import type { User } from "../user/user.types.js";

export function isAdmin(user: User | undefined): boolean {
  return user?.role === "admin";
}

export function hasPermission(
  user: User | undefined,
  permission: Permission,
): boolean {
  return isAdmin(user) || Boolean(user?.permissions.includes(permission));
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
