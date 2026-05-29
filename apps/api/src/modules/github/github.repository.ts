import { settingsRepository } from "../settings/settings.repository.js";
import type { GithubSettingsRecord } from "./github.types.js";

const GITHUB_SETTINGS_KEY = "github_settings";

function defaultSettings(): GithubSettingsRecord {
  return {
    mode: "none",
    updatedAt: new Date(0).toISOString(),
  };
}

function parseSettings(raw: string | null): GithubSettingsRecord {
  if (!raw) {
    return defaultSettings();
  }

  try {
    const parsed = JSON.parse(raw) as Partial<GithubSettingsRecord>;
    const mode =
      parsed.mode === "manual" || parsed.mode === "managed"
        ? parsed.mode
        : "none";

    return {
      mode,
      ...(typeof parsed.manualToken === "string" && parsed.manualToken
        ? { manualToken: parsed.manualToken }
        : {}),
      ...(typeof parsed.connectorUrl === "string" && parsed.connectorUrl
        ? { connectorUrl: parsed.connectorUrl }
        : {}),
      ...(typeof parsed.connectorConnectionId === "string" &&
      parsed.connectorConnectionId
        ? { connectorConnectionId: parsed.connectorConnectionId }
        : {}),
      ...(typeof parsed.connectorConnectionSecret === "string" &&
      parsed.connectorConnectionSecret
        ? { connectorConnectionSecret: parsed.connectorConnectionSecret }
        : {}),
      ...(typeof parsed.githubAccount === "string" && parsed.githubAccount
        ? { githubAccount: parsed.githubAccount }
        : {}),
      ...(typeof parsed.installationId === "string" && parsed.installationId
        ? { installationId: parsed.installationId }
        : {}),
      updatedAt:
        typeof parsed.updatedAt === "string"
          ? parsed.updatedAt
          : new Date(0).toISOString(),
    };
  } catch {
    return defaultSettings();
  }
}

export const githubRepository = {
  async get(): Promise<GithubSettingsRecord> {
    return parseSettings(await settingsRepository.get(GITHUB_SETTINGS_KEY));
  },

  async save(settings: GithubSettingsRecord): Promise<GithubSettingsRecord> {
    const next = {
      ...settings,
      updatedAt: new Date().toISOString(),
    };

    await settingsRepository.upsert(GITHUB_SETTINGS_KEY, JSON.stringify(next));
    return next;
  },
};
