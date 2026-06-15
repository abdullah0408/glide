import { domainToASCII } from "node:url";
import { z } from "zod/v4";
import { normalizeDomain } from "../domain/domain.validation.js";
import type {
  BuildStrategy,
  CreateComposeProjectInput,
  CreateGitProjectInput,
  CreateProjectEnvironmentInput,
  CreateServiceInput,
  UpdateProjectEnvironmentInput,
  UpdateProjectInput,
  UpdateProjectServiceInput,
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
const SAFE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const BUILD_STRATEGIES = [
  "auto",
  "dockerfile",
  "compose-service",
  "nixpacks",
  "buildpack",
] as const satisfies readonly BuildStrategy[];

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

const nullablePortSchema = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((value) => {
    if (value === undefined || value === null || value === "") {
      return null;
    }

    return Number(value);
  })
  .refine((port) => port === null || (Number.isInteger(port) && port >= 1 && port <= 65535), {
    error: "port must be an integer between 1 and 65535",
  });

const optionalNullablePortSchema = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((value) => {
    if (value === undefined) {
      return undefined;
    }

    if (value === null || value === "") {
      return null;
    }

    return Number(value);
  })
  .refine(
    (port) =>
      port === undefined ||
      port === null ||
      (Number.isInteger(port) && port >= 1 && port <= 65535),
    {
      error: "port must be an integer between 1 and 65535",
    },
  );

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

const slugSchema = (field = "slug") =>
  z
    .string({ error: `${field} must be a string` })
    .trim()
    .toLowerCase()
    .min(1, { error: `${field} is required` })
    .max(64, { error: `${field} must be 64 characters or fewer` })
    .regex(SAFE_SLUG_PATTERN, {
      error: `${field} must use lowercase letters, numbers, and single hyphens`,
    });

const optionalNullableTextSchema = (field: string) =>
  z
    .union([z.string({ error: `${field} must be a string` }), z.null()])
    .optional()
    .transform((value) => {
      if (value === undefined) {
        return undefined;
      }

      if (value === null) {
        return null;
      }

      const normalized = value.trim();
      return normalized || null;
    });

const retentionCountSchema = (field: string, fallback: number) =>
  z
    .union([z.number(), z.string(), z.null()])
    .optional()
    .transform((value) => {
      if (value === undefined || value === null || value === "") {
        return fallback;
      }

      return Number(value);
    })
    .refine((value) => Number.isInteger(value) && value >= 1 && value <= 100, {
      error: `${field} must be an integer between 1 and 100`,
    });

const logRetentionDaysSchema = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((value) => {
    if (value === undefined || value === null || value === "") {
      return 30;
    }

    return Number(value);
  })
  .refine((value) => Number.isInteger(value) && value >= 1 && value <= 3650, {
    error: "logRetentionDays must be an integer between 1 and 3650",
  });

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
      domain: input.domain ?? null,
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
      domain: input.domain ?? null,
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

export function validateCreateEnvironment(
  body: unknown,
  projectId: string,
): ValidationResult<CreateProjectEnvironmentInput> {
  const schema = z
    .object({
      name: requiredText("name"),
      slug: slugSchema().optional(),
      environmentVariables: environmentVariablesSchema,
      releaseRetentionCount: retentionCountSchema("releaseRetentionCount", 3),
      imageRetentionCount: retentionCountSchema("imageRetentionCount", 5),
      logRetentionDays: logRetentionDaysSchema,
    })
    .transform((input): CreateProjectEnvironmentInput => ({
      projectId,
      name: input.name,
      slug: input.slug ?? slugifyName(input.name),
      environmentVariables: input.environmentVariables,
      releaseRetentionCount: input.releaseRetentionCount,
      imageRetentionCount: input.imageRetentionCount,
      logRetentionDays: input.logRetentionDays,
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

export function validateUpdateEnvironment(
  body: unknown,
): ValidationResult<UpdateProjectEnvironmentInput> {
  const schema = z
    .object({
      name: requiredText("name").optional(),
      environmentVariables: environmentVariablesSchema.optional(),
      releaseRetentionCount: retentionCountSchema(
        "releaseRetentionCount",
        3,
      ).optional(),
      imageRetentionCount: retentionCountSchema(
        "imageRetentionCount",
        5,
      ).optional(),
      logRetentionDays: logRetentionDaysSchema.optional(),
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

  const input: UpdateProjectEnvironmentInput = {};
  if (parsed.data.name !== undefined) input.name = parsed.data.name;
  if (parsed.data.environmentVariables !== undefined) {
    input.environmentVariables = parsed.data.environmentVariables;
  }
  if (parsed.data.releaseRetentionCount !== undefined) {
    input.releaseRetentionCount = parsed.data.releaseRetentionCount;
  }
  if (parsed.data.imageRetentionCount !== undefined) {
    input.imageRetentionCount = parsed.data.imageRetentionCount;
  }
  if (parsed.data.logRetentionDays !== undefined) {
    input.logRetentionDays = parsed.data.logRetentionDays;
  }

  return { success: true, data: input };
}

export function validateCreateService(
  body: unknown,
): ValidationResult<CreateServiceInput> {
  const schema = z
    .object({
      name: requiredText("name"),
      slug: slugSchema().optional(),
      repositoryUrl: z
        .union([repositoryUrlSchema, z.literal(""), z.null()])
        .optional()
        .transform((value) => value ?? ""),
      gitRef: gitRefSchema,
      rootDirectory: rootDirectorySchema,
      buildStrategy: z.enum(BUILD_STRATEGIES).optional().default("auto"),
      dockerfilePath: optionalNullableTextSchema("dockerfilePath"),
      composeServiceName: optionalNullableTextSchema("composeServiceName"),
      port: nullablePortSchema,
      healthCheckPath: optionalNullableTextSchema("healthCheckPath"),
      requiredForPromotion: z.boolean().optional().default(true),
      isPublic: z.boolean().optional().default(true),
    })
    .transform((input): CreateServiceInput => ({
      name: input.name,
      slug: input.slug ?? slugifyName(input.name),
      repositoryUrl: input.repositoryUrl,
      gitRef: input.gitRef,
      rootDirectory: input.rootDirectory,
      buildStrategy: input.buildStrategy,
      dockerfilePath: input.dockerfilePath ?? null,
      composeServiceName: input.composeServiceName ?? null,
      port: input.port,
      healthCheckPath: input.healthCheckPath ?? null,
      requiredForPromotion: input.requiredForPromotion,
      isPublic: input.isPublic,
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

export function validateUpdateService(
  body: unknown,
): ValidationResult<UpdateProjectServiceInput> {
  const schema = z
    .object({
      name: requiredText("name").optional(),
      repositoryUrl: z
        .union([repositoryUrlSchema, z.literal(""), z.null()])
        .optional()
        .transform((value) => {
          if (value === undefined) return undefined;
          return value ?? "";
        }),
      gitRef: gitRefSchema.optional(),
      rootDirectory: rootDirectorySchema.optional(),
      buildStrategy: z.enum(BUILD_STRATEGIES).optional(),
      dockerfilePath: optionalNullableTextSchema("dockerfilePath"),
      composeServiceName: optionalNullableTextSchema("composeServiceName"),
      port: optionalNullablePortSchema,
      healthCheckPath: optionalNullableTextSchema("healthCheckPath"),
      requiredForPromotion: z.boolean().optional(),
      isPublic: z.boolean().optional(),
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

  const input: UpdateProjectServiceInput = {};
  if (parsed.data.name !== undefined) input.name = parsed.data.name;
  if (parsed.data.repositoryUrl !== undefined) {
    input.repositoryUrl = parsed.data.repositoryUrl;
  }
  if (parsed.data.gitRef !== undefined) input.gitRef = parsed.data.gitRef;
  if (parsed.data.rootDirectory !== undefined) {
    input.rootDirectory = parsed.data.rootDirectory;
  }
  if (parsed.data.buildStrategy !== undefined) {
    input.buildStrategy = parsed.data.buildStrategy;
  }
  if (parsed.data.dockerfilePath !== undefined) {
    input.dockerfilePath = parsed.data.dockerfilePath;
  }
  if (parsed.data.composeServiceName !== undefined) {
    input.composeServiceName = parsed.data.composeServiceName;
  }
  if (parsed.data.port !== undefined) input.port = parsed.data.port;
  if (parsed.data.healthCheckPath !== undefined) {
    input.healthCheckPath = parsed.data.healthCheckPath;
  }
  if (parsed.data.requiredForPromotion !== undefined) {
    input.requiredForPromotion = parsed.data.requiredForPromotion;
  }
  if (parsed.data.isPublic !== undefined) {
    input.isPublic = parsed.data.isPublic;
  }

  return { success: true, data: input };
}
