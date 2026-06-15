import { z } from "zod/v4";
import { normalizeGitRef } from "./project.validation.js";

type ValidationResult<T> =
  | {
      success: true;
      data: T;
    }
  | {
      success: false;
      error: string;
    };

export type CreateReleaseGroupInput = {
  commitSelection: Record<string, string>;
  serviceIds: string[] | null;
  buildServerId: string | null;
  deployServerId: string | null;
};

export type PromoteReleaseGroupInput = {
  acceptPartialPromotionWarning: boolean;
};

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

const idListSchema = z
  .array(z.string({ error: "serviceIds must contain strings" }).trim().min(1))
  .optional()
  .transform((value) => {
    if (!value || value.length === 0) {
      return null;
    }

    return [...new Set(value)];
  });

const commitSelectionSchema = z
  .record(z.string(), z.string())
  .optional()
  .transform((value) => {
    const selection: Record<string, string> = {};

    for (const [key, ref] of Object.entries(value ?? {})) {
      const normalizedKey = key.trim();
      const normalizedRef = normalizeGitRef(ref);

      if (normalizedKey && normalizedRef) {
        selection[normalizedKey] = normalizedRef;
      }
    }

    return selection;
  });

export function validateCreateReleaseGroup(
  body: unknown,
): ValidationResult<CreateReleaseGroupInput> {
  const schema = z
    .object({
      commitSelection: commitSelectionSchema,
      serviceIds: idListSchema,
      buildServerId: optionalIdSchema("buildServerId"),
      deployServerId: optionalIdSchema("deployServerId"),
    })
    .transform(
      (input): CreateReleaseGroupInput => ({
        commitSelection: input.commitSelection,
        serviceIds: input.serviceIds,
        buildServerId: input.buildServerId,
        deployServerId: input.deployServerId,
      }),
    );

  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input",
    };
  }

  return { success: true, data: parsed.data };
}

export function validatePromoteReleaseGroup(
  body: unknown,
): ValidationResult<PromoteReleaseGroupInput> {
  const schema = z
    .object({
      acceptPartialPromotionWarning: z.boolean().optional().default(false),
    })
    .transform((input): PromoteReleaseGroupInput => ({
      acceptPartialPromotionWarning: input.acceptPartialPromotionWarning,
    }));

  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input",
    };
  }

  return { success: true, data: parsed.data };
}
