import { domainToASCII } from "node:url";
import type { CreateDomainInput, UpdateDomainInput } from "./domain.types.js";

const DOMAIN_PATTERN =
  /^(?=.{1,253}$)(?!-)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

type DomainValidationResult =
  | {
      success: true;
      data: CreateDomainInput;
    }
  | {
      success: false;
      error: string;
    };

type UpdateDomainValidationResult =
  | {
      success: true;
      data: UpdateDomainInput;
    }
  | {
      success: false;
      error: string;
    };

function normalizeProjectId(value: unknown): string | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (typeof value !== "string") {
    throw new Error("projectId must be a string");
  }

  const trimmed = value.trim();
  return trimmed || null;
}

export function normalizeDomain(input: unknown): string {
  if (typeof input !== "string") {
    throw new Error("domain must be a string");
  }

  const trimmed = input.trim().toLowerCase();

  if (!trimmed) {
    throw new Error("domain is required");
  }

  if (trimmed.includes("://")) {
    throw new Error("domain must not include a protocol");
  }

  if (
    trimmed.includes("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("?") ||
    trimmed.includes("#")
  ) {
    throw new Error("domain must not include a path or query string");
  }

  const withoutTrailingDot = trimmed.endsWith(".")
    ? trimmed.slice(0, -1)
    : trimmed;
  const ascii = domainToASCII(withoutTrailingDot);

  if (!ascii || !DOMAIN_PATTERN.test(ascii)) {
    throw new Error("domain must be a valid hostname");
  }

  return ascii;
}

export function validateCreateDomain(body: unknown): DomainValidationResult {
  const data =
    typeof body === "object" && body !== null
      ? (body as { domain?: unknown; projectId?: unknown })
      : {};

  try {
    return {
      success: true,
      data: {
        domain: normalizeDomain(data.domain),
        projectId: normalizeProjectId(data.projectId),
      },
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "invalid domain",
    };
  }
}

export function validateUpdateDomain(
  body: unknown,
): UpdateDomainValidationResult {
  const data =
    typeof body === "object" && body !== null
      ? (body as { projectId?: unknown })
      : {};

  try {
    return {
      success: true,
      data: {
        projectId: normalizeProjectId(data.projectId),
      },
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "invalid domain",
    };
  }
}
