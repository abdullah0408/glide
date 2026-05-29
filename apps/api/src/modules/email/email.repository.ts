import { query } from "../../database/query.js";
import type {
  EmailProvider,
  EmailSettingsRecord,
  ProviderConfigMap,
} from "./email.types.js";
import { EMAIL_PROVIDERS } from "./email.types.js";

type EmailSettingsRow = {
  provider: string | null;
  fromAddress: string | null;
  fromName: string | null;
  enabled: boolean;
  config: string;
  updatedAt: Date;
};

function isProvider(value: unknown): value is EmailProvider {
  return (
    typeof value === "string" &&
    (EMAIL_PROVIDERS as readonly string[]).includes(value)
  );
}

function parseConfig(raw: string): Partial<ProviderConfigMap> {
  try {
    const parsed = JSON.parse(raw);

    if (!parsed || typeof parsed !== "object") {
      return {};
    }

    return parsed as Partial<ProviderConfigMap>;
  } catch {
    return {};
  }
}

function toRecord(row: EmailSettingsRow): EmailSettingsRecord {
  return {
    enabled: row.enabled,
    provider: isProvider(row.provider) ? row.provider : null,
    fromAddress: row.fromAddress,
    fromName: row.fromName,
    config: parseConfig(row.config),
    updatedAt: row.updatedAt,
  };
}

export const emailRepository = {
  async get(): Promise<EmailSettingsRecord> {
    const rows = await query<EmailSettingsRow>(`
      SELECT
        provider,
        "fromAddress",
        "fromName",
        enabled,
        config,
        "updatedAt"
      FROM "EmailSettings"
      WHERE id = 1
    `);

    const row = rows[0];

    if (!row) {
      return {
        enabled: false,
        provider: null,
        fromAddress: null,
        fromName: null,
        config: {},
        updatedAt: new Date(),
      };
    }

    return toRecord(row);
  },

  async upsert(record: {
    enabled: boolean;
    provider: EmailProvider | null;
    fromAddress: string | null;
    fromName: string | null;
    config: Partial<ProviderConfigMap>;
  }): Promise<EmailSettingsRecord> {
    const rows = await query<EmailSettingsRow>(
      `
        INSERT INTO "EmailSettings" (
          id,
          provider,
          "fromAddress",
          "fromName",
          enabled,
          config,
          "updatedAt"
        )
        VALUES (1, $1, $2, $3, $4, $5, NOW())
        ON CONFLICT (id) DO UPDATE SET
          provider = EXCLUDED.provider,
          "fromAddress" = EXCLUDED."fromAddress",
          "fromName" = EXCLUDED."fromName",
          enabled = EXCLUDED.enabled,
          config = EXCLUDED.config,
          "updatedAt" = NOW()
        RETURNING
          provider,
          "fromAddress",
          "fromName",
          enabled,
          config,
          "updatedAt"
      `,
      [
        record.provider,
        record.fromAddress,
        record.fromName,
        record.enabled,
        JSON.stringify(record.config),
      ],
    );

    return toRecord(rows[0] as EmailSettingsRow);
  },
};
