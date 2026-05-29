import {
  isPermission,
  isUserRole,
  USER_ASSIGNABLE_PERMISSIONS,
  type Permission,
  type UserRole,
} from "@glide/shared";
import { passwordStrengthError } from "../auth/auth.validation.js";
import type { CreateUserInput, UpdateUserInput } from "./user.types.js";

type ValidationResult<T> =
  | {
      success: true;
      data: T;
    }
  | {
      success: false;
      error: string;
    };

const userAssignablePermissionSet = new Set<string>(
  USER_ASSIGNABLE_PERMISSIONS,
);

function asRecord(body: unknown): Record<string, unknown> {
  return typeof body === "object" && body !== null
    ? (body as Record<string, unknown>)
    : {};
}

function readOptionalString(
  body: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = body[key];
  return typeof value === "string" ? value : undefined;
}

function requiredString(
  body: Record<string, unknown>,
  key: string,
): string {
  const value = readOptionalString(body, key)?.trim() ?? "";

  if (!value) {
    throw new Error(`${key} is required`);
  }

  return value;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function validateEmail(email: string): void {
  if (email.length > 254) {
    throw new Error("email is too long");
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("email must be valid");
  }
}

function normalizeName(value: string): string {
  const name = value.trim();

  if (!name) {
    throw new Error("name is required");
  }

  if (name.length > 80) {
    throw new Error("name is too long");
  }

  return name;
}

function normalizeRole(value: unknown): Exclude<UserRole, "super_admin"> {
  if (!isUserRole(value) || value === "super_admin") {
    throw new Error("role must be sub_admin or user");
  }

  return value;
}

function normalizePermissions(
  value: unknown,
  role: CreateUserInput["role"],
): Permission[] {
  if (value === undefined) {
    return [];
  }

  if (!Array.isArray(value)) {
    throw new Error("permissions must be an array");
  }

  const permissions: Permission[] = [];

  for (const item of [...new Set(value)]) {
    const permission = item;

    if (!isPermission(permission)) {
      throw new Error(`Invalid permission: ${String(permission)}`);
    }

    if (role === "user" && !userAssignablePermissionSet.has(permission)) {
      throw new Error(`Permission is not assignable to users: ${permission}`);
    }

    permissions.push(permission);
  }

  return permissions;
}

export function validateCreateUser(
  body: unknown,
): ValidationResult<CreateUserInput> {
  const data = asRecord(body);

  try {
    const name = normalizeName(requiredString(data, "name"));
    const email = normalizeEmail(requiredString(data, "email"));
    validateEmail(email);

    const password = readOptionalString(data, "password") ?? "";
    const passwordError = passwordStrengthError(password, { email, name });

    if (passwordError) {
      throw new Error(passwordError);
    }

    const role = normalizeRole(data.role ?? "user");
    const permissions = normalizePermissions(data.permissions, role);
    const avatar = readOptionalString(data, "avatar")?.trim();

    return {
      success: true,
      data: {
        name,
        email,
        password,
        role,
        permissions,
        ...(avatar ? { avatar } : {}),
      },
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "invalid user",
    };
  }
}

export function validateUpdateUser(
  body: unknown,
): ValidationResult<UpdateUserInput> {
  const data = asRecord(body);
  const input: UpdateUserInput = {};

  try {
    if (data.name !== undefined) {
      input.name = normalizeName(requiredString(data, "name"));
    }

    if (data.email !== undefined) {
      const email = normalizeEmail(requiredString(data, "email"));
      validateEmail(email);
      input.email = email;
    }

    const role =
      data.role === undefined ? undefined : normalizeRole(data.role);

    if (role !== undefined) {
      input.role = role;
    }

    if (data.permissions !== undefined) {
      input.permissions = normalizePermissions(
        data.permissions,
        role ?? "sub_admin",
      );
    }

    if (Object.keys(input).length === 0) {
      return { success: false, error: "At least one field is required" };
    }

    return {
      success: true,
      data: input,
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "invalid user update",
    };
  }
}
