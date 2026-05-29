import {
  EMAIL_PROVIDERS,
  type EmailProvider,
  type ProviderConfigMap,
  type UpdateEmailSettingsInput,
} from "./email.types.js";

type ValidationResult =
  | { success: true; data: UpdateEmailSettingsInput }
  | { success: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isProvider(value: unknown): value is EmailProvider {
  return (
    typeof value === "string" &&
    (EMAIL_PROVIDERS as readonly string[]).includes(value)
  );
}

function nullableString(value: unknown): string | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  if (typeof value !== "string") {
    throw new Error("expected string");
  }

  return value.trim() || null;
}

function optionalString(value: unknown): string | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "string") {
    throw new Error("expected string");
  }

  return value;
}

function optionalNumber(value: unknown): number | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string") {
    const parsed = Number(value);

    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  throw new Error("expected number");
}

function optionalBoolean(value: unknown): boolean | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value === "boolean") {
    return value;
  }

  throw new Error("expected boolean");
}

function validateSmtp(
  value: unknown,
): Partial<ProviderConfigMap["smtp"]> | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (!isRecord(value)) {
    throw new Error("smtp must be an object");
  }

  return {
    ...(value.host !== undefined ? { host: optionalString(value.host) ?? "" } : {}),
    ...(value.port !== undefined ? { port: optionalNumber(value.port) ?? 587 } : {}),
    ...(value.secure !== undefined
      ? { secure: optionalBoolean(value.secure) ?? false }
      : {}),
    ...(value.username !== undefined
      ? { username: optionalString(value.username) ?? "" }
      : {}),
    ...(value.password !== undefined
      ? { password: optionalString(value.password) ?? "" }
      : {}),
  };
}

function validateApiKeyConfig(
  value: unknown,
  label: string,
): { apiKey: string } | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (!isRecord(value)) {
    throw new Error(`${label} must be an object`);
  }

  if (value.apiKey === undefined) {
    return undefined;
  }

  const apiKey = optionalString(value.apiKey);

  if (apiKey === undefined) {
    return undefined;
  }

  return { apiKey };
}

const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateFromAddress(value: unknown): string | null {
  const normalized = nullableString(value);

  if (normalized === null) {
    return null;
  }

  if (!emailRegex.test(normalized)) {
    throw new Error("fromAddress must be a valid email address");
  }

  return normalized;
}

export function validateUpdateEmailSettings(body: unknown): ValidationResult {
  if (!isRecord(body)) {
    return { success: false, error: "Body must be an object" };
  }

  try {
    const enabled =
      body.enabled === undefined ? false : optionalBoolean(body.enabled) ?? false;

    let provider: EmailProvider | null = null;

    if (body.provider !== null && body.provider !== undefined && body.provider !== "") {
      if (!isProvider(body.provider)) {
        throw new Error(`provider must be one of ${EMAIL_PROVIDERS.join(", ")}`);
      }

      provider = body.provider;
    }

    if (enabled && !provider) {
      throw new Error("provider is required when email is enabled");
    }

    const fromAddress = validateFromAddress(body.fromAddress);

    if (enabled && !fromAddress) {
      throw new Error("fromAddress is required when email is enabled");
    }

    const smtp =
      body.smtp !== undefined ? validateSmtp(body.smtp) : undefined;
    const resend =
      body.resend !== undefined
        ? validateApiKeyConfig(body.resend, "resend")
        : undefined;
    const sendgrid =
      body.sendgrid !== undefined
        ? validateApiKeyConfig(body.sendgrid, "sendgrid")
        : undefined;

    return {
      success: true,
      data: {
        enabled,
        provider,
        fromAddress,
        fromName: nullableString(body.fromName),
        ...(smtp !== undefined ? { smtp } : {}),
        ...(resend !== undefined ? { resend } : {}),
        ...(sendgrid !== undefined ? { sendgrid } : {}),
      },
    };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "invalid email settings",
    };
  }
}

export function validateTestEmailTarget(
  body: unknown,
): { success: true; to: string } | { success: false; error: string } {
  if (!isRecord(body)) {
    return { success: false, error: "Body must be an object" };
  }

  const to = body.to;

  if (typeof to !== "string" || !emailRegex.test(to)) {
    return { success: false, error: "to must be a valid email address" };
  }

  return { success: true, to };
}
