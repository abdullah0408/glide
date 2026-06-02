import { randomBytes } from "node:crypto";
import { normalizeDomain } from "../domain/domain.validation.js";
import type {
  UpdateDashboardDomainSettingsInput,
  UpdateDeploymentSettingsInput,
} from "./settings.types.js";

type ValidationResult =
  | {
      success: true;
      data: UpdateDashboardDomainSettingsInput;
    }
  | {
      success: false;
      error: string;
    };

type DeploymentSettingsValidationResult =
  | {
      success: true;
      data: UpdateDeploymentSettingsInput;
    }
  | {
      success: false;
      error: string;
    };

function normalizeOptionalDashboardDomain(value: unknown): string | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  return normalizeDomain(value);
}

function normalizeWildcardDomain(value: unknown): string {
  if (typeof value !== "string") {
    throw new Error("wildcard domain must be a string");
  }

  const trimmed = value.trim().toLowerCase();

  if (!trimmed.startsWith("*.")) {
    throw new Error("wildcard domains must use the format *.example.com");
  }

  const baseDomain = normalizeDomain(trimmed.slice(2));
  const wildcard = `*.${baseDomain}`;

  for (const sample of generateWildcardSamples(baseDomain)) {
    if (!matchesWildcard(sample, wildcard)) {
      throw new Error(`${wildcard} did not match generated sample ${sample}`);
    }
  }

  return wildcard;
}

function uniqueDomains(domains: string[]): string[] {
  return [...new Set(domains)];
}

export function generateWildcardSamples(baseDomain: string): string[] {
  return Array.from({ length: 3 }, () => {
    const label = randomBytes(3).toString("hex");
    return `${label}.${baseDomain}`;
  });
}

export function matchesWildcard(hostname: string, wildcard: string): boolean {
  if (!wildcard.startsWith("*.")) {
    return hostname === wildcard;
  }

  const baseDomain = wildcard.slice(2);
  return hostname.endsWith(`.${baseDomain}`) && hostname !== baseDomain;
}

export function createWildcardChecks(
  wildcards: string[],
): Record<string, string[]> {
  return Object.fromEntries(
    wildcards.map((wildcard) => [
      wildcard,
      generateWildcardSamples(wildcard.slice(2)),
    ]),
  );
}

export function validateDashboardDomainSettings(
  body: unknown,
): ValidationResult {
  if (!body || typeof body !== "object") {
    return { success: false, error: "Body must be an object" };
  }

  const data = body as Record<string, unknown>;

  try {
    const wildcardDomains =
      data.wildcardDomains === undefined ? [] : data.wildcardDomains;

    if (!Array.isArray(wildcardDomains)) {
      throw new Error("wildcardDomains must be an array");
    }

    const dashboardDomain = normalizeOptionalDashboardDomain(
      data.dashboardDomain,
    );
    const normalizedWildcardDomains = uniqueDomains(
      wildcardDomains
        .filter((domain) => String(domain).trim())
        .map(normalizeWildcardDomain),
    );

    if (!dashboardDomain && normalizedWildcardDomains.length > 0) {
      throw new Error("dashboardDomain is required when wildcard domains are set");
    }

    return {
      success: true,
      data: {
        dashboardDomain,
        wildcardDomains: normalizedWildcardDomains,
      },
    };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "invalid dashboard domain settings",
    };
  }
}

function normalizeNullableId(value: unknown, field: string): string | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (typeof value !== "string") {
    throw new Error(`${field} must be a string`);
  }

  const trimmed = value.trim();
  return trimmed || null;
}

function normalizeOptionalText(value: unknown, field: string): string {
  if (value === undefined || value === null || value === "") {
    return "";
  }

  if (typeof value !== "string") {
    throw new Error(`${field} must be a string`);
  }

  return value.trim();
}

function normalizeWorkerImage(value: unknown): string {
  const workerImage = normalizeOptionalText(value, "workerImage");
  return workerImage || "ghcr.io/glide-sh/glide-worker:latest";
}

export function validateDeploymentSettings(
  body: unknown,
): DeploymentSettingsValidationResult {
  if (!body || typeof body !== "object") {
    return { success: false, error: "Body must be an object" };
  }

  const data = body as Record<string, unknown>;

  try {
    const registryPassword =
      data.registryPassword === undefined
        ? undefined
        : normalizeNullableId(data.registryPassword, "registryPassword");

    return {
      success: true,
      data: {
        defaultBuildServerId: normalizeNullableId(
          data.defaultBuildServerId,
          "defaultBuildServerId",
        ),
        defaultDeployServerId: normalizeNullableId(
          data.defaultDeployServerId,
          "defaultDeployServerId",
        ),
        registryHost: normalizeOptionalText(data.registryHost, "registryHost"),
        registryNamespace: normalizeOptionalText(
          data.registryNamespace,
          "registryNamespace",
        ),
        registryUsername: normalizeOptionalText(
          data.registryUsername,
          "registryUsername",
        ),
        ...(registryPassword !== undefined ? { registryPassword } : {}),
        workerImage: normalizeWorkerImage(data.workerImage),
      },
    };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "invalid deployment settings",
    };
  }
}
