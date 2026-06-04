import { randomBytes } from "node:crypto";
import { z } from "zod/v4";
import { normalizeDomain } from "../domain/domain.validation.js";
import type {
  UpdateDashboardDomainSettingsInput,
  UpdateDeploymentSettingsInput,
} from "./settings.types.js";

type ValidationResult<T> =
  | {
      success: true;
      data: T;
    }
  | {
      success: false;
      error: string;
    };

type DeploymentSettingsValidationResult = ValidationResult<UpdateDeploymentSettingsInput>;

const optionalDashboardDomainSchema = z
  .union([z.string({ error: "dashboardDomain must be a string" }), z.null()])
  .optional()
  .transform((value) => {
    if (value === undefined || value === null || value === "") {
      return null;
    }

    return normalizeDomain(value);
  });

const wildcardDomainSchema = z
  .string({ error: "wildcard domain must be a string" })
  .transform((value) => value.trim().toLowerCase())
  .superRefine((value, ctx) => {
    if (!value.startsWith("*.")) {
      ctx.addIssue({
        code: "custom",
        message: "wildcard domains must use the format *.example.com",
      });
      return;
    }

    const baseDomain = normalizeDomain(value.slice(2));
    const wildcard = `*.${baseDomain}`;

    for (const sample of generateWildcardSamples(baseDomain)) {
      if (!matchesWildcard(sample, wildcard)) {
        ctx.addIssue({
          code: "custom",
          message: `${wildcard} did not match generated sample ${sample}`,
        });
        return;
      }
    }
  })
  .transform((value) => `*.${normalizeDomain(value.slice(2))}`);

const nullableIdSchema = (field: string) =>
  z
    .union([z.string({ error: `${field} must be a string` }), z.null()])
    .optional()
    .transform((value) => {
      if (value === undefined || value === null || value === "") {
        return null;
      }

      return value.trim() || null;
    });

const optionalTextSchema = (field: string) =>
  z
    .union([z.string({ error: `${field} must be a string` }), z.null()])
    .optional()
    .transform((value) => {
      if (value === undefined || value === null || value === "") {
        return "";
      }

      return value.trim();
    });

const workerImageSchema = optionalTextSchema("workerImage").transform(
  (workerImage) => workerImage || "ghcr.io/glide-sh/glide-worker:latest",
);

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
): ValidationResult<UpdateDashboardDomainSettingsInput> {
  const schema = z
    .object({
      dashboardDomain: optionalDashboardDomainSchema,
      wildcardDomains: z
        .array(wildcardDomainSchema, {
          error: "wildcardDomains must be an array",
        })
        .optional()
        .default([])
        .transform((domains) =>
          uniqueDomains(domains.filter((domain) => String(domain).trim())),
        ),
    })
    .refine(
      (input) => input.dashboardDomain || input.wildcardDomains.length === 0,
      {
        error: "dashboardDomain is required when wildcard domains are set",
      },
    );

  const parsed = schema.safeParse(body);
  return parsed.success
    ? { success: true, data: parsed.data }
    : {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Invalid input",
      };
}

export function validateDeploymentSettings(
  body: unknown,
): DeploymentSettingsValidationResult {
  const schema = z.object({
    defaultBuildServerId: nullableIdSchema("defaultBuildServerId"),
    defaultDeployServerId: nullableIdSchema("defaultDeployServerId"),
    registryHost: optionalTextSchema("registryHost"),
    registryNamespace: optionalTextSchema("registryNamespace"),
    registryUsername: optionalTextSchema("registryUsername"),
    registryPassword: nullableIdSchema("registryPassword").optional(),
    workerImage: workerImageSchema,
  });

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input",
    };
  }

  const registryPassword =
    parsed.data.registryPassword === undefined
      ? {}
      : { registryPassword: parsed.data.registryPassword };

  return {
    success: true,
    data: {
      defaultBuildServerId: parsed.data.defaultBuildServerId,
      defaultDeployServerId: parsed.data.defaultDeployServerId,
      registryHost: parsed.data.registryHost,
      registryNamespace: parsed.data.registryNamespace,
      registryUsername: parsed.data.registryUsername,
      ...registryPassword,
      workerImage: parsed.data.workerImage,
    },
  };
}
