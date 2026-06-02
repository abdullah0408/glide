import type { ServerNodeCapability } from "@glide/shared";
import type {
  RegisterServerNodeInput,
  UpdateServerNodeInput,
} from "./server-node.types.js";

type ValidationResult<T> =
  | { success: true; data: T }
  | { success: false; error: string };

function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }

  if (typeof value !== "string") {
    throw new Error(`${field} must be a string`);
  }

  const trimmed = value.trim();
  return trimmed || undefined;
}

function requiredString(value: unknown, field: string): string {
  const normalized = optionalString(value, field);

  if (!normalized) {
    throw new Error(`${field} is required`);
  }

  return normalized;
}

function optionalBoolean(value: unknown, field: string): boolean | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }

  if (typeof value !== "boolean") {
    throw new Error(`${field} must be a boolean`);
  }

  return value;
}

function normalizeCapabilities(value: unknown): ServerNodeCapability[] {
  if (value === undefined || value === null) {
    return ["build", "deploy", "caddy"];
  }

  if (!Array.isArray(value)) {
    throw new Error("capabilities must be an array");
  }

  const allowed = new Set(["build", "deploy", "caddy"]);
  const capabilities = value.map((entry) => {
    if (typeof entry !== "string" || !allowed.has(entry)) {
      throw new Error("capabilities contains an unsupported value");
    }

    return entry as ServerNodeCapability;
  });

  return [...new Set(capabilities)];
}

export function validateRegisterServerNode(
  body: unknown,
): ValidationResult<RegisterServerNodeInput> {
  if (!body || typeof body !== "object") {
    return { success: false, error: "Body must be an object" };
  }

  const data = body as Record<string, unknown>;

  try {
    return {
      success: true,
      data: {
        token: requiredString(data.token, "token"),
        name: requiredString(data.name, "name"),
        workerUrl: requiredString(data.workerUrl, "workerUrl"),
        routingHost: requiredString(data.routingHost, "routingHost"),
        capabilities: normalizeCapabilities(data.capabilities),
        allowInsecureWorkerHttp:
          optionalBoolean(
            data.allowInsecureWorkerHttp,
            "allowInsecureWorkerHttp",
          ) ?? false,
        version: optionalString(data.version, "version") ?? null,
      },
    };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "Invalid server registration",
    };
  }
}

export function validateUpdateServerNode(
  body: unknown,
): ValidationResult<UpdateServerNodeInput> {
  if (!body || typeof body !== "object") {
    return { success: false, error: "Body must be an object" };
  }

  const data = body as Record<string, unknown>;
  const input: UpdateServerNodeInput = {};

  try {
    const name = optionalString(data.name, "name");
    const workerUrl = optionalString(data.workerUrl, "workerUrl");
    const routingHost = optionalString(data.routingHost, "routingHost");
    const allowInsecureWorkerHttp = optionalBoolean(
      data.allowInsecureWorkerHttp,
      "allowInsecureWorkerHttp",
    );
    const version = optionalString(data.version, "version");

    if (name !== undefined) input.name = name;
    if (workerUrl !== undefined) input.workerUrl = workerUrl;
    if (routingHost !== undefined) input.routingHost = routingHost;
    if (data.capabilities !== undefined) {
      input.capabilities = normalizeCapabilities(data.capabilities);
    }
    if (allowInsecureWorkerHttp !== undefined) {
      input.allowInsecureWorkerHttp = allowInsecureWorkerHttp;
    }
    if (data.version !== undefined) {
      input.version = version ?? null;
    }

    if (Object.keys(input).length === 0) {
      return { success: false, error: "At least one field is required" };
    }

    return { success: true, data: input };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Invalid server node",
    };
  }
}
