import {
  USER_ASSIGNABLE_PERMISSIONS,
  type Permission,
  type UserRole,
} from "@glide/shared";
import { hashPassword } from "../../utils/password.js";
import {
  createPermissionForRole,
  deletePermissionForRole,
  editPermissionForRole,
  hasPermission,
  isSuperAdmin,
  permissionsEditPermissionForRole,
  viewPermissionForRole,
} from "../auth/permissions.js";
import { emailDispatcher } from "../email/email.dispatcher.js";
import { userRepository } from "./user.repository.js";
import type { CreateUserInput, UpdateUserInput, User } from "./user.types.js";

type UserMutationResult =
  | {
      ok: true;
      user: User;
    }
  | {
      ok: false;
      reason:
        | "forbidden"
        | "self_permission_change"
        | "super_admin_protected"
        | "user_exists"
        | "user_not_found";
    };

const userAssignablePermissionSet = new Set<string>(
  USER_ASSIGNABLE_PERMISSIONS,
);

function permissionAllowedForRole(
  permission: Permission,
  role: Exclude<UserRole, "super_admin">,
): boolean {
  return role === "sub_admin" || userAssignablePermissionSet.has(permission);
}

function permissionsAllowedForRole(
  permissions: Permission[],
  role: Exclude<UserRole, "super_admin">,
): boolean {
  return permissions.every((permission) =>
    permissionAllowedForRole(permission, role),
  );
}

function canViewRole(actor: User, role: UserRole): boolean {
  if (isSuperAdmin(actor)) {
    return true;
  }

  if (role === "super_admin") {
    return false;
  }

  const permissions = [
    viewPermissionForRole(role),
    editPermissionForRole(role),
    deletePermissionForRole(role),
    permissionsEditPermissionForRole(role),
    createPermissionForRole(role),
  ];

  return permissions.some(
    (permission) => permission && hasPermission(actor, permission),
  );
}

function canCreateRole(
  actor: User,
  role: Exclude<UserRole, "super_admin">,
): boolean {
  return hasPermission(actor, createPermissionForRole(role));
}

function canEditRole(actor: User, role: UserRole): boolean {
  const permission = editPermissionForRole(role);
  return Boolean(permission && hasPermission(actor, permission));
}

function canDeleteRole(actor: User, role: UserRole): boolean {
  const permission = deletePermissionForRole(role);
  return Boolean(permission && hasPermission(actor, permission));
}

function canEditPermissionsForRole(actor: User, role: UserRole): boolean {
  const permission = permissionsEditPermissionForRole(role);
  return Boolean(permission && hasPermission(actor, permission));
}

function visibleToActor(actor: User, user: User): boolean {
  return actor.id === user.id || canViewRole(actor, user.role);
}

export const userService = {
  async createUser(
    input: CreateUserInput,
    actor: User,
  ): Promise<UserMutationResult> {
    if (!canCreateRole(actor, input.role)) {
      return { ok: false, reason: "forbidden" };
    }

    if (
      input.permissions.length > 0 &&
      !canEditPermissionsForRole(actor, input.role)
    ) {
      return { ok: false, reason: "forbidden" };
    }

    if (!permissionsAllowedForRole(input.permissions, input.role)) {
      return { ok: false, reason: "forbidden" };
    }

    const existingUser = await userRepository.findByEmail(input.email);

    if (existingUser) {
      return { ok: false, reason: "user_exists" };
    }

    const passwordHash = await hashPassword(input.password);
    const user = await userRepository.create({
      name: input.name,
      email: input.email,
      passwordHash,
      role: input.role,
      permissions: input.permissions,
      ...(input.avatar ? { avatar: input.avatar } : {}),
    });

    void emailDispatcher.dispatch({
      type: "user.created",
      newUser: user,
      actor,
    });

    return { ok: true, user };
  },

  async updateUser(
    id: string,
    input: UpdateUserInput,
    actor: User,
  ): Promise<UserMutationResult> {
    const target = await userRepository.findById(id);

    if (!target) {
      return { ok: false, reason: "user_not_found" };
    }

    const targetRole = target.role;

    if (targetRole === "super_admin") {
      return { ok: false, reason: "super_admin_protected" };
    }

    const changesIdentity =
      input.name !== undefined ||
      input.email !== undefined ||
      input.role !== undefined;
    const changesPermissions = input.permissions !== undefined;

    if (changesIdentity && !canEditRole(actor, targetRole)) {
      return { ok: false, reason: "forbidden" };
    }

    if (input.role && !canCreateRole(actor, input.role)) {
      return { ok: false, reason: "forbidden" };
    }

    if ((input.role || input.permissions) && actor.id === target.id) {
      return { ok: false, reason: "self_permission_change" };
    }

    const nextRole = input.role ?? targetRole;

    if (changesPermissions) {
      if (!canEditPermissionsForRole(actor, nextRole)) {
        return { ok: false, reason: "forbidden" };
      }

      if (!permissionsAllowedForRole(input.permissions ?? [], nextRole)) {
        return { ok: false, reason: "forbidden" };
      }
    }

    if (input.email) {
      const existing = await userRepository.findByEmail(input.email);

      if (existing && existing.id !== target.id) {
        return { ok: false, reason: "user_exists" };
      }
    }

    const updateInput: UpdateUserInput = { ...input };

    if (input.role !== undefined && input.permissions === undefined) {
      const role = input.role;
      updateInput.permissions = target.permissions.filter((permission) =>
        permissionAllowedForRole(permission, role),
      );
    }

    const user = await userRepository.update(id, updateInput);

    if (!user) {
      return { ok: false, reason: "user_not_found" };
    }

    void emailDispatcher.dispatch({
      type: "user.updated",
      targetUser: user,
      actor,
    });

    return { ok: true, user };
  },

  async deleteUser(id: string, actor: User): Promise<UserMutationResult> {
    const target = await userRepository.findById(id);

    if (!target) {
      return { ok: false, reason: "user_not_found" };
    }

    if (target.role === "super_admin") {
      return { ok: false, reason: "super_admin_protected" };
    }

    if (actor.id === target.id) {
      return { ok: false, reason: "self_permission_change" };
    }

    if (!canDeleteRole(actor, target.role)) {
      return { ok: false, reason: "forbidden" };
    }

    const user = await userRepository.delete(id);

    if (!user) {
      return { ok: false, reason: "user_not_found" };
    }

    void emailDispatcher.dispatch({
      type: "user.deleted",
      targetUser: user,
      actor,
    });

    return { ok: true, user };
  },

  async getUserById(id: string, actor: User): Promise<User | null> {
    const user = await userRepository.findById(id);

    if (!user || !visibleToActor(actor, user)) {
      return null;
    }

    return user;
  },

  async getUsers(actor: User): Promise<User[]> {
    const users = await userRepository.findMany();
    return users.filter((user) => visibleToActor(actor, user));
  },
};
