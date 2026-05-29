import type {
  SaveConnectorConnectionInput,
  UpdateGithubSettingsInput,
} from "./github.types.js";

type ValidationResult<T> =
  | { success: true; data: T }
  | { success: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }

  if (typeof value !== "string") {
    throw new Error(`${field} must be a string`);
  }

  return value;
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${field} is required`);
  }

  return value.trim();
}

export function validateUpdateGithubSettings(
  body: unknown,
): ValidationResult<UpdateGithubSettingsInput> {
  if (!isRecord(body)) {
    return { success: false, error: "Body must be an object" };
  }

  try {
    const mode = body.mode;

    if (mode !== "none" && mode !== "manual" && mode !== "managed") {
      throw new Error("mode must be none, manual, or managed");
    }

    const manualToken = optionalString(body.manualToken, "manualToken");
    const connectorUrl = optionalString(body.connectorUrl, "connectorUrl");

    return {
      success: true,
      data: {
        mode,
        ...(manualToken !== undefined ? { manualToken } : {}),
        ...(connectorUrl !== undefined ? { connectorUrl } : {}),
      },
    };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "Invalid GitHub settings",
    };
  }
}

export function validateConnectorConnection(
  body: unknown,
): ValidationResult<SaveConnectorConnectionInput> {
  if (!isRecord(body)) {
    return { success: false, error: "Body must be an object" };
  }

  try {
    const githubAccount = optionalString(body.githubAccount, "githubAccount");

    return {
      success: true,
      data: {
        state: requiredString(body.state, "state"),
        connectionId: requiredString(body.connectionId, "connectionId"),
        connectionSecret: requiredString(
          body.connectionSecret,
          "connectionSecret",
        ),
        installationId: requiredString(body.installationId, "installationId"),
        ...(githubAccount !== undefined
          ? { githubAccount: githubAccount.trim() || null }
          : {}),
      },
    };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Invalid GitHub connector connection",
    };
  }
}
