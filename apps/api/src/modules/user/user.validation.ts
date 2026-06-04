import { PERMISSIONS, type Permission } from "@glide/shared";
import { z } from "zod/v4";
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

const nameSchema = z
  .string({ error: "name must be a string" })
  .trim()
  .min(1, { error: "name is required" })
  .max(80, { error: "name is too long" });

const emailSchema = z
  .string({ error: "email must be a string" })
  .trim()
  .toLowerCase()
  .min(1, { error: "email is required" })
  .max(254, { error: "email is too long" })
  .pipe(z.email({ error: "email must be valid" }));

const permissionSchema = z.enum(PERMISSIONS, {
  error: (issue) => `Invalid permission: ${String(issue.input)}`,
});

const permissionsArraySchema = z
  .array(permissionSchema, { error: "permissions must be an array" })
  .transform((permissions) => [...new Set(permissions)] as Permission[]);

const createPermissionsSchema = permissionsArraySchema
  .optional()
  .transform((permissions) => permissions ?? []);

function passwordSchema(context: { email: string; name: string }): z.ZodType<string> {
  return z.string({ error: "password must be a string" }).superRefine(
    (password, ctx) => {
      const error = passwordStrengthError(password, context);

      if (error) {
        ctx.addIssue({ code: "custom", message: error });
      }
    },
  );
}

export function validateCreateUser(
  body: unknown,
): ValidationResult<CreateUserInput> {
  const baseSchema = z.object({
    name: nameSchema,
    email: emailSchema,
    password: z.string({ error: "password must be a string" }),
    permissions: createPermissionsSchema,
    avatar: z
      .string({ error: "avatar must be a string" })
      .trim()
      .optional(),
  });

  const parsed = baseSchema.safeParse(body);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input",
    };
  }

  const password = passwordSchema({
    email: parsed.data.email,
    name: parsed.data.name,
  }).safeParse(parsed.data.password);

  if (!password.success) {
    return {
      success: false,
      error: password.error.issues[0]?.message ?? "Invalid input",
    };
  }

  return {
    success: true,
    data: {
      name: parsed.data.name,
      email: parsed.data.email,
      password: password.data,
      permissions: parsed.data.permissions,
      ...(parsed.data.avatar ? { avatar: parsed.data.avatar } : {}),
    },
  };
}

export function validateUpdateUser(
  body: unknown,
): ValidationResult<UpdateUserInput> {
  const schema = z
    .object({
      name: nameSchema.optional(),
      email: emailSchema.optional(),
      permissions: permissionsArraySchema.optional(),
    })
    .refine((input) => Object.keys(input).length > 0, {
      error: "At least one field is required",
    });

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input",
    };
  }

  const input: UpdateUserInput = {};
  if (parsed.data.name !== undefined) input.name = parsed.data.name;
  if (parsed.data.email !== undefined) input.email = parsed.data.email;
  if (parsed.data.permissions !== undefined) {
    input.permissions = parsed.data.permissions;
  }

  return { success: true, data: input };
}
