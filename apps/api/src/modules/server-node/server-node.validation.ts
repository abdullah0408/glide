import type { ServerNodeCapability } from "@glide/shared";
import { z } from "zod/v4";
import type {
  RegisterServerNodeInput,
  UpdateServerNodeInput,
} from "./server-node.types.js";

type ValidationResult<T> =
  | {
      success: true;
      data: T;
    }
  | {
      success: false;
      error: string;
    };

const capabilitySchema = z.enum(
  ["build", "deploy", "swarm", "caddy", "registry", "backup"],
  {
  error: "capabilities contains an unsupported value",
  },
);

const capabilitiesSchema = z
  .array(capabilitySchema, { error: "capabilities must be an array" })
  .transform((capabilities) => [...new Set(capabilities)] as ServerNodeCapability[]);

const defaultCapabilitiesSchema = capabilitiesSchema
  .optional()
  .transform(
    (capabilities) =>
      capabilities ??
      (["build", "deploy", "swarm", "caddy", "registry"] as ServerNodeCapability[]),
  );

const requiredStringSchema = (field: string) =>
  z
    .string({ error: `${field} must be a string` })
    .trim()
    .min(1, { error: `${field} is required` });

const optionalStringSchema = (field: string) =>
  z
    .string({ error: `${field} must be a string` })
    .trim()
    .optional()
    .transform((value) => value || undefined);

const optionalBooleanSchema = (field: string) =>
  z.boolean({ error: `${field} must be a boolean` }).optional();

export function validateRegisterServerNode(
  body: unknown,
): ValidationResult<RegisterServerNodeInput> {
  const schema = z.object({
    token: requiredStringSchema("token"),
    name: requiredStringSchema("name"),
    workerUrl: requiredStringSchema("workerUrl"),
    routingHost: requiredStringSchema("routingHost"),
    capabilities: defaultCapabilitiesSchema,
    allowInsecureWorkerHttp: optionalBooleanSchema("allowInsecureWorkerHttp")
      .optional()
      .default(false),
    version: optionalStringSchema("version").transform((value) => value ?? null),
  });

  const parsed = schema.safeParse(body);
  return parsed.success
    ? { success: true, data: parsed.data }
    : {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Invalid input",
      };
}

export function validateUpdateServerNode(
  body: unknown,
): ValidationResult<UpdateServerNodeInput> {
  const schema = z
    .object({
      name: optionalStringSchema("name"),
      workerUrl: optionalStringSchema("workerUrl"),
      routingHost: optionalStringSchema("routingHost"),
      capabilities: capabilitiesSchema.optional(),
      allowInsecureWorkerHttp: optionalBooleanSchema("allowInsecureWorkerHttp"),
      version: optionalStringSchema("version").transform((value) =>
        value === undefined ? undefined : value ?? null,
      ),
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

  const input: UpdateServerNodeInput = {};
  if (parsed.data.name !== undefined) input.name = parsed.data.name;
  if (parsed.data.workerUrl !== undefined) input.workerUrl = parsed.data.workerUrl;
  if (parsed.data.routingHost !== undefined) {
    input.routingHost = parsed.data.routingHost;
  }
  if (parsed.data.capabilities !== undefined) {
    input.capabilities = parsed.data.capabilities;
  }
  if (parsed.data.allowInsecureWorkerHttp !== undefined) {
    input.allowInsecureWorkerHttp = parsed.data.allowInsecureWorkerHttp;
  }
  if (parsed.data.version !== undefined) input.version = parsed.data.version;

  return { success: true, data: input };
}
