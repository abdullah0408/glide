import type {
  FrameworkDetectionConfidence,
  FrameworkDetectionPackageManager,
  FrameworkDetectionResult,
  FrameworkDetectionSlug,
} from "@glide/shared";
import { env } from "../../config/env.js";
import { githubService } from "../github/github.service.js";

const GITHUB_API_BASE_URL = "https://api.github.com";

type GitHubRepository = {
  name: string;
  default_branch: string;
};

type GitHubContentItem = {
  name: string;
  type: string;
};

type PackageJson = {
  packageManager?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

type RepositoryParts = {
  owner: string;
  repo: string;
};

type DetectionContext = {
  files: Set<string>;
  dependencies: Record<string, string>;
  packageJson: PackageJson | null;
};

type FrameworkPreset = {
  slug: FrameworkDetectionSlug;
  name: string;
  buildCommand: string | null;
  startCommand: string | null;
  match: (context: DetectionContext) => string[];
};

export class ProjectDetectionError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;
  }
}

function parseGitHubRepositoryUrl(repositoryUrl: string): RepositoryParts {
  if (repositoryUrl.startsWith("git@github.com:")) {
    const path = repositoryUrl
      .replace("git@github.com:", "")
      .replace(/\.git$/, "");
    const [owner, repo] = path.split("/");

    if (!owner || !repo) {
      throw new ProjectDetectionError(
        "repositoryUrl must be a GitHub repository URL",
        400,
      );
    }

    return { owner, repo };
  }

  const url = new URL(repositoryUrl);
  const [owner, repoWithGit] = url.pathname.replace(/^\/+/, "").split("/");
  const repo = repoWithGit?.replace(/\.git$/, "");

  if (!owner || !repo || url.hostname !== "github.com") {
    throw new ProjectDetectionError(
      "repositoryUrl must be a GitHub repository URL",
      400,
    );
  }

  return { owner, repo };
}

function githubHeaders(
  accept: string,
  authorizationHeader: string | null,
): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: accept,
    "User-Agent": "glide-framework-detector",
  };

  if (authorizationHeader) {
    headers.Authorization = authorizationHeader;
  } else if (env.githubToken) {
    headers.Authorization = `Bearer ${env.githubToken}`;
  }

  return headers;
}

async function fetchWithTimeout(
  url: string,
  accept: string,
  authorizationHeader: string | null,
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), env.githubApiTimeoutMs);

  try {
    return await fetch(url, {
      headers: githubHeaders(accept, authorizationHeader),
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new ProjectDetectionError("GitHub request timed out", 504);
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchGitHubJson<T>(
  path: string,
  authorizationHeader: string | null,
): Promise<T> {
  const response = await fetchWithTimeout(
    `${GITHUB_API_BASE_URL}${path}`,
    "application/vnd.github+json",
    authorizationHeader,
  );

  if (response.status === 404) {
    throw new ProjectDetectionError("GitHub repository was not found", 404);
  }

  if (response.status === 403 || response.status === 429) {
    throw new ProjectDetectionError(
      "GitHub API rate limit reached. Configure GITHUB_TOKEN or try again later.",
      429,
    );
  }

  if (!response.ok) {
    throw new ProjectDetectionError(
      `GitHub API request failed with status ${response.status}`,
      502,
    );
  }

  return (await response.json()) as T;
}

async function fetchOptionalGitHubText(
  path: string,
  authorizationHeader: string | null,
): Promise<string | null> {
  const response = await fetchWithTimeout(
    `${GITHUB_API_BASE_URL}${path}`,
    "application/vnd.github.raw+json",
    authorizationHeader,
  );

  if (response.status === 404) {
    return null;
  }

  if (response.status === 403 || response.status === 429) {
    throw new ProjectDetectionError(
      "GitHub API rate limit reached. Configure GITHUB_TOKEN or try again later.",
      429,
    );
  }

  if (!response.ok) {
    throw new ProjectDetectionError(
      `GitHub API request failed with status ${response.status}`,
      502,
    );
  }

  return response.text();
}

function encodePath(value: string): string {
  return value.split("/").map(encodeURIComponent).join("/");
}

async function fetchRootFiles(
  owner: string,
  repo: string,
  branch: string,
  authorizationHeader: string | null,
): Promise<Set<string>> {
  const rootFiles = await fetchGitHubJson<GitHubContentItem[]>(
    `/repos/${owner}/${repo}/contents?ref=${encodeURIComponent(branch)}`,
    authorizationHeader,
  );

  return new Set(rootFiles.map((item) => item.name));
}

async function fetchRootPackageJson(
  owner: string,
  repo: string,
  branch: string,
  authorizationHeader: string | null,
): Promise<PackageJson | null> {
  const rawPackageJson = await fetchOptionalGitHubText(
    `/repos/${owner}/${repo}/contents/${encodePath(
      "package.json",
    )}?ref=${encodeURIComponent(branch)}`,
    authorizationHeader,
  );

  if (!rawPackageJson) {
    return null;
  }

  try {
    return JSON.parse(rawPackageJson) as PackageJson;
  } catch {
    throw new ProjectDetectionError("Root package.json is invalid JSON", 422);
  }
}

function mergeDependencies(
  packageJson: PackageJson | null,
): Record<string, string> {
  return {
    ...(packageJson?.dependencies ?? {}),
    ...(packageJson?.devDependencies ?? {}),
  };
}

function hasDependency(context: DetectionContext, name: string): boolean {
  return Object.prototype.hasOwnProperty.call(context.dependencies, name);
}

function hasAnyFile(context: DetectionContext, files: string[]): string | null {
  return files.find((file) => context.files.has(file)) ?? null;
}

function dependencyMatch(
  context: DetectionContext,
  packageName: string,
): string[] {
  return hasDependency(context, packageName)
    ? [`package.json dependency "${packageName}"`]
    : [];
}

function fileMatch(context: DetectionContext, files: string[]): string[] {
  const file = hasAnyFile(context, files);
  return file ? [`root file "${file}"`] : [];
}

function matchesAny(context: DetectionContext, matchers: string[][]): string[] {
  return matchers.flat();
}

const frameworkPresets: FrameworkPreset[] = [
  {
    slug: "nextjs",
    name: "Next.js",
    buildCommand: "npm run build",
    startCommand: "npm run start",
    match: (context) =>
      matchesAny(context, [
        dependencyMatch(context, "next"),
        fileMatch(context, [
          "next.config.js",
          "next.config.mjs",
          "next.config.ts",
        ]),
      ]),
  },
  {
    slug: "remix",
    name: "Remix",
    buildCommand: "npm run build",
    startCommand: "npm run start",
    match: (context) =>
      matchesAny(context, [
        dependencyMatch(context, "@remix-run/dev"),
        fileMatch(context, [
          "remix.config.js",
          "remix.config.mjs",
          "remix.config.ts",
        ]),
      ]),
  },
  {
    slug: "astro",
    name: "Astro",
    buildCommand: "npm run build",
    startCommand: "npm run preview",
    match: (context) =>
      matchesAny(context, [
        dependencyMatch(context, "astro"),
        fileMatch(context, [
          "astro.config.js",
          "astro.config.mjs",
          "astro.config.ts",
        ]),
      ]),
  },
  {
    slug: "sveltekit",
    name: "SvelteKit",
    buildCommand: "npm run build",
    startCommand: "npm run preview",
    match: (context) =>
      matchesAny(context, [
        dependencyMatch(context, "@sveltejs/kit"),
        fileMatch(context, ["svelte.config.js", "svelte.config.ts"]),
      ]),
  },
  {
    slug: "nuxt",
    name: "Nuxt",
    buildCommand: "npm run build",
    startCommand: "npm run preview",
    match: (context) =>
      matchesAny(context, [
        dependencyMatch(context, "nuxt"),
        fileMatch(context, [
          "nuxt.config.js",
          "nuxt.config.mjs",
          "nuxt.config.ts",
        ]),
      ]),
  },
  {
    slug: "angular",
    name: "Angular",
    buildCommand: "npm run build",
    startCommand: "npm run start",
    match: (context) =>
      matchesAny(context, [
        dependencyMatch(context, "@angular/core"),
        fileMatch(context, ["angular.json"]),
      ]),
  },
  {
    slug: "gatsby",
    name: "Gatsby",
    buildCommand: "npm run build",
    startCommand: "npm run serve",
    match: (context) =>
      matchesAny(context, [
        dependencyMatch(context, "gatsby"),
        fileMatch(context, [
          "gatsby-config.js",
          "gatsby-config.mjs",
          "gatsby-config.ts",
        ]),
      ]),
  },
  {
    slug: "nestjs",
    name: "NestJS",
    buildCommand: "npm run build",
    startCommand: "npm run start:prod",
    match: (context) =>
      matchesAny(context, [
        dependencyMatch(context, "@nestjs/core"),
        fileMatch(context, ["nest-cli.json"]),
      ]),
  },
  {
    slug: "fastify",
    name: "Fastify",
    buildCommand: null,
    startCommand: "npm run start",
    match: (context) => dependencyMatch(context, "fastify"),
  },
  {
    slug: "express",
    name: "Express",
    buildCommand: null,
    startCommand: "npm run start",
    match: (context) => dependencyMatch(context, "express"),
  },
  {
    slug: "vite-react",
    name: "Vite React",
    buildCommand: "npm run build",
    startCommand: "npm run preview",
    match: (context) =>
      hasDependency(context, "vite") && hasDependency(context, "react")
        ? ['package.json dependency "vite"', 'package.json dependency "react"']
        : [],
  },
  {
    slug: "vite-vue",
    name: "Vite Vue",
    buildCommand: "npm run build",
    startCommand: "npm run preview",
    match: (context) =>
      hasDependency(context, "vite") && hasDependency(context, "vue")
        ? ['package.json dependency "vite"', 'package.json dependency "vue"']
        : [],
  },
  {
    slug: "vite-svelte",
    name: "Vite Svelte",
    buildCommand: "npm run build",
    startCommand: "npm run preview",
    match: (context) =>
      hasDependency(context, "vite") && hasDependency(context, "svelte")
        ? ['package.json dependency "vite"', 'package.json dependency "svelte"']
        : [],
  },
  {
    slug: "vite",
    name: "Vite",
    buildCommand: "npm run build",
    startCommand: "npm run preview",
    match: (context) =>
      matchesAny(context, [
        dependencyMatch(context, "vite"),
        fileMatch(context, [
          "vite.config.js",
          "vite.config.mjs",
          "vite.config.ts",
        ]),
      ]),
  },
  {
    slug: "react",
    name: "React",
    buildCommand: "npm run build",
    startCommand: "npm run start",
    match: (context) => dependencyMatch(context, "react-scripts"),
  },
  {
    slug: "vue",
    name: "Vue",
    buildCommand: "npm run build",
    startCommand: "npm run serve",
    match: (context) =>
      matchesAny(context, [
        dependencyMatch(context, "@vue/cli-service"),
        fileMatch(context, ["vue.config.js", "vue.config.ts"]),
      ]),
  },
];

function detectPackageManager(
  files: Set<string>,
  packageJson: PackageJson | null,
): FrameworkDetectionPackageManager {
  const packageManager = packageJson?.packageManager?.toLowerCase() ?? "";

  if (packageManager.startsWith("pnpm@")) {
    return "pnpm";
  }

  if (packageManager.startsWith("yarn@")) {
    return "yarn";
  }

  if (packageManager.startsWith("bun@")) {
    return "bun";
  }

  if (packageManager.startsWith("npm@")) {
    return "npm";
  }

  const lockfilePriority: Array<{
    packageManager: FrameworkDetectionPackageManager;
    files: string[];
  }> = [
    { packageManager: "bun", files: ["bun.lock", "bun.lockb"] },
    { packageManager: "pnpm", files: ["pnpm-lock.yaml"] },
    { packageManager: "yarn", files: ["yarn.lock"] },
    {
      packageManager: "npm",
      files: ["package-lock.json", "npm-shrinkwrap.json"],
    },
  ];

  for (const candidate of lockfilePriority) {
    if (candidate.files.some((file) => files.has(file))) {
      return candidate.packageManager;
    }
  }

  return packageJson ? "npm" : "unknown";
}

function installCommandFor(
  packageManager: FrameworkDetectionPackageManager,
): string | null {
  switch (packageManager) {
    case "bun":
      return "bun install";
    case "npm":
      return "npm install";
    case "pnpm":
      return "pnpm install --frozen-lockfile";
    case "yarn":
      return "yarn install --frozen-lockfile";
    case "unknown":
      return null;
  }

  return null;
}

function runCommandFor(
  packageManager: FrameworkDetectionPackageManager,
  command: string | null,
): string | null {
  if (!command) {
    return null;
  }

  const npmRunPrefix = "npm run ";

  if (!command.startsWith(npmRunPrefix)) {
    return command;
  }

  const scriptName = command.slice(npmRunPrefix.length);

  switch (packageManager) {
    case "bun":
      return `bun run ${scriptName}`;
    case "npm":
      return `npm run ${scriptName}`;
    case "pnpm":
      return `pnpm run ${scriptName}`;
    case "yarn":
      return `yarn ${scriptName}`;
    case "unknown":
      return null;
  }

  return null;
}

function confidenceFor(detectedBy: string[]): FrameworkDetectionConfidence {
  if (detectedBy.some((item) => item.startsWith("package.json dependency"))) {
    return "high";
  }

  if (detectedBy.length > 0) {
    return "medium";
  }

  return "low";
}

function detectFramework(context: DetectionContext): {
  preset: FrameworkPreset;
  detectedBy: string[];
} | null {
  for (const preset of frameworkPresets) {
    const detectedBy = preset.match(context);

    if (detectedBy.length > 0) {
      return {
        preset,
        detectedBy,
      };
    }
  }

  return null;
}

function detectedRootFiles(files: Set<string>): string[] {
  const interestingFiles = [
    "package.json",
    "pnpm-lock.yaml",
    "yarn.lock",
    "bun.lock",
    "bun.lockb",
    "package-lock.json",
    "npm-shrinkwrap.json",
    "next.config.js",
    "next.config.mjs",
    "next.config.ts",
    "vite.config.js",
    "vite.config.mjs",
    "vite.config.ts",
    "nuxt.config.js",
    "nuxt.config.mjs",
    "nuxt.config.ts",
    "svelte.config.js",
    "svelte.config.ts",
    "astro.config.js",
    "astro.config.mjs",
    "astro.config.ts",
    "angular.json",
    "remix.config.js",
    "remix.config.mjs",
    "remix.config.ts",
    "gatsby-config.js",
    "gatsby-config.mjs",
    "gatsby-config.ts",
    "nest-cli.json",
    "vue.config.js",
    "vue.config.ts",
  ];

  return interestingFiles.filter((file) => files.has(file));
}

export const projectDetectionService = {
  async detectFramework(
    repositoryUrl: string,
  ): Promise<FrameworkDetectionResult> {
    const { owner, repo } = parseGitHubRepositoryUrl(repositoryUrl);
    const authorizationHeader =
      await githubService.getAuthorizationHeaderForRepository(repositoryUrl);
    const repository = await fetchGitHubJson<GitHubRepository>(
      `/repos/${owner}/${repo}`,
      authorizationHeader,
    );
    const defaultBranch = repository.default_branch;

    const [files, packageJson] = await Promise.all([
      fetchRootFiles(owner, repo, defaultBranch, authorizationHeader),
      fetchRootPackageJson(owner, repo, defaultBranch, authorizationHeader),
    ]);
    const context: DetectionContext = {
      files,
      dependencies: mergeDependencies(packageJson),
      packageJson,
    };
    const detected = detectFramework(context);
    const packageManager = detectPackageManager(files, packageJson);
    const warnings = [
      "Only root-folder detection is enabled right now.",
      ...(packageJson ? [] : ["Root package.json was not found."]),
    ];

    return {
      repository: {
        owner,
        name: repository.name,
        defaultBranch,
      },
      rootDirectory: ".",
      framework: detected
        ? {
            slug: detected.preset.slug,
            name: detected.preset.name,
            confidence: confidenceFor(detected.detectedBy),
            detectedBy: detected.detectedBy,
          }
        : null,
      packageManager,
      defaults: {
        installCommand: installCommandFor(packageManager),
        buildCommand: runCommandFor(
          packageManager,
          detected?.preset.buildCommand ?? null,
        ),
        startCommand: runCommandFor(
          packageManager,
          detected?.preset.startCommand ?? null,
        ),
      },
      detectedFiles: detectedRootFiles(files),
      warnings,
    };
  },
};
