import { z } from "zod/v4";
import {
  EMAIL_PROVIDERS,
  type EmailProvider,
  type ProviderConfigMap,
  type UpdateEmailSettingsInput,
} from "./email.types.js";

type ValidationResult<T> =
  | {
      success: true;
      data: T;
    }
  | {
      success: false;
      error: string;
    };

const nullableStringSchema = z
  .union([z.string({ error: "expected string" }), z.null()])
  .optional()
  .transform((value) => {
    if (value === undefined || value === null || value === "") {
      return null;
    }

    return value.trim() || null;
  });

const optionalStringSchema = z
  .string({ error: "expected string" })
  .optional();

const optionalNumberSchema = z
  .union([z.number(), z.string()])
  .optional()
  .transform((value) => {
    if (value === undefined) {
      return undefined;
    }

    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      throw new Error("expected number");
    }

    return parsed;
  });

const optionalBooleanSchema = z
  .boolean({ error: "expected boolean" })
  .optional();

const smtpSchema = z
  .object(
    {
      host: optionalStringSchema,
      port: optionalNumberSchema,
      secure: optionalBooleanSchema,
      username: optionalStringSchema,
      password: optionalStringSchema,
    },
    { error: "smtp must be an object" },
  )
  .partial()
  .transform((value): Partial<ProviderConfigMap["smtp"]> => ({
    ...(value.host !== undefined ? { host: value.host ?? "" } : {}),
    ...(value.port !== undefined ? { port: value.port ?? 587 } : {}),
    ...(value.secure !== undefined ? { secure: value.secure ?? false } : {}),
    ...(value.username !== undefined ? { username: value.username ?? "" } : {}),
    ...(value.password !== undefined ? { password: value.password ?? "" } : {}),
  }));

const apiKeyConfigSchema = (label: string) =>
  z
    .object(
      {
        apiKey: optionalStringSchema,
      },
      { error: `${label} must be an object` },
    )
    .transform((value) =>
      value.apiKey === undefined ? undefined : { apiKey: value.apiKey },
    );

const emailAddressSchema = nullableStringSchema.refine(
  (value) => value === null || z.email().safeParse(value).success,
  { error: "fromAddress must be a valid email address" },
);

export function validateUpdateEmailSettings(
  body: unknown,
): ValidationResult<UpdateEmailSettingsInput> {
  const schema = z
    .object({
      enabled: z.boolean({ error: "expected boolean" }).optional().default(false),
      provider: z
        .union([
          z.enum(EMAIL_PROVIDERS, {
            error: `provider must be one of ${EMAIL_PROVIDERS.join(", ")}`,
          }),
          z.literal(""),
          z.null(),
        ])
        .optional()
        .transform((value): EmailProvider | null =>
          value === undefined || value === null || value === "" ? null : value,
        ),
      fromAddress: emailAddressSchema,
      fromName: nullableStringSchema,
      smtp: smtpSchema.optional(),
      resend: apiKeyConfigSchema("resend").optional(),
      sendgrid: apiKeyConfigSchema("sendgrid").optional(),
    })
    .superRefine((input, ctx) => {
      if (input.enabled && !input.provider) {
        ctx.addIssue({
          code: "custom",
          message: "provider is required when email is enabled",
        });
      }

      if (input.enabled && !input.fromAddress) {
        ctx.addIssue({
          code: "custom",
          message: "fromAddress is required when email is enabled",
        });
      }
    });

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input",
    };
  }

  return {
    success: true,
    data: {
      enabled: parsed.data.enabled,
      provider: parsed.data.provider,
      fromAddress: parsed.data.fromAddress,
      fromName: parsed.data.fromName,
      ...(parsed.data.smtp !== undefined ? { smtp: parsed.data.smtp } : {}),
      ...(parsed.data.resend !== undefined ? { resend: parsed.data.resend } : {}),
      ...(parsed.data.sendgrid !== undefined
        ? { sendgrid: parsed.data.sendgrid }
        : {}),
    },
  };
}

export function validateTestEmailTarget(
  body: unknown,
): { success: true; to: string } | { success: false; error: string } {
  const schema = z.object({
    to: z.email({ error: "to must be a valid email address" }),
  });

  const parsed = schema.safeParse(body);
  return parsed.success
    ? { success: true, to: parsed.data.to }
    : {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Invalid input",
      };
}
