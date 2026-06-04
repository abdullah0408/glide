import { domainToASCII } from "node:url";
import { z } from "zod/v4";
import type { CreateDomainInput, UpdateDomainInput } from "./domain.types.js";

type ValidationResult<T> =
  | {
      success: true;
      data: T;
    }
  | {
      success: false;
      error: string;
    };

const DOMAIN_PATTERN =
  /^(?=.{1,253}$)(?!-)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

const projectIdSchema = z
  .union([z.string({ error: "projectId must be a string" }), z.null()])
  .optional()
  .transform((value) => {
    if (value === undefined || value === null || value === "") {
      return null;
    }

    return value.trim() || null;
  });

const domainSchema = z
  .string({ error: "domain must be a string" })
  .transform((value) => value.trim().toLowerCase())
  .superRefine((domain, ctx) => {
    if (!domain) {
      ctx.addIssue({ code: "custom", message: "domain is required" });
      return;
    }

    if (domain.includes("://")) {
      ctx.addIssue({
        code: "custom",
        message: "domain must not include a protocol",
      });
      return;
    }

    if (
      domain.includes("/") ||
      domain.includes("\\") ||
      domain.includes("?") ||
      domain.includes("#")
    ) {
      ctx.addIssue({
        code: "custom",
        message: "domain must not include a path or query string",
      });
      return;
    }

    const withoutTrailingDot = domain.endsWith(".")
      ? domain.slice(0, -1)
      : domain;
    const ascii = domainToASCII(withoutTrailingDot);

    if (!ascii || !DOMAIN_PATTERN.test(ascii)) {
      ctx.addIssue({ code: "custom", message: "domain must be a valid hostname" });
    }
  })
  .transform((domain) => {
    const withoutTrailingDot = domain.endsWith(".")
      ? domain.slice(0, -1)
      : domain;
    return domainToASCII(withoutTrailingDot);
  });

export function normalizeDomain(input: unknown): string {
  return domainSchema.parse(input);
}

export function validateCreateDomain(
  body: unknown,
): ValidationResult<CreateDomainInput> {
  const schema = z.object({
    domain: domainSchema,
    projectId: projectIdSchema,
  });

  const parsed = schema.safeParse(body);
  return parsed.success
    ? { success: true, data: parsed.data }
    : {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Invalid input",
      };
}

export function validateUpdateDomain(
  body: unknown,
): ValidationResult<UpdateDomainInput> {
  const schema = z.object({
    projectId: projectIdSchema,
  });

  const parsed = schema.safeParse(body);
  return parsed.success
    ? { success: true, data: parsed.data }
    : {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Invalid input",
      };
}
