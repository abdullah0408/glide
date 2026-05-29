export const PROJECT_KINDS = ["git", "compose"] as const;

export type ProjectKind = (typeof PROJECT_KINDS)[number];

export const MARKETPLACE_CATEGORIES = [
  "databases",
  "monitoring",
  "cms",
  "devtools",
] as const;

export type MarketplaceCategory = (typeof MARKETPLACE_CATEGORIES)[number];

export type MarketplacePortSpec = {
  name: string;
  label: string;
  container: number;
};

export type MarketplaceEnvSpec = {
  key: string;
  label?: string;
  description?: string;
  default?: string;
  required?: boolean;
  secret?: boolean;
};

export type MarketplaceTemplate = {
  slug: string;
  name: string;
  description: string;
  category: MarketplaceCategory;
  icon: string;
  ports: MarketplacePortSpec[];
  env: MarketplaceEnvSpec[];
  composeFile: string;
};

export type MarketplaceTemplateSummary = Omit<MarketplaceTemplate, "composeFile">;

export function isProjectKind(value: unknown): value is ProjectKind {
  return (
    typeof value === "string" &&
    (PROJECT_KINDS as readonly string[]).includes(value)
  );
}

export function isMarketplaceCategory(
  value: unknown,
): value is MarketplaceCategory {
  return (
    typeof value === "string" &&
    (MARKETPLACE_CATEGORIES as readonly string[]).includes(value)
  );
}
