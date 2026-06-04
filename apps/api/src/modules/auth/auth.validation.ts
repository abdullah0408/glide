import { z } from "zod/v4";
import type {
  ChangePasswordInput,
  LoginInput,
  SetupRootInput,
} from "./auth.types.js";

type ValidationResult<T> =
  | {
      success: true;
      data: T;
    }
  | {
      success: false;
      error: string;
    };

const COMMON_PASSWORDS = new Set([
  "password",
  "password123",
  "password123!",
  "admin123",
  "administrator",
  "qwerty123",
  "letmein123",
  "welcome123",
  "changeme123",
  "glidepassword",
]);

const emailSchema = z.preprocess(
  (value) => (value === undefined ? "" : value),
  z
    .string({ error: "email must be a string" })
    .trim()
    .toLowerCase()
    .min(1, { error: "email is required" })
    .max(254, { error: "email is too long" })
    .pipe(z.email({ error: "email must be valid" })),
);

const nameSchema = z.preprocess(
  (value) => (value === undefined ? "" : value),
  z
    .string({ error: "name must be a string" })
    .trim()
    .min(1, { error: "name is required" })
    .max(80, { error: "name is too long" }),
);

const passwordStringSchema = z.preprocess(
  (value) => (value === undefined ? "" : value),
  z.string({ error: "password must be a string" }),
);
const currentPasswordSchema = z.preprocess(
  (value) => (value === undefined ? "" : value),
  z
    .string({ error: "current password must be a string" })
    .min(1, { error: "current password is required" }),
);

function passwordStrengthSchema(
  context: { email?: string; name?: string } = {},
): z.ZodType<string> {
  return z.preprocess(
    (value) => (value === undefined ? "" : value),
    z.string({ error: "password must be a string" }).superRefine((password, ctx) => {
      const error = passwordStrengthError(password, context);

      if (error) {
        ctx.addIssue({ code: "custom", message: error });
      }
    }),
  );
}

export function passwordStrengthError(
  password: string,
  context: { email?: string; name?: string } = {},
): string | null {
  if (!password) {
    return "password is required";
  }

  if (password.length < 12) {
    return "password must be at least 12 characters";
  }

  if (password.length > 128) {
    return "password must be 128 characters or fewer";
  }

  if (password !== password.trim()) {
    return "password cannot start or end with whitespace";
  }

  const normalized = password.toLowerCase();

  if (COMMON_PASSWORDS.has(normalized)) {
    return "password is too common";
  }

  const emailLocalPart = context.email?.split("@")[0]?.toLowerCase();
  if (emailLocalPart && emailLocalPart.length >= 4) {
    if (normalized.includes(emailLocalPart)) {
      return "password cannot contain the email name";
    }
  }

  const compactName = context.name?.replace(/\s+/g, "").toLowerCase();
  if (compactName && compactName.length >= 4 && normalized.includes(compactName)) {
    return "password cannot contain the account name";
  }

  const categories = [
    /[a-z]/.test(password),
    /[A-Z]/.test(password),
    /\d/.test(password),
    /[^A-Za-z0-9]/.test(password),
  ].filter(Boolean).length;

  if (password.length < 20 && categories < 3) {
    return "password must use at least 3 character types or be 20+ characters";
  }

  return null;
}

export function validateSetupRoot(body: unknown): ValidationResult<SetupRootInput> {
  const baseSchema = z.object({
    name: nameSchema,
    email: emailSchema,
    password: passwordStringSchema,
  });

  const parsed = baseSchema.safeParse(body);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input",
    };
  }

  const password = passwordStrengthSchema({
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
      ...parsed.data,
      password: password.data,
    },
  };
}

export function validateLogin(body: unknown): ValidationResult<LoginInput> {
  const schema = z.object({
    email: emailSchema,
    password: z
      .string({ error: "password must be a string" })
      .min(1, { error: "password is required" })
      .max(1024, { error: "password is too long" }),
  });

  const parsed = schema.safeParse(body);
  return parsed.success
    ? { success: true, data: parsed.data }
    : {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Invalid input",
      };
}

export function validateChangePassword(
  body: unknown,
  context: { email: string; name: string },
): ValidationResult<ChangePasswordInput> {
  const baseSchema = z
    .object({
      currentPassword: currentPasswordSchema,
      newPassword: passwordStrengthSchema(context),
    })
    .refine((input) => input.currentPassword !== input.newPassword, {
      error: "new password must be different",
    });
  const parsed = baseSchema.safeParse(body);

  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input",
    };
  }

  return { success: true, data: parsed.data };
}
