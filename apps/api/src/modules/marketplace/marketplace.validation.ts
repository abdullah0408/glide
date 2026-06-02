import type { MarketplaceTemplate } from "@glide/shared";
import type { InstallTemplateInput } from "./marketplace.types.js";

const PORT_PLACEHOLDER_PATTERN = /\$\{(GLIDE_PORT(?:_\d+)?)\}/g;

type ValidationResult =
  | { success: true; data: InstallTemplateInput }
  | { success: false; error: string };

function asString(value: unknown, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`${field} must be a string`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`${field} is required`);
  }
  return trimmed;
}

function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== "string") {
    throw new Error(`${field} must be a string`);
  }
  return value;
}

function optionalId(value: unknown, field: string): string | null | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    return null;
  }

  if (typeof value !== "string") {
    throw new Error(`${field} must be a string`);
  }

  const trimmed = value.trim();
  return trimmed || null;
}

export function validateInstallRequest(body: unknown): ValidationResult {
  if (!body || typeof body !== "object") {
    return { success: false, error: "Body must be an object" };
  }

  const data = body as Record<string, unknown>;

  try {
    const result: InstallTemplateInput = {
      templateSlug: asString(data.templateSlug, "templateSlug"),
      name: asString(data.name, "name"),
    };

    const domain = optionalString(data.domain, "domain");
    if (domain && domain.trim()) {
      result.domain = domain.trim();
    }

    const env = optionalString(data.environmentVariables, "environmentVariables");
    if (env !== undefined) {
      result.environmentVariables = env;
    }

    const composeFile = optionalString(data.composeFile, "composeFile");
    if (composeFile !== undefined) {
      result.composeFile = composeFile;
    }

    const defaultDeployServerId = optionalId(
      data.defaultDeployServerId,
      "defaultDeployServerId",
    );
    if (defaultDeployServerId !== undefined) {
      result.defaultDeployServerId = defaultDeployServerId;
    }

    return { success: true, data: result };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Invalid install request",
    };
  }
}

export function validateComposeAgainstTemplate(
  composeFile: string,
  template: MarketplaceTemplate,
): { ok: true } | { ok: false; error: string } {
  const allowed = new Set(template.ports.map((port) => port.name));
  const seen = new Set<string>();
  let match: RegExpExecArray | null;
  PORT_PLACEHOLDER_PATTERN.lastIndex = 0;

  while ((match = PORT_PLACEHOLDER_PATTERN.exec(composeFile)) !== null) {
    const placeholder = match[1];
    if (placeholder) {
      seen.add(placeholder);
    }
  }

  for (const placeholder of seen) {
    if (!allowed.has(placeholder)) {
      return {
        ok: false,
        error: `compose references \${${placeholder}} but template "${template.slug}" only declares: ${
          template.ports.map((port) => port.name).join(", ") || "(none)"
        }`,
      };
    }
  }

  for (const port of template.ports) {
    if (!seen.has(port.name)) {
      return {
        ok: false,
        error: `compose is missing required placeholder \${${port.name}}`,
      };
    }
  }

  return { ok: true };
}

export function validateEnvAgainstTemplate(
  environmentVariables: string,
  template: MarketplaceTemplate,
): { ok: true; merged: string } | { ok: false; error: string } {
  const provided = new Map<string, string>();

  for (const rawLine of environmentVariables.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const sep = line.indexOf("=");
    if (sep <= 0) {
      return { ok: false, error: "environmentVariables must use KEY=value lines" };
    }
    provided.set(line.slice(0, sep), line.slice(sep + 1));
  }

  for (const spec of template.env) {
    if (!provided.has(spec.key)) {
      if (typeof spec.default === "string" && spec.default.length > 0) {
        provided.set(spec.key, spec.default);
        continue;
      }

      if (spec.required) {
        return {
          ok: false,
          error: `Required environment variable "${spec.key}" is missing`,
        };
      }
    }
  }

  const merged = [...provided.entries()]
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  return { ok: true, merged };
}
