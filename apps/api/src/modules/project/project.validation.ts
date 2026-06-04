import { domainToASCII } from "node:url";
import { z } from "zod/v4";
import { normalizeDomain } from "../domain/domain.validation.js";
import type {
  CreateComposeProjectInput,
  CreateGitProjectInput,
  UpdateProjectInput,
} from "./project.types.js";

type ValidationResult<T> =
  | {
      success: true;
      data: T;
    }
  | {
      success: false;
      error: string;
    };

const DEFAULT_BUILD_COMMAND = "npm run build";
const DEFAULT_START_COMMAND = "npm run start";
const DEFAULT_PORT = 3000;
const GIT_URL_PATTERN =
  /^(https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?|git@github\.com:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?)$/;
const SAFE_DIRECTORY_PATTERN = /^[A-Za-z0-9._/-]+$/;
const SAFE_GIT_REF_PATTERN = /^[A-Za-z0-9._/-]+$/;
const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

const requiredText = (field: string) =>
  z
    .string({ error: `${field} must be a string` })
    .trim()
    .min(1, { error: `${field} is required` });

const optionalIdSchema = (field: string) =>
  z
    .union([z.string({ error: `${field} must be a string` }), z.null()])
    .optional()
    .transform((value) => {
      if (value === undefined || value === null || value === "") {
        return null;
      }

      return value.trim() || null;
    });

const rootDirectorySchema = z
  .union([z.string({ error: "rootDirectory must be a string" }), z.null()])
  .optional()
  .transform((value) => {
    if (value === undefined || value === null || value === "") {
      return ".";
    }

    return value.trim().replace(/^\/+/, "").replace(/\/+$/, "");
  })
  .superRefine((rootDirectory, ctx) => {
    if (!rootDirectory || rootDirectory === ".") {
      return;
    }

    if (
      rootDirectory.includes("..") ||
      rootDirectory.includes("\\") ||
      !SAFE_DIRECTORY_PATTERN.test(rootDirectory)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "rootDirectory must be a safe relative path",
      });
    }
  })
  .transform((rootDirectory) =>
    !rootDirectory || rootDirectory === "." ? "." : rootDirectory,
  );

const gitRefSchema = z
  .union([z.string({ error: "branch must be a string" }), z.null()])
  .optional()
  .transform((value) => {
    if (value === undefined || value === null || value === "") {
      return "";
    }

    return value
      .trim()
      .replace(/^refs\/heads\//, "")
      .replace(/^\/+/, "")
      .replace(/\/+$/, "");
  })
  .superRefine((branch, ctx) => {
    if (!branch) {
      return;
    }

    if (
      branch.includes("..") ||
      branch.includes("\\") ||
      branch.startsWith("-") ||
      !SAFE_GIT_REF_PATTERN.test(branch)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "branch must be a safe Git branch, tag, or commit ref",
      });
    }
  });

const commandSchema = (field: string, fallback: string) =>
  z
    .union([z.string({ error: `${field} must be a string` }), z.null()])
    .optional()
    .transform((value, ctx) => {
      if (value === undefined || value === null || value === "") {
        return fallback;
      }

      const normalized = value.trim();
      if (!normalized) {
        ctx.addIssue({ code: "custom", message: `${field} is required` });
        return z.NEVER;
      }

      return normalized;
    });

const portSchema = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((value) => {
    if (value === undefined || value === null || value === "") {
      return DEFAULT_PORT;
    }

    return Number(value);
  })
  .refine((port) => Number.isInteger(port) && port >= 1 && port <= 65535, {
    error: "port must be an integer between 1 and 65535",
  });

const environmentVariablesSchema = z
  .union([z.string({ error: "environmentVariables must be a string" }), z.null()])
  .optional()
  .transform((value) => {
    if (value === undefined || value === null || value === "") {
      return [];
    }

    return value
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"));
  })
  .superRefine((lines, ctx) => {
    for (const line of lines) {
      const separatorIndex = line.indexOf("=");

      if (separatorIndex <= 0) {
        ctx.addIssue({
          code: "custom",
          message: "environmentVariables must use KEY=value lines",
        });
        return;
      }

      const key = line.slice(0, separatorIndex);

      if (!ENV_KEY_PATTERN.test(key)) {
        ctx.addIssue({
          code: "custom",
          message: `Invalid environment variable name: ${key}`,
        });
        return;
      }
    }
  })
  .transform((lines) => lines.join("\n"));

const domainInputSchema = z
  .string({ error: "domain must be a string" })
  .transform((value) => normalizeDomain(value));

const repositoryUrlSchema = requiredText("repositoryUrl").regex(GIT_URL_PATTERN, {
  error: "repositoryUrl must be a GitHub repository URL",
});

export function normalizeGitRef(value: unknown): string {
  return gitRefSchema.parse(value);
}

export function normalizePort(value: unknown): number {
  return portSchema.parse(value);
}

export function normalizeEnvironmentVariables(value: unknown): string {
  return environmentVariablesSchema.parse(value);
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
): ValidationResult<CreateGitProjectInput> {
  const schema = z
    .object({
      name: requiredText("name"),
      repositoryUrl: repositoryUrlSchema,
      branch: gitRefSchema,
      rootDirectory: rootDirectorySchema,
      buildCommand: commandSchema("buildCommand", DEFAULT_BUILD_COMMAND),
      startCommand: commandSchema("startCommand", DEFAULT_START_COMMAND),
      environmentVariables: environmentVariablesSchema,
      port: portSchema,
      domain: domainInputSchema.optional(),
      defaultBuildServerId: optionalIdSchema("defaultBuildServerId"),
      defaultDeployServerId: optionalIdSchema("defaultDeployServerId"),
    })
    .transform((input): CreateGitProjectInput => ({
      kind: "git",
      name: input.name,
      repositoryUrl: input.repositoryUrl,
      branch: input.branch,
      rootDirectory: input.rootDirectory,
      buildCommand: input.buildCommand,
      startCommand: input.startCommand,
      environmentVariables: input.environmentVariables,
      port: input.port,
      domain: input.domain ?? defaultProjectDomain(input.name, baseDomain),
      defaultBuildServerId: input.defaultBuildServerId,
      defaultDeployServerId: input.defaultDeployServerId,
    }));

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input",
    };
  }

  return { success: true, data: parsed.data };
}

export function validateCreateComposeProject(
  body: unknown,
  options: {
    baseDomain: string;
    composeFile: string;
    templateSlug: string | null;
    primaryContainerPort: number;
  },
): ValidationResult<CreateComposeProjectInput> {
  const schema = z
    .object({
      name: requiredText("name"),
      domain: domainInputSchema.optional(),
      environmentVariables: environmentVariablesSchema,
      defaultBuildServerId: optionalIdSchema("defaultBuildServerId"),
      defaultDeployServerId: optionalIdSchema("defaultDeployServerId"),
    })
    .transform((input): CreateComposeProjectInput => ({
      kind: "compose",
      name: input.name,
      domain: input.domain ?? defaultProjectDomain(input.name, options.baseDomain),
      environmentVariables: input.environmentVariables,
      composeFile: options.composeFile,
      templateSlug: options.templateSlug,
      port: options.primaryContainerPort,
      defaultBuildServerId: input.defaultBuildServerId,
      defaultDeployServerId: input.defaultDeployServerId,
    }));

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input",
    };
  }

  return { success: true, data: parsed.data };
}

export function normalizeProjectName(value: unknown): string {
  return requiredText("name").parse(value);
}

export { defaultProjectDomain as defaultDomainForProjectName };

export function validateUpdateProject(
  body: unknown,
): ValidationResult<UpdateProjectInput> {
  const schema = z
    .object({
      name: requiredText("name").optional(),
      repositoryUrl: repositoryUrlSchema.optional(),
      branch: gitRefSchema.optional(),
      rootDirectory: rootDirectorySchema.optional(),
      buildCommand: commandSchema("buildCommand", DEFAULT_BUILD_COMMAND).optional(),
      startCommand: commandSchema("startCommand", DEFAULT_START_COMMAND).optional(),
      environmentVariables: environmentVariablesSchema.optional(),
      port: portSchema.optional(),
      domain: domainInputSchema.optional(),
      defaultBuildServerId: optionalIdSchema("defaultBuildServerId").optional(),
      defaultDeployServerId: optionalIdSchema("defaultDeployServerId").optional(),
    })
    .refine((input) => Object.keys(input).length > 0, {
      error: "At least one field is required",
    });

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input",
    };
  }

  const input: UpdateProjectInput = {};
  if (parsed.data.name !== undefined) input.name = parsed.data.name;
  if (parsed.data.repositoryUrl !== undefined) {
    input.repositoryUrl = parsed.data.repositoryUrl;
  }
  if (parsed.data.branch !== undefined) input.branch = parsed.data.branch;
  if (parsed.data.rootDirectory !== undefined) {
    input.rootDirectory = parsed.data.rootDirectory;
  }
  if (parsed.data.buildCommand !== undefined) {
    input.buildCommand = parsed.data.buildCommand;
  }
  if (parsed.data.startCommand !== undefined) {
    input.startCommand = parsed.data.startCommand;
  }
  if (parsed.data.environmentVariables !== undefined) {
    input.environmentVariables = parsed.data.environmentVariables;
  }
  if (parsed.data.port !== undefined) input.port = parsed.data.port;
  if (parsed.data.domain !== undefined) input.domain = parsed.data.domain;
  if (parsed.data.defaultBuildServerId !== undefined) {
    input.defaultBuildServerId = parsed.data.defaultBuildServerId;
  }
  if (parsed.data.defaultDeployServerId !== undefined) {
    input.defaultDeployServerId = parsed.data.defaultDeployServerId;
  }

  return { success: true, data: input };
}
