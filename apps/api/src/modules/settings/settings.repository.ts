import { query } from "../../database/query.js";

type SettingRow = {
  key: string;
  value: string;
};

export const settingsRepository = {
  async get(key: string): Promise<string | null> {
    const rows = await query<SettingRow>(
      `
        SELECT key, value
        FROM "AppSetting"
        WHERE key = $1
      `,
      [key],
    );

    return rows[0]?.value ?? null;
  },

  async upsert(key: string, value: string): Promise<void> {
    await query(
      `
        INSERT INTO "AppSetting" (key, value, "updatedAt")
        VALUES ($1, $2, NOW())
        ON CONFLICT (key)
        DO UPDATE SET value = EXCLUDED.value, "updatedAt" = NOW()
      `,
      [key, value],
    );
  },
};
