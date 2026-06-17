import type {
  ServerNode,
  ServerNodeCapability,
  ServerRegistrationToken,
} from "@glide/shared";
import { createHash, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { env } from "../../config/env.js";
import { settingsService } from "../settings/settings.service.js";
import { serverNodeRepository } from "./server-node.repository.js";
import type {
  CreateServerNodeInput,
  RegisterServerNodeInput,
  ServerNodeRecord,
  UpdateServerNodeInput,
} from "./server-node.types.js";

const REGISTRATION_TOKEN_TTL_MS = 30 * 60 * 1000;

function secret(): string {
  return randomBytes(32).toString("base64url");
}

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function toResponse(record: ServerNodeRecord): ServerNode {
  const stale =
    record.lastHeartbeatAt &&
    Date.now() - record.lastHeartbeatAt.getTime() > 60_000;

  return {
    id: record.id,
    name: record.name,
    workerUrl: record.workerUrl,
    routingHost: record.routingHost,
    status: stale ? "offline" : record.status,
    lastHeartbeatAt: record.lastHeartbeatAt?.toISOString() ?? null,
    capabilities: record.capabilities,
    workerSigningSecretSet: Boolean(record.workerSigningSecret),
    workerApiTokenSet: Boolean(record.workerApiToken),
    allowInsecureWorkerHttp: record.allowInsecureWorkerHttp,
    version: record.version,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function normalizeBaseUrl(value: string): string {
  const url = new URL(value.trim());
  url.pathname = "/";
  url.search = "";
  url.hash = "";
  return url.toString().replace(/\/+$/, "");
}

function normalizeRoutingHost(value: string): string {
  const trimmed = value.trim();

  if (!trimmed) {
    throw new Error("routingHost is required");
  }

  return trimmed.replace(/^https?:\/\//, "").replace(/\/+$/, "");
}

function isPrivateHost(hostname: string): boolean {
  const normalized = hostname.replace(/^\[|\]$/g, "").toLowerCase();

  if (["localhost", "127.0.0.1", "::1"].includes(normalized)) {
    return true;
  }

  if (!normalized.includes(".") && isIP(normalized) === 0) {
    return true;
  }

  if (
    [".local", ".internal", ".lan"].some((suffix) =>
      normalized.endsWith(suffix),
    )
  ) {
    return true;
  }

  if (isIP(normalized) === 4) {
    const [first, second] = normalized.split(".").map(Number);
    return (
      first === 10 ||
      (first === 172 && second !== undefined && second >= 16 && second <= 31) ||
      (first === 192 && second === 168) ||
      (first === 169 && second === 254)
    );
  }

  return (
    isIP(normalized) === 6 &&
    (normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      normalized.startsWith("fe80:"))
  );
}

function validateWorkerUrl(
  workerUrl: string,
  allowInsecureWorkerHttp: boolean,
): string {
  const normalized = normalizeBaseUrl(workerUrl);
  const url = new URL(normalized);

  if (url.protocol === "https:") {
    return normalized;
  }

  if (
    url.protocol === "http:" &&
    (allowInsecureWorkerHttp || isPrivateHost(url.hostname))
  ) {
    return normalized;
  }

  throw new Error("workerUrl must use HTTPS unless insecure HTTP is allowed");
}

function normalizeCapabilities(
  value: ServerNodeCapability[],
): ServerNodeCapability[] {
  const allowed = new Set<ServerNodeCapability>([
    "build",
    "deploy",
    "swarm",
    "caddy",
    "registry",
    "backup",
  ]);
  const next = [...new Set(value.filter((entry) => allowed.has(entry)))];

  return next.length > 0 ? next : ["build", "deploy"];
}

function registrationCommand(input: {
  apiUrl: string;
  token: string;
  workerImage?: string;
}): string {
  const apiUrl = input.apiUrl.replace(/\/+$/, "");
  const command = [
    "curl -fsSL",
    `${apiUrl}/api/server-nodes/addserver.sh`,
    "|",
    "sudo bash -s --",
    "--api-url",
    shellQuote(apiUrl),
    "--token",
    shellQuote(input.token),
  ];

  if (input.workerImage) {
    command.push("--worker-image", shellQuote(input.workerImage));
  }

  return command.join(" ");
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

export const serverNodeService = {
  toResponse,

  async ensureLocalNode(): Promise<ServerNodeRecord | null> {
    if (!env.workerId || !env.workerSigningSecret || !env.workerApiToken) {
      return null;
    }

    return serverNodeRepository.upsertLocal({
      id: env.workerId,
      name: "Local server",
      workerUrl: env.workerUrl,
      routingHost: env.caddyUpstreamHost,
      status: "unknown",
      capabilities: ["build", "deploy", "swarm", "caddy", "registry"],
      workerSigningSecret: env.workerSigningSecret,
      workerApiToken: env.workerApiToken,
      allowInsecureWorkerHttp: true,
      version: null,
    });
  },

  async list(): Promise<ServerNode[]> {
    const nodes = await serverNodeRepository.findAll();
    return nodes.map(toResponse);
  },

  listRecords(): Promise<ServerNodeRecord[]> {
    return serverNodeRepository.findAll();
  },

  async getRecord(id: string): Promise<ServerNodeRecord | null> {
    return serverNodeRepository.findById(id);
  },

  async get(id: string): Promise<ServerNode | null> {
    const node = await serverNodeRepository.findById(id);
    return node ? toResponse(node) : null;
  },

  async update(
    id: string,
    input: UpdateServerNodeInput,
  ): Promise<ServerNode | null> {
    const existing = await serverNodeRepository.findById(id);

    if (!existing) {
      return null;
    }

    const normalized: UpdateServerNodeInput = { ...input };

    if (normalized.workerUrl !== undefined) {
      normalized.workerUrl = validateWorkerUrl(
        normalized.workerUrl,
        normalized.allowInsecureWorkerHttp ?? existing.allowInsecureWorkerHttp,
      );
    }

    if (normalized.routingHost !== undefined) {
      normalized.routingHost = normalizeRoutingHost(normalized.routingHost);
    }

    if (normalized.capabilities) {
      normalized.capabilities = normalizeCapabilities(normalized.capabilities);
    }

    const updated = await serverNodeRepository.update(id, normalized);
    return updated ? toResponse(updated) : null;
  },

  async delete(id: string): Promise<ServerNode | null> {
    const deleted = await serverNodeRepository.delete(id);

    if (deleted) {
      await settingsService.clearDeploymentServerDefaults(id);
    }

    return deleted ? toResponse(deleted) : null;
  },

  async createRegistrationToken(input: {
    apiUrl: string;
    workerImage?: string;
  }): Promise<ServerRegistrationToken> {
    const token = secret();
    const expiresAt = new Date(Date.now() + REGISTRATION_TOKEN_TTL_MS);
    const record = await serverNodeRepository.createRegistrationToken({
      tokenHash: tokenHash(token),
      expiresAt,
    });

    return {
      id: record.id,
      token,
      command: registrationCommand({
        apiUrl: input.apiUrl,
        token,
        ...(input.workerImage ? { workerImage: input.workerImage } : {}),
      }),
      expiresAt: record.expiresAt.toISOString(),
      createdAt: record.createdAt.toISOString(),
    };
  },

  async register(input: RegisterServerNodeInput): Promise<
    | {
        ok: true;
        node: ServerNode;
        workerId: string;
        workerSigningSecret: string;
        workerApiToken: string;
      }
    | { ok: false; reason: "invalid_token" }
  > {
    const consumed = await serverNodeRepository.consumeRegistrationToken(
      tokenHash(input.token),
    );

    if (!consumed) {
      return { ok: false, reason: "invalid_token" };
    }

    const workerSigningSecret = secret();
    const workerApiToken = secret();
    const node = await serverNodeRepository.create({
      name: input.name,
      workerUrl: validateWorkerUrl(
        input.workerUrl,
        input.allowInsecureWorkerHttp,
      ),
      routingHost: normalizeRoutingHost(input.routingHost),
      status: "unknown",
      capabilities: normalizeCapabilities(input.capabilities),
      workerSigningSecret,
      workerApiToken,
      allowInsecureWorkerHttp: input.allowInsecureWorkerHttp,
      version: input.version ?? null,
    });

    return {
      ok: true,
      node: toResponse(node),
      workerId: node.id,
      workerSigningSecret,
      workerApiToken,
    };
  },

  async heartbeat(input: {
    workerId: string;
    version?: string | null;
    capabilities?: ServerNodeCapability[];
  }): Promise<ServerNode | null> {
    const heartbeatInput: {
      id: string;
      status: "online";
      version?: string | null;
      capabilities?: ServerNodeCapability[];
    } = {
      id: input.workerId,
      status: "online",
    };

    if (input.version !== undefined) {
      heartbeatInput.version = input.version;
    }

    if (input.capabilities) {
      heartbeatInput.capabilities = normalizeCapabilities(input.capabilities);
    }

    const updated = await serverNodeRepository.markHeartbeat(heartbeatInput);

    return updated ? toResponse(updated) : null;
  },

  async testConnection(id: string): Promise<{
    ok: boolean;
    status?: string;
    error?: string;
  } | null> {
    const node = await serverNodeRepository.findById(id);

    if (!node) {
      return null;
    }

    try {
      const response = await fetch(new URL("/health", node.workerUrl), {
        signal: AbortSignal.timeout(env.workerRequestTimeoutMs),
      });

      return {
        ok: response.ok,
        status: String(response.status),
        ...(response.ok
          ? {}
          : { error: await response.text().catch(() => "") }),
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : "Worker unreachable",
      };
    }
  },
};

export function normalizeServerNodeInput(
  input: CreateServerNodeInput,
): CreateServerNodeInput {
  return {
    ...input,
    workerUrl: validateWorkerUrl(
      input.workerUrl,
      input.allowInsecureWorkerHttp,
    ),
    routingHost: normalizeRoutingHost(input.routingHost),
    capabilities: normalizeCapabilities(input.capabilities),
  };
}
