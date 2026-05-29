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

function asRecord(body: unknown): Record<string, unknown> {
  return typeof body === "object" && body !== null
    ? (body as Record<string, unknown>)
    : {};
}

function readString(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  return typeof value === "string" ? value : "";
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function validateEmail(email: string): string | null {
  if (!email) {
    return "email is required";
  }

  if (email.length > 254) {
    return "email is too long";
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return "email must be valid";
  }

  return null;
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
  const data = asRecord(body);
  const name = readString(data, "name").trim();
  const email = normalizeEmail(readString(data, "email"));
  const password = readString(data, "password");

  if (!name) {
    return { success: false, error: "name is required" };
  }

  if (name.length > 80) {
    return { success: false, error: "name is too long" };
  }

  const emailError = validateEmail(email);
  if (emailError) {
    return { success: false, error: emailError };
  }

  const passwordError = passwordStrengthError(password, { email, name });
  if (passwordError) {
    return { success: false, error: passwordError };
  }

  return {
    success: true,
    data: {
      name,
      email,
      password,
    },
  };
}

export function validateLogin(body: unknown): ValidationResult<LoginInput> {
  const data = asRecord(body);
  const email = normalizeEmail(readString(data, "email"));
  const password = readString(data, "password");

  const emailError = validateEmail(email);
  if (emailError) {
    return { success: false, error: emailError };
  }

  if (!password) {
    return { success: false, error: "password is required" };
  }

  if (password.length > 1024) {
    return { success: false, error: "password is too long" };
  }

  return {
    success: true,
    data: {
      email,
      password,
    },
  };
}

export function validateChangePassword(
  body: unknown,
  context: { email: string; name: string },
): ValidationResult<ChangePasswordInput> {
  const data = asRecord(body);
  const currentPassword = readString(data, "currentPassword");
  const newPassword = readString(data, "newPassword");

  if (!currentPassword) {
    return { success: false, error: "current password is required" };
  }

  const passwordError = passwordStrengthError(newPassword, context);
  if (passwordError) {
    return { success: false, error: passwordError };
  }

  if (currentPassword === newPassword) {
    return { success: false, error: "new password must be different" };
  }

  return {
    success: true,
    data: {
      currentPassword,
      newPassword,
    },
  };
}
