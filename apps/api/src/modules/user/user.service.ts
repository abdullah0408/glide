import type { Permission } from "@glide/shared";
import { hashPassword } from "../../utils/password.js";
import { hasPermission, isAdmin } from "../auth/permissions.js";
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
        | "admin_protected"
        | "user_exists"
        | "user_not_found"
        | "escalation";
    };

function canActorAssignPermissions(
  actor: User,
  permissions: Permission[],
): boolean {
  if (isAdmin(actor)) return true;
  return permissions.every((p) => actor.permissions.includes(p));
}

export const userService = {
  async createUser(
    input: CreateUserInput,
    actor: User,
  ): Promise<UserMutationResult> {
    if (!hasPermission(actor, "users:create")) {
      return { ok: false, reason: "forbidden" };
    }

    if (input.permissions.length > 0) {
      if (!hasPermission(actor, "users:permissions:edit")) {
        return { ok: false, reason: "forbidden" };
      }

      if (!canActorAssignPermissions(actor, input.permissions)) {
        return { ok: false, reason: "escalation" };
      }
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
      role: "user",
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

    if (target.role === "admin") {
      return { ok: false, reason: "admin_protected" };
    }

    if (input.permissions !== undefined && actor.id === target.id) {
      return { ok: false, reason: "self_permission_change" };
    }

    const changesIdentity = input.name !== undefined || input.email !== undefined;
    const changesPermissions = input.permissions !== undefined;

    if (changesIdentity && !hasPermission(actor, "users:edit")) {
      return { ok: false, reason: "forbidden" };
    }

    if (changesPermissions) {
      if (!hasPermission(actor, "users:permissions:edit")) {
        return { ok: false, reason: "forbidden" };
      }

      if (!canActorAssignPermissions(actor, input.permissions!)) {
        return { ok: false, reason: "escalation" };
      }
    }

    if (input.email) {
      const existing = await userRepository.findByEmail(input.email);

      if (existing && existing.id !== target.id) {
        return { ok: false, reason: "user_exists" };
      }
    }

    const user = await userRepository.update(id, input);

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

    if (target.role === "admin") {
      return { ok: false, reason: "admin_protected" };
    }

    if (actor.id === target.id) {
      return { ok: false, reason: "self_permission_change" };
    }

    if (!hasPermission(actor, "users:delete")) {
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
    if (!isAdmin(actor) && !hasPermission(actor, "users:view") && actor.id !== id) {
      return null;
    }

    return userRepository.findById(id);
  },

  async getUsers(actor: User): Promise<User[]> {
    if (!isAdmin(actor) && !hasPermission(actor, "users:view")) {
      return [actor];
    }

    return userRepository.findMany();
  },
};
