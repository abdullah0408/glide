import { caddyService } from "../domain/caddy.service.js";
import { createWildcardChecks } from "./settings.validation.js";
import { settingsRepository } from "./settings.repository.js";
import type {
  DashboardDomainSettings,
  UpdateDashboardDomainSettingsInput,
} from "./settings.types.js";

const DASHBOARD_DOMAIN_SETTINGS_KEY = "dashboard_domain_settings";

function fallbackSettings(): UpdateDashboardDomainSettingsInput {
  return {
    dashboardDomain: null,
    wildcardDomains: [],
  };
}

function parseSettings(value: string | null): UpdateDashboardDomainSettingsInput {
  if (!value) {
    return fallbackSettings();
  }

  try {
    const parsed = JSON.parse(
      value,
    ) as Partial<UpdateDashboardDomainSettingsInput>;
    return {
      dashboardDomain: parsed.dashboardDomain ?? null,
      wildcardDomains: Array.isArray(parsed.wildcardDomains)
        ? parsed.wildcardDomains
        : [],
    };
  } catch {
    return fallbackSettings();
  }
}

function withChecks(
  settings: UpdateDashboardDomainSettingsInput,
): DashboardDomainSettings {
  return {
    ...settings,
    wildcardChecks: createWildcardChecks(settings.wildcardDomains),
  };
}

export const settingsService = {
  async getDashboardDomains(): Promise<DashboardDomainSettings> {
    const settings = parseSettings(
      await settingsRepository.get(DASHBOARD_DOMAIN_SETTINGS_KEY),
    );

    return withChecks(settings);
  },

  async updateDashboardDomains(
    input: UpdateDashboardDomainSettingsInput,
  ): Promise<DashboardDomainSettings> {
    const previous = parseSettings(
      await settingsRepository.get(DASHBOARD_DOMAIN_SETTINGS_KEY),
    );

    if (input.dashboardDomain) {
      await caddyService.applyDashboardDomain(
        input.dashboardDomain,
        input.wildcardDomains,
      );
    }

    if (
      previous.dashboardDomain &&
      previous.dashboardDomain !== input.dashboardDomain
    ) {
      await caddyService.removeDomain(previous.dashboardDomain);
    }

    await settingsRepository.upsert(
      DASHBOARD_DOMAIN_SETTINGS_KEY,
      JSON.stringify(input),
    );

    return withChecks(input);
  },
};
