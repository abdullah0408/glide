import { isPermission, type Permission } from "@glide/shared";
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

function normalizePermissions(value: unknown): Permission[] {
  if (value === undefined) {
    return [];
  }

  if (!Array.isArray(value)) {
    throw new Error("permissions must be an array");
  }

  const permissions: Permission[] = [];

  for (const item of [...new Set(value)]) {
    if (!isPermission(item)) {
      throw new Error(`Invalid permission: ${String(item)}`);
    }

    permissions.push(item);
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

    const permissions = normalizePermissions(data.permissions);
    const avatar = readOptionalString(data, "avatar")?.trim();

    return {
      success: true,
      data: {
        name,
        email,
        password,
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

    if (data.permissions !== undefined) {
      input.permissions = normalizePermissions(data.permissions);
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
