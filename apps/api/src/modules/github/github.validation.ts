import { z } from "zod/v4";
import type {
  SaveConnectorConnectionInput,
  UpdateGithubSettingsInput,
} from "./github.types.js";

type ValidationResult<T> =
  | {
      success: true;
      data: T;
    }
  | {
      success: false;
      error: string;
    };

const optionalStringSchema = (field: string) =>
  z.string({ error: `${field} must be a string` }).optional();

const requiredStringSchema = (field: string) =>
  z
    .string({ error: `${field} must be a string` })
    .trim()
    .min(1, { error: `${field} is required` });

export function validateUpdateGithubSettings(
  body: unknown,
): ValidationResult<UpdateGithubSettingsInput> {
  const schema = z.object({
    mode: z.enum(["none", "manual", "managed"], {
      error: "mode must be none, manual, or managed",
    }),
    manualToken: optionalStringSchema("manualToken"),
    connectorUrl: optionalStringSchema("connectorUrl"),
  });

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input",
    };
  }

  const input: UpdateGithubSettingsInput = { mode: parsed.data.mode };
  if (parsed.data.manualToken !== undefined) {
    input.manualToken = parsed.data.manualToken;
  }
  if (parsed.data.connectorUrl !== undefined) {
    input.connectorUrl = parsed.data.connectorUrl;
  }

  return { success: true, data: input };
}

export function validateConnectorConnection(
  body: unknown,
): ValidationResult<SaveConnectorConnectionInput> {
  const schema = z.object({
    state: requiredStringSchema("state"),
    connectionId: requiredStringSchema("connectionId"),
    connectionSecret: requiredStringSchema("connectionSecret"),
    installationId: requiredStringSchema("installationId"),
    githubAccount: optionalStringSchema("githubAccount").transform((value) =>
      value === undefined ? undefined : value.trim() || null,
    ),
  });

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input",
    };
  }

  const input: SaveConnectorConnectionInput = {
    state: parsed.data.state,
    connectionId: parsed.data.connectionId,
    connectionSecret: parsed.data.connectionSecret,
    installationId: parsed.data.installationId,
  };
  if (parsed.data.githubAccount !== undefined) {
    input.githubAccount = parsed.data.githubAccount;
  }

  return { success: true, data: input };
}
