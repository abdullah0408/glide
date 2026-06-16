import { z } from "zod/v4";
import { normalizeDomain } from "../domain/domain.validation.js";
import type { RouteKind, RouteTargetType } from "./project.types.js";

type ValidationResult<T> =
  | { success: true; data: T }
  | { success: false; error: string };

const ROUTE_KINDS = [
  "primary",
  "custom",
  "preview",
  "dashboard",
] as const satisfies readonly RouteKind[];
const ROUTE_TARGET_TYPES = [
  "service_release",
  "static_response",
] as const satisfies readonly RouteTargetType[];

const optionalIdSchema = (field: string) =>
  z
    .union([z.string({ error: `${field} must be a string` }), z.null()])
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      if (value === null) return null;
      const trimmed = value.trim();
      return trimmed || null;
    });

const optionalTextSchema = (field: string) =>
  z
    .union([z.string({ error: `${field} must be a string` }), z.null()])
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      if (value === null) return null;
      const trimmed = value.trim();
      return trimmed || null;
    });

const optionalPortSchema = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((value) => {
    if (value === undefined) return undefined;
    if (value === null || value === "") return null;
    return Number(value);
  })
  .refine(
    (value) =>
      value === undefined ||
      value === null ||
      (Number.isInteger(value) && value >= 1 && value <= 65535),
    { error: "targetPort must be an integer between 1 and 65535" },
  );

export type CreateRouteInput = {
  hostname: string;
  kind: RouteKind;
  targetType: RouteTargetType;
  projectServiceId: string | null;
  serviceReleaseId: string | null;
  targetHost: string | null;
  targetPort: number | null;
  staticResponse: string | null;
};

export type UpdateRouteInput = Partial<{
  kind: RouteKind;
  targetType: RouteTargetType;
  projectServiceId: string | null;
  serviceReleaseId: string | null;
  targetHost: string | null;
  targetPort: number | null;
  staticResponse: string | null;
}>;

export function validateCreateRoute(
  body: unknown,
): ValidationResult<CreateRouteInput> {
  const schema = z
    .object({
      hostname: z
        .string({ error: "hostname must be a string" })
        .transform((value) => normalizeDomain(value)),
      kind: z.enum(ROUTE_KINDS).optional().default("custom"),
      targetType: z.enum(ROUTE_TARGET_TYPES).optional().default("service_release"),
      projectServiceId: optionalIdSchema("projectServiceId"),
      serviceReleaseId: optionalIdSchema("serviceReleaseId"),
      targetHost: optionalTextSchema("targetHost"),
      targetPort: optionalPortSchema,
      staticResponse: optionalTextSchema("staticResponse"),
    })
    .superRefine((input, ctx) => {
      if (
        input.targetType === "static_response" &&
        !input.staticResponse &&
        !input.targetHost
      ) {
        ctx.addIssue({
          code: "custom",
          message: "staticResponse or targetHost is required for static routes",
        });
      }

      if (
        input.targetType === "service_release" &&
        !input.serviceReleaseId &&
        !input.projectServiceId
      ) {
        ctx.addIssue({
          code: "custom",
          message: "serviceReleaseId or projectServiceId is required",
        });
      }
    })
    .transform((input): CreateRouteInput => ({
      hostname: input.hostname,
      kind: input.kind,
      targetType: input.targetType,
      projectServiceId: input.projectServiceId ?? null,
      serviceReleaseId: input.serviceReleaseId ?? null,
      targetHost: input.targetHost ?? null,
      targetPort: input.targetPort ?? null,
      staticResponse: input.staticResponse ?? null,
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

export function validateUpdateRoute(
  body: unknown,
): ValidationResult<UpdateRouteInput> {
  const schema = z
    .object({
      kind: z.enum(ROUTE_KINDS).optional(),
      targetType: z.enum(ROUTE_TARGET_TYPES).optional(),
      projectServiceId: optionalIdSchema("projectServiceId"),
      serviceReleaseId: optionalIdSchema("serviceReleaseId"),
      targetHost: optionalTextSchema("targetHost"),
      targetPort: optionalPortSchema,
      staticResponse: optionalTextSchema("staticResponse"),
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

  const input: UpdateRouteInput = {};
  if (parsed.data.kind !== undefined) input.kind = parsed.data.kind;
  if (parsed.data.targetType !== undefined) {
    input.targetType = parsed.data.targetType;
  }
  if (parsed.data.projectServiceId !== undefined) {
    input.projectServiceId = parsed.data.projectServiceId;
  }
  if (parsed.data.serviceReleaseId !== undefined) {
    input.serviceReleaseId = parsed.data.serviceReleaseId;
  }
  if (parsed.data.targetHost !== undefined) {
    input.targetHost = parsed.data.targetHost;
  }
  if (parsed.data.targetPort !== undefined) {
    input.targetPort = parsed.data.targetPort;
  }
  if (parsed.data.staticResponse !== undefined) {
    input.staticResponse = parsed.data.staticResponse;
  }

  return { success: true, data: input };
}
