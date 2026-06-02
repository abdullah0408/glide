import { caddyService } from "../domain/caddy.service.js";
import { serverNodeRepository } from "../server-node/server-node.repository.js";
import { createWildcardChecks } from "./settings.validation.js";
import { settingsRepository } from "./settings.repository.js";
import type {
  DashboardDomainSettings,
  DeploymentSettingsRecord,
  DeploymentSettingsResponse,
  UpdateDashboardDomainSettingsInput,
  UpdateDeploymentSettingsInput,
} from "./settings.types.js";

const DASHBOARD_DOMAIN_SETTINGS_KEY = "dashboard_domain_settings";
const DEPLOYMENT_SETTINGS_KEY = "deployment_settings";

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

function fallbackDeploymentSettings(): DeploymentSettingsRecord {
  return {
    defaultBuildServerId: null,
    defaultDeployServerId: null,
    registryHost: "",
    registryNamespace: "",
    registryUsername: "",
    registryPassword: "",
    workerImage: "ghcr.io/glide-sh/glide-worker:latest",
  };
}

function parseDeploymentSettings(value: string | null): DeploymentSettingsRecord {
  if (!value) {
    return fallbackDeploymentSettings();
  }

  try {
    const parsed = JSON.parse(value) as Partial<DeploymentSettingsRecord>;
    const fallback = fallbackDeploymentSettings();

    return {
      defaultBuildServerId: parsed.defaultBuildServerId ?? null,
      defaultDeployServerId: parsed.defaultDeployServerId ?? null,
      registryHost: parsed.registryHost ?? fallback.registryHost,
      registryNamespace: parsed.registryNamespace ?? fallback.registryNamespace,
      registryUsername: parsed.registryUsername ?? fallback.registryUsername,
      registryPassword: parsed.registryPassword ?? fallback.registryPassword,
      workerImage: parsed.workerImage ?? fallback.workerImage,
    };
  } catch {
    return fallbackDeploymentSettings();
  }
}

function maskDeploymentSettings(
  settings: DeploymentSettingsRecord,
): DeploymentSettingsResponse {
  return {
    defaultBuildServerId: settings.defaultBuildServerId,
    defaultDeployServerId: settings.defaultDeployServerId,
    registryHost: settings.registryHost,
    registryNamespace: settings.registryNamespace,
    registryUsername: settings.registryUsername,
    registryPasswordSet: Boolean(settings.registryPassword),
    workerImage: settings.workerImage,
  };
}

async function assertServerNode(id: string | null): Promise<void> {
  if (!id) {
    return;
  }

  const node = await serverNodeRepository.findById(id);

  if (!node) {
    throw Object.assign(new Error(`Server node not found: ${id}`), {
      statusCode: 400,
    });
  }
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

  async getDeploymentSettingsRecord(): Promise<DeploymentSettingsRecord> {
    return parseDeploymentSettings(
      await settingsRepository.get(DEPLOYMENT_SETTINGS_KEY),
    );
  },

  async getDeploymentSettings(): Promise<DeploymentSettingsResponse> {
    return maskDeploymentSettings(await this.getDeploymentSettingsRecord());
  },

  async updateDeploymentSettings(
    input: UpdateDeploymentSettingsInput,
  ): Promise<DeploymentSettingsResponse> {
    await Promise.all([
      assertServerNode(input.defaultBuildServerId),
      assertServerNode(input.defaultDeployServerId),
    ]);

    const previous = await this.getDeploymentSettingsRecord();
    const next: DeploymentSettingsRecord = {
      defaultBuildServerId: input.defaultBuildServerId,
      defaultDeployServerId: input.defaultDeployServerId,
      registryHost: input.registryHost,
      registryNamespace: input.registryNamespace,
      registryUsername: input.registryUsername,
      registryPassword:
        input.registryPassword === undefined
          ? previous.registryPassword
          : (input.registryPassword ?? ""),
      workerImage: input.workerImage,
    };

    await settingsRepository.upsert(DEPLOYMENT_SETTINGS_KEY, JSON.stringify(next));

    return maskDeploymentSettings(next);
  },

  async ensureDeploymentDefaults(localServerId: string | null): Promise<void> {
    if (!localServerId) {
      return;
    }

    const current = await this.getDeploymentSettingsRecord();
    const next: DeploymentSettingsRecord = {
      ...current,
      defaultBuildServerId: current.defaultBuildServerId ?? localServerId,
      defaultDeployServerId: current.defaultDeployServerId ?? localServerId,
    };

    if (
      next.defaultBuildServerId !== current.defaultBuildServerId ||
      next.defaultDeployServerId !== current.defaultDeployServerId
    ) {
      await settingsRepository.upsert(
        DEPLOYMENT_SETTINGS_KEY,
        JSON.stringify(next),
      );
    }
  },

  async clearDeploymentServerDefaults(serverId: string): Promise<void> {
    const current = await this.getDeploymentSettingsRecord();

    if (
      current.defaultBuildServerId !== serverId &&
      current.defaultDeployServerId !== serverId
    ) {
      return;
    }

    await settingsRepository.upsert(
      DEPLOYMENT_SETTINGS_KEY,
      JSON.stringify({
        ...current,
        defaultBuildServerId:
          current.defaultBuildServerId === serverId
            ? null
            : current.defaultBuildServerId,
        defaultDeployServerId:
          current.defaultDeployServerId === serverId
            ? null
            : current.defaultDeployServerId,
      }),
    );
  },
};
