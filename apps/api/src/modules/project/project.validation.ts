import { domainToASCII } from "node:url";
import { normalizeDomain } from "../domain/domain.validation.js";
import type {
  CreateComposeProjectInput,
  CreateGitProjectInput,
  UpdateProjectInput,
} from "./project.types.js";

const DEFAULT_BUILD_COMMAND = "npm run build";
const DEFAULT_START_COMMAND = "npm run start";
const DEFAULT_PORT = 3000;
const GIT_URL_PATTERN =
  /^(https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?|git@github\.com:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?)$/;
const SAFE_DIRECTORY_PATTERN = /^[A-Za-z0-9._/-]+$/;
const SAFE_GIT_REF_PATTERN = /^[A-Za-z0-9._/-]+$/;
const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

type GitValidationResult =
  | {
      success: true;
      data: CreateGitProjectInput;
    }
  | {
      success: false;
      error: string;
    };

type ComposeValidationResult =
  | {
      success: true;
      data: CreateComposeProjectInput;
    }
  | {
      success: false;
      error: string;
    };

type UpdateValidationResult =
  | {
      success: true;
      data: UpdateProjectInput;
    }
  | {
      success: false;
      error: string;
    };

function normalizeText(value: unknown, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`${field} must be a string`);
  }

  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`${field} is required`);
  }

  return trimmed;
}

function normalizeRootDirectory(value: unknown): string {
  if (value === undefined || value === null || value === "") {
    return ".";
  }

  const rootDirectory = normalizeText(value, "rootDirectory")
    .replace(/^\/+/, "")
    .replace(/\/+$/, "");

  if (!rootDirectory || rootDirectory === ".") {
    return ".";
  }

  if (
    rootDirectory.includes("..") ||
    rootDirectory.includes("\\") ||
    !SAFE_DIRECTORY_PATTERN.test(rootDirectory)
  ) {
    throw new Error("rootDirectory must be a safe relative path");
  }

  return rootDirectory;
}

export function normalizeGitRef(value: unknown): string {
  if (value === undefined || value === null || value === "") {
    return "";
  }

  const branch = normalizeText(value, "branch")
    .replace(/^refs\/heads\//, "")
    .replace(/^\/+/, "")
    .replace(/\/+$/, "");

  if (!branch) {
    return "";
  }

  if (
    branch.includes("..") ||
    branch.includes("\\") ||
    branch.startsWith("-") ||
    !SAFE_GIT_REF_PATTERN.test(branch)
  ) {
    throw new Error("branch must be a safe Git branch, tag, or commit ref");
  }

  return branch;
}

function normalizeCommand(
  value: unknown,
  fallback: string,
  field: string,
): string {
  if (value === undefined || value === null || value === "") {
    return fallback;
  }

  return normalizeText(value, field);
}

function normalizePort(value: unknown): number {
  if (value === undefined || value === null || value === "") {
    return DEFAULT_PORT;
  }

  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("port must be an integer between 1 and 65535");
  }

  return port;
}

function normalizeOptionalId(value: unknown, field: string): string | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (typeof value !== "string") {
    throw new Error(`${field} must be a string`);
  }

  const trimmed = value.trim();
  return trimmed || null;
}

function normalizeEnvironmentVariables(value: unknown): string {
  if (value === undefined || value === null || value === "") {
    return "";
  }

  if (typeof value === "string" && !value.trim()) {
    return "";
  }

  const raw = normalizeText(value, "environmentVariables");
  const lines = raw
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));

  for (const line of lines) {
    const separatorIndex = line.indexOf("=");

    if (separatorIndex <= 0) {
      throw new Error("environmentVariables must use KEY=value lines");
    }

    const key = line.slice(0, separatorIndex);

    if (!ENV_KEY_PATTERN.test(key)) {
      throw new Error(`Invalid environment variable name: ${key}`);
    }
  }

  return lines.join("\n");
}

function slugifyName(name: string): string {
  const ascii = domainToASCII(name.toLowerCase());
  const slug = ascii
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);

  return slug || "app";
}

export function defaultProjectDomain(name: string, baseDomain: string): string {
  return normalizeDomain(`${slugifyName(name)}.${baseDomain}`);
}

export function validateCreateProject(
  body: unknown,
  baseDomain: string,
): GitValidationResult {
  if (!body || typeof body !== "object") {
    return { success: false, error: "Body must be an object" };
  }

  const data = body as Record<string, unknown>;

  try {
    const name = normalizeText(data.name, "name");
    const repositoryUrl = normalizeText(data.repositoryUrl, "repositoryUrl");

    if (!GIT_URL_PATTERN.test(repositoryUrl)) {
      throw new Error("repositoryUrl must be a GitHub repository URL");
    }

    return {
      success: true,
      data: {
        kind: "git",
        name,
        repositoryUrl,
        branch: normalizeGitRef(data.branch),
        rootDirectory: normalizeRootDirectory(data.rootDirectory),
        buildCommand: normalizeCommand(
          data.buildCommand,
          DEFAULT_BUILD_COMMAND,
          "buildCommand",
        ),
        startCommand: normalizeCommand(
          data.startCommand,
          DEFAULT_START_COMMAND,
          "startCommand",
        ),
        environmentVariables: normalizeEnvironmentVariables(
          data.environmentVariables,
        ),
        port: normalizePort(data.port),
        domain:
          typeof data.domain === "string" && data.domain.trim()
            ? normalizeDomain(data.domain)
            : defaultProjectDomain(name, baseDomain),
        defaultBuildServerId: normalizeOptionalId(
          data.defaultBuildServerId,
          "defaultBuildServerId",
        ),
        defaultDeployServerId: normalizeOptionalId(
          data.defaultDeployServerId,
          "defaultDeployServerId",
        ),
      },
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "invalid project",
    };
  }
}

export function validateCreateComposeProject(
  body: unknown,
  options: {
    baseDomain: string;
    composeFile: string;
    templateSlug: string | null;
    primaryContainerPort: number;
  },
): ComposeValidationResult {
  if (!body || typeof body !== "object") {
    return { success: false, error: "Body must be an object" };
  }

  const data = body as Record<string, unknown>;

  try {
    const name = normalizeText(data.name, "name");

    return {
      success: true,
      data: {
        kind: "compose",
        name,
        domain:
          typeof data.domain === "string" && data.domain.trim()
            ? normalizeDomain(data.domain)
            : defaultProjectDomain(name, options.baseDomain),
        environmentVariables: normalizeEnvironmentVariables(
          data.environmentVariables,
        ),
        composeFile: options.composeFile,
        templateSlug: options.templateSlug,
        port: options.primaryContainerPort,
        defaultBuildServerId: normalizeOptionalId(
          data.defaultBuildServerId,
          "defaultBuildServerId",
        ),
        defaultDeployServerId: normalizeOptionalId(
          data.defaultDeployServerId,
          "defaultDeployServerId",
        ),
      },
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "invalid compose project",
    };
  }
}

export function normalizeProjectName(value: unknown): string {
  return normalizeText(value, "name");
}

export {
  defaultProjectDomain as defaultDomainForProjectName,
  normalizeEnvironmentVariables,
  normalizePort,
};

export function validateUpdateProject(body: unknown): UpdateValidationResult {
  if (!body || typeof body !== "object") {
    return { success: false, error: "Body must be an object" };
  }

  const data = body as Record<string, unknown>;
  const input: UpdateProjectInput = {};

  try {
    if (data.name !== undefined) {
      input.name = normalizeText(data.name, "name");
    }

    if (data.repositoryUrl !== undefined) {
      const repositoryUrl = normalizeText(data.repositoryUrl, "repositoryUrl");

      if (!GIT_URL_PATTERN.test(repositoryUrl)) {
        throw new Error("repositoryUrl must be a GitHub repository URL");
      }

      input.repositoryUrl = repositoryUrl;
    }

    if (data.branch !== undefined) {
      input.branch = normalizeGitRef(data.branch);
    }

    if (data.rootDirectory !== undefined) {
      input.rootDirectory = normalizeRootDirectory(data.rootDirectory);
    }

    if (data.buildCommand !== undefined) {
      input.buildCommand = normalizeCommand(
        data.buildCommand,
        DEFAULT_BUILD_COMMAND,
        "buildCommand",
      );
    }

    if (data.startCommand !== undefined) {
      input.startCommand = normalizeCommand(
        data.startCommand,
        DEFAULT_START_COMMAND,
        "startCommand",
      );
    }

    if (data.environmentVariables !== undefined) {
      input.environmentVariables = normalizeEnvironmentVariables(
        data.environmentVariables,
      );
    }

    if (data.port !== undefined) {
      input.port = normalizePort(data.port);
    }

    if (data.domain !== undefined) {
      input.domain = normalizeDomain(normalizeText(data.domain, "domain"));
    }

    if (data.defaultBuildServerId !== undefined) {
      input.defaultBuildServerId = normalizeOptionalId(
        data.defaultBuildServerId,
        "defaultBuildServerId",
      );
    }

    if (data.defaultDeployServerId !== undefined) {
      input.defaultDeployServerId = normalizeOptionalId(
        data.defaultDeployServerId,
        "defaultDeployServerId",
      );
    }

    if (Object.keys(input).length === 0) {
      return { success: false, error: "At least one field is required" };
    }

    return {
      success: true,
      data: input,
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "invalid project update",
    };
  }
}
