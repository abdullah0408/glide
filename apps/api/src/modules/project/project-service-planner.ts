import type {
  BuildStrategy,
  CreateProjectInput,
  CreateProjectServiceInput,
  MarketplaceResourceKind,
} from "./project.types.js";

export const BUILD_STRATEGIES = [
  "auto",
  "dockerfile",
  "compose-service",
  "nixpacks",
  "buildpack",
] as const satisfies readonly BuildStrategy[];

const DATABASE_SERVICE_PATTERNS: Array<{
  kind: MarketplaceResourceKind;
  pattern: RegExp;
}> = [
  {
    kind: "postgres",
    pattern: /(^|[^a-z0-9])(postgres|postgresql|pg)([^a-z0-9]|$)/i,
  },
  {
    kind: "mysql",
    pattern: /(^|[^a-z0-9])(mysql|mariadb)([^a-z0-9]|$)/i,
  },
  { kind: "redis", pattern: /(^|[^a-z0-9])redis([^a-z0-9]|$)/i },
  {
    kind: "mongo",
    pattern: /(^|[^a-z0-9])(mongo|mongodb)([^a-z0-9]|$)/i,
  },
  { kind: "minio", pattern: /(^|[^a-z0-9])minio([^a-z0-9]|$)/i },
];

export type ComposeServiceCandidate = {
  name: string;
  image?: string | null;
};

export type ComposeServiceClassification =
  | {
      importable: true;
      buildStrategy: "compose-service";
    }
  | {
      importable: false;
      resourceKind: MarketplaceResourceKind;
      reason: string;
    };

function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);

  return slug || "service";
}

export function serviceSlug(name: string): string {
  return slugify(name);
}

export function isBuildStrategy(value: unknown): value is BuildStrategy {
  return (
    typeof value === "string" &&
    (BUILD_STRATEGIES as readonly string[]).includes(value)
  );
}

export function classifyComposeService(
  candidate: ComposeServiceCandidate,
): ComposeServiceClassification {
  const haystack = [candidate.name, candidate.image ?? ""].join(" ");
  const match = DATABASE_SERVICE_PATTERNS.find((entry) =>
    entry.pattern.test(haystack),
  );

  if (match) {
    return {
      importable: false,
      resourceKind: match.kind,
      reason: `${candidate.name} looks like a ${match.kind} resource. Use Marketplace resources for databases and stateful services.`,
    };
  }

  return { importable: true, buildStrategy: "compose-service" };
}

export function defaultServiceInputForProject(
  projectId: string,
  input: CreateProjectInput,
): CreateProjectServiceInput {
  if (input.kind === "compose") {
    return {
      projectId,
      name: "app",
      slug: "app",
      repositoryUrl: "",
      gitRef: "",
      rootDirectory: ".",
      buildStrategy: "compose-service",
      dockerfilePath: null,
      composeServiceName: null,
      port: input.port,
      healthCheckPath: null,
      requiredForPromotion: true,
      isPublic: true,
    };
  }

  return {
    projectId,
    name: "web",
    slug: "web",
    repositoryUrl: input.repositoryUrl,
    gitRef: input.branch,
    rootDirectory: input.rootDirectory,
    buildStrategy: "auto",
    dockerfilePath: null,
    composeServiceName: null,
    port: input.port,
    healthCheckPath: null,
    requiredForPromotion: true,
    isPublic: true,
  };
}
