import { z } from "zod/v4";
import type { BackupProvider, MarketplaceResourceKind } from "./project.types.js";

type ValidationResult<T> =
  | { success: true; data: T }
  | { success: false; error: string };

const RESOURCE_KINDS = [
  "postgres",
  "mysql",
  "redis",
  "mongo",
  "minio",
  "custom",
] as const satisfies readonly MarketplaceResourceKind[];

const BACKUP_PROVIDERS = [
  "local",
  "s3",
  "r2",
  "google_drive",
] as const satisfies readonly BackupProvider[];

const requiredText = (field: string) =>
  z
    .string({ error: `${field} must be a string` })
    .trim()
    .min(1, { error: `${field} is required` });

const optionalText = (field: string) =>
  z
    .union([z.string({ error: `${field} must be a string` }), z.null()])
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      if (value === null) return null;
      const trimmed = value.trim();
      return trimmed || null;
    });

const optionalId = optionalText;

const jsonConfig = z
  .union([z.record(z.string(), z.unknown()), z.string(), z.null()])
  .optional()
  .transform((value, ctx) => {
    if (value === undefined || value === null || value === "") {
      return "{}";
    }

    if (typeof value === "string") {
      try {
        const parsed = JSON.parse(value) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          return JSON.stringify(parsed);
        }
      } catch {
        ctx.addIssue({ code: "custom", message: "config must be valid JSON" });
        return z.NEVER;
      }
    }

    if (typeof value === "object" && !Array.isArray(value)) {
      return JSON.stringify(value);
    }

    ctx.addIssue({ code: "custom", message: "config must be an object" });
    return z.NEVER;
  });

const nullablePort = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((value) => {
    if (value === undefined) return undefined;
    if (value === null || value === "") return null;
    return Number(value);
  })
  .refine(
    (value) =>
      value === undefined ||
      value === null ||
      (Number.isInteger(value) && value >= 1 && value <= 65535),
    { error: "internalPort must be an integer between 1 and 65535" },
  );

const retentionCount = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((value) => {
    if (value === undefined || value === null || value === "") return 7;
    return Number(value);
  })
  .refine((value) => Number.isInteger(value) && value >= 1 && value <= 365, {
    error: "retentionCount must be an integer between 1 and 365",
  });

const retentionDays = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((value) => {
    if (value === undefined || value === null || value === "") return 30;
    return Number(value);
  })
  .refine((value) => Number.isInteger(value) && value >= 1 && value <= 3650, {
    error: "retentionDays must be an integer between 1 and 3650",
  });

export type CreateResourceInput = {
  kind: MarketplaceResourceKind;
  name: string;
  status: string;
  internalHost: string | null;
  internalPort: number | null;
  config: string;
  backupEnabled: boolean;
};

export type UpdateResourceInput = Partial<{
  name: string;
  status: string;
  internalHost: string | null;
  internalPort: number | null;
  config: string;
  backupEnabled: boolean;
}>;

export type CreateBackupTargetInput = {
  provider: BackupProvider;
  name: string;
  config: string;
  enabled: boolean;
};

export type UpdateBackupTargetInput = Partial<CreateBackupTargetInput>;

export type CreateBackupPolicyInput = {
  targetId: string | null;
  schedule: string;
  timezone: string;
  retentionCount: number;
  retentionDays: number;
  enabled: boolean;
};

export type UpdateBackupPolicyInput = Partial<CreateBackupPolicyInput>;

export function validateCreateResource(
  body: unknown,
): ValidationResult<CreateResourceInput> {
  const schema = z
    .object({
      kind: z.enum(RESOURCE_KINDS),
      name: requiredText("name"),
      status: requiredText("status").optional().default("pending"),
      internalHost: optionalText("internalHost"),
      internalPort: nullablePort,
      config: jsonConfig,
      backupEnabled: z.boolean().optional().default(false),
    })
    .transform((input): CreateResourceInput => ({
      kind: input.kind,
      name: input.name,
      status: input.status,
      internalHost: input.internalHost ?? null,
      internalPort: input.internalPort ?? null,
      config: input.config,
      backupEnabled: input.backupEnabled,
    }));

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  return { success: true, data: parsed.data };
}

export function validateUpdateResource(
  body: unknown,
): ValidationResult<UpdateResourceInput> {
  const schema = z
    .object({
      name: requiredText("name").optional(),
      status: requiredText("status").optional(),
      internalHost: optionalText("internalHost"),
      internalPort: nullablePort,
      config: jsonConfig.optional(),
      backupEnabled: z.boolean().optional(),
    })
    .refine((input) => Object.keys(input).length > 0, {
      error: "At least one field is required",
    });

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const input: UpdateResourceInput = {};
  if (parsed.data.name !== undefined) input.name = parsed.data.name;
  if (parsed.data.status !== undefined) input.status = parsed.data.status;
  if (parsed.data.internalHost !== undefined) {
    input.internalHost = parsed.data.internalHost;
  }
  if (parsed.data.internalPort !== undefined) {
    input.internalPort = parsed.data.internalPort;
  }
  if (parsed.data.config !== undefined) input.config = parsed.data.config;
  if (parsed.data.backupEnabled !== undefined) {
    input.backupEnabled = parsed.data.backupEnabled;
  }
  return { success: true, data: input };
}

export function validateCreateBackupTarget(
  body: unknown,
): ValidationResult<CreateBackupTargetInput> {
  const schema = z.object({
    provider: z.enum(BACKUP_PROVIDERS),
    name: requiredText("name"),
    config: jsonConfig,
    enabled: z.boolean().optional().default(true),
  });

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  return { success: true, data: parsed.data };
}

export function validateUpdateBackupTarget(
  body: unknown,
): ValidationResult<UpdateBackupTargetInput> {
  const schema = z
    .object({
      provider: z.enum(BACKUP_PROVIDERS).optional(),
      name: requiredText("name").optional(),
      config: jsonConfig.optional(),
      enabled: z.boolean().optional(),
    })
    .refine((input) => Object.keys(input).length > 0, {
      error: "At least one field is required",
    });

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const input: UpdateBackupTargetInput = {};
  if (parsed.data.provider !== undefined) input.provider = parsed.data.provider;
  if (parsed.data.name !== undefined) input.name = parsed.data.name;
  if (parsed.data.config !== undefined) input.config = parsed.data.config;
  if (parsed.data.enabled !== undefined) input.enabled = parsed.data.enabled;
  return { success: true, data: input };
}

export function validateCreateBackupPolicy(
  body: unknown,
): ValidationResult<CreateBackupPolicyInput> {
  const schema = z.object({
    targetId: optionalId("targetId").transform((value) => value ?? null),
    schedule: requiredText("schedule"),
    timezone: requiredText("timezone").optional().default("UTC"),
    retentionCount,
    retentionDays,
    enabled: z.boolean().optional().default(true),
  });

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  return { success: true, data: parsed.data };
}

export function validateUpdateBackupPolicy(
  body: unknown,
): ValidationResult<UpdateBackupPolicyInput> {
  const schema = z
    .object({
      targetId: optionalId("targetId"),
      schedule: requiredText("schedule").optional(),
      timezone: requiredText("timezone").optional(),
      retentionCount: retentionCount.optional(),
      retentionDays: retentionDays.optional(),
      enabled: z.boolean().optional(),
    })
    .refine((input) => Object.keys(input).length > 0, {
      error: "At least one field is required",
    });

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const input: UpdateBackupPolicyInput = {};
  if (parsed.data.targetId !== undefined) input.targetId = parsed.data.targetId;
  if (parsed.data.schedule !== undefined) input.schedule = parsed.data.schedule;
  if (parsed.data.timezone !== undefined) input.timezone = parsed.data.timezone;
  if (parsed.data.retentionCount !== undefined) {
    input.retentionCount = parsed.data.retentionCount;
  }
  if (parsed.data.retentionDays !== undefined) {
    input.retentionDays = parsed.data.retentionDays;
  }
  if (parsed.data.enabled !== undefined) input.enabled = parsed.data.enabled;
  return { success: true, data: input };
}
