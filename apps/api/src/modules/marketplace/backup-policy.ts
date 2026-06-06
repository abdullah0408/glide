import type { BackupProvider } from "../project/project.types.js";

export const BACKUP_PROVIDERS = [
  "local",
  "s3",
  "r2",
  "google_drive",
] as const satisfies readonly BackupProvider[];

export type SimpleBackupSchedule =
  | { kind: "hourly" }
  | { kind: "daily"; hour: number; minute: number }
  | { kind: "weekly"; dayOfWeek: number; hour: number; minute: number }
  | { kind: "monthly"; dayOfMonth: number; hour: number; minute: number };

export type BackupScheduleInput =
  | SimpleBackupSchedule
  | { kind: "cron"; expression: string };

export function isBackupProvider(value: unknown): value is BackupProvider {
  return (
    typeof value === "string" &&
    (BACKUP_PROVIDERS as readonly string[]).includes(value)
  );
}

function assertRange(value: number, min: number, max: number, field: string): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${field} must be an integer between ${min} and ${max}`);
  }
}

function assertCronExpression(expression: string): string {
  const normalized = expression.trim().replace(/\s+/g, " ");

  if (normalized.split(" ").length !== 5) {
    throw new Error("cron expression must contain five fields");
  }

  return normalized;
}

export function backupScheduleToCron(input: BackupScheduleInput): string {
  if (input.kind === "cron") {
    return assertCronExpression(input.expression);
  }

  if (input.kind === "hourly") {
    return "0 * * * *";
  }

  assertRange(input.hour, 0, 23, "hour");
  assertRange(input.minute, 0, 59, "minute");

  if (input.kind === "daily") {
    return `${input.minute} ${input.hour} * * *`;
  }

  if (input.kind === "weekly") {
    assertRange(input.dayOfWeek, 0, 6, "dayOfWeek");
    return `${input.minute} ${input.hour} * * ${input.dayOfWeek}`;
  }

  assertRange(input.dayOfMonth, 1, 31, "dayOfMonth");
  return `${input.minute} ${input.hour} ${input.dayOfMonth} * *`;
}

export function defaultMarketplaceResourceConfig(): {
  visibility: "internal";
  backupEnabled: false;
} {
  return {
    visibility: "internal",
    backupEnabled: false,
  };
}
