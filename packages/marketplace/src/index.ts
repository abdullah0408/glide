import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  MarketplaceCategory,
  MarketplaceEnvSpec,
  MarketplacePortSpec,
  MarketplaceTemplate,
  MarketplaceTemplateSummary,
} from "@glide/shared";
import { isMarketplaceCategory } from "@glide/shared";

const here = dirname(fileURLToPath(import.meta.url));
const templatesDir = resolve(here, "..", "templates");

let cache: MarketplaceTemplate[] | null = null;

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function asString(value: unknown, field: string, slug: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Template "${slug}" is missing required field "${field}"`);
  }
  return value;
}

function asPorts(value: unknown, slug: string): MarketplacePortSpec[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`Template "${slug}" must declare at least one port`);
  }

  return value.map((entry, index) => {
    if (!entry || typeof entry !== "object") {
      throw new Error(`Template "${slug}" port[${index}] must be an object`);
    }

    const port = entry as Record<string, unknown>;
    const name = asString(port.name, `ports[${index}].name`, slug);
    const label = asString(port.label, `ports[${index}].label`, slug);
    const container = port.container;

    if (
      typeof container !== "number" ||
      !Number.isInteger(container) ||
      container < 1 ||
      container > 65535
    ) {
      throw new Error(
        `Template "${slug}" port[${index}].container must be an integer 1-65535`,
      );
    }

    return { name, label, container };
  });
}

function asEnv(value: unknown, slug: string): MarketplaceEnvSpec[] {
  if (value === undefined || value === null) {
    return [];
  }

  if (!Array.isArray(value)) {
    throw new Error(`Template "${slug}" env must be an array if present`);
  }

  return value.map((entry, index) => {
    if (!entry || typeof entry !== "object") {
      throw new Error(`Template "${slug}" env[${index}] must be an object`);
    }

    const item = entry as Record<string, unknown>;
    const key = asString(item.key, `env[${index}].key`, slug);

    const spec: MarketplaceEnvSpec = { key };

    if (typeof item.label === "string") {
      spec.label = item.label;
    }
    if (typeof item.description === "string") {
      spec.description = item.description;
    }
    if (typeof item.default === "string") {
      spec.default = item.default;
    }
    if (item.required === true) {
      spec.required = true;
    }
    if (item.secret === true) {
      spec.secret = true;
    }

    return spec;
  });
}

function loadTemplate(slug: string): MarketplaceTemplate {
  const dir = resolve(templatesDir, slug);
  const meta = readJson(resolve(dir, "template.json")) as Record<
    string,
    unknown
  >;
  const composeFile = readFileSync(resolve(dir, "compose.yaml"), "utf8");

  const category = meta.category;
  if (!isMarketplaceCategory(category)) {
    throw new Error(`Template "${slug}" has invalid category: ${String(category)}`);
  }

  return {
    slug: asString(meta.slug, "slug", slug),
    name: asString(meta.name, "name", slug),
    description: asString(meta.description, "description", slug),
    category: category as MarketplaceCategory,
    icon: asString(meta.icon, "icon", slug),
    ports: asPorts(meta.ports, slug),
    env: asEnv(meta.env, slug),
    composeFile,
  };
}

function loadAll(): MarketplaceTemplate[] {
  if (cache) {
    return cache;
  }

  const slugs = readdirSync(templatesDir).filter((entry) => {
    const fullPath = resolve(templatesDir, entry);
    return statSync(fullPath).isDirectory();
  });

  const templates = slugs
    .map((slug) => loadTemplate(slug))
    .sort((a, b) => a.name.localeCompare(b.name));

  const seen = new Set<string>();
  for (const template of templates) {
    if (seen.has(template.slug)) {
      throw new Error(`Duplicate marketplace template slug: ${template.slug}`);
    }
    seen.add(template.slug);
  }

  cache = templates;
  return templates;
}

function toSummary(template: MarketplaceTemplate): MarketplaceTemplateSummary {
  const { composeFile: _composeFile, ...rest } = template;
  return rest;
}

export const marketplaceCatalog = {
  list(): MarketplaceTemplateSummary[] {
    return loadAll().map(toSummary);
  },

  get(slug: string): MarketplaceTemplate | null {
    return loadAll().find((template) => template.slug === slug) ?? null;
  },

  reload(): void {
    cache = null;
  },
};

export type {
  MarketplaceCategory,
  MarketplaceEnvSpec,
  MarketplacePortSpec,
  MarketplaceTemplate,
  MarketplaceTemplateSummary,
} from "@glide/shared";
