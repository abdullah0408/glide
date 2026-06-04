import type { MarketplaceTemplate } from "@glide/shared";
import { z } from "zod/v4";
import type { InstallTemplateInput } from "./marketplace.types.js";

type ValidationResult<T> =
  | {
      success: true;
      data: T;
    }
  | {
      success: false;
      error: string;
    };

const PORT_PLACEHOLDER_PATTERN = /\$\{(GLIDE_PORT(?:_\d+)?)\}/g;

const requiredStringSchema = (field: string) =>
  z
    .string({ error: `${field} must be a string` })
    .trim()
    .min(1, { error: `${field} is required` });

const optionalStringSchema = (field: string) =>
  z.string({ error: `${field} must be a string` }).optional();

const optionalIdSchema = (field: string) =>
  z
    .union([z.string({ error: `${field} must be a string` }), z.null()])
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      if (value === null) return null;

      return value.trim() || null;
    });

export function validateInstallRequest(
  body: unknown,
): ValidationResult<InstallTemplateInput> {
  const schema = z
    .object({
      templateSlug: requiredStringSchema("templateSlug"),
      name: requiredStringSchema("name"),
      domain: optionalStringSchema("domain").transform((value) =>
        value?.trim() ? value.trim() : undefined,
      ),
      environmentVariables: optionalStringSchema("environmentVariables"),
      composeFile: optionalStringSchema("composeFile"),
      defaultDeployServerId: optionalIdSchema("defaultDeployServerId"),
    })
    .transform((input): InstallTemplateInput => ({
      templateSlug: input.templateSlug,
      name: input.name,
      ...(input.domain !== undefined ? { domain: input.domain } : {}),
      ...(input.environmentVariables !== undefined
        ? { environmentVariables: input.environmentVariables }
        : {}),
      ...(input.composeFile !== undefined ? { composeFile: input.composeFile } : {}),
      ...(input.defaultDeployServerId !== undefined
        ? { defaultDeployServerId: input.defaultDeployServerId }
        : {}),
    }));

  const parsed = schema.safeParse(body);
  return parsed.success
    ? { success: true, data: parsed.data }
    : {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Invalid input",
      };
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
