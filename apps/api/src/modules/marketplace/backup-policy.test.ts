import { describe, expect, it } from "vitest";
import {
  backupScheduleToCron,
  defaultMarketplaceResourceConfig,
  isBackupProvider,
} from "./backup-policy.js";

describe("isBackupProvider", () => {
  it("accepts supported backup storage providers", () => {
    expect(isBackupProvider("local")).toBe(true);
    expect(isBackupProvider("s3")).toBe(true);
    expect(isBackupProvider("r2")).toBe(true);
    expect(isBackupProvider("google_drive")).toBe(true);
    expect(isBackupProvider("dropbox")).toBe(false);
  });
});

describe("backupScheduleToCron", () => {
  it("converts simple schedules to cron expressions", () => {
    expect(backupScheduleToCron({ kind: "hourly" })).toBe("0 * * * *");
    expect(backupScheduleToCron({ kind: "daily", hour: 2, minute: 30 })).toBe(
      "30 2 * * *",
    );
    expect(
      backupScheduleToCron({
        kind: "weekly",
        dayOfWeek: 0,
        hour: 3,
        minute: 15,
      }),
    ).toBe("15 3 * * 0");
    expect(
      backupScheduleToCron({
        kind: "monthly",
        dayOfMonth: 1,
        hour: 4,
        minute: 45,
      }),
    ).toBe("45 4 1 * *");
  });

  it("normalizes advanced cron expressions", () => {
    expect(
      backupScheduleToCron({
        kind: "cron",
        expression: "  0   2 *   *  * ",
      }),
    ).toBe("0 2 * * *");
  });

  it("rejects invalid schedules", () => {
    expect(() =>
      backupScheduleToCron({ kind: "daily", hour: 25, minute: 0 }),
    ).toThrow("hour must be an integer between 0 and 23");
    expect(() =>
      backupScheduleToCron({ kind: "cron", expression: "0 2 *" }),
    ).toThrow("cron expression must contain five fields");
  });
});

describe("defaultMarketplaceResourceConfig", () => {
  it("keeps resources internal and backups disabled by default", () => {
    expect(defaultMarketplaceResourceConfig()).toEqual({
      visibility: "internal",
      backupEnabled: false,
    });
  });
});
