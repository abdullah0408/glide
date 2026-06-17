import { randomBytes } from "node:crypto";
import type { ServerNodeCapability } from "@glide/shared";
import { query } from "../../database/query.js";
import type {
  CreateServerNodeInput,
  ServerNodeRecord,
  ServerRegistrationTokenRecord,
  UpdateServerNodeInput,
} from "./server-node.types.js";

function createId(prefix: string): string {
  return `${prefix}_${randomBytes(8).toString("hex")}`;
}

type RawServerNodeRow = Omit<ServerNodeRecord, "capabilities"> & {
  capabilities: string;
};

function parseCapabilities(value: string | null | undefined) {
  if (!value) {
    return [];
  }

  try {
    const parsed = JSON.parse(value);

    if (Array.isArray(parsed)) {
      const allowed = new Set<ServerNodeCapability>([
        "build",
        "deploy",
        "swarm",
        "caddy",
        "registry",
        "backup",
      ]);

      return parsed.filter((entry): entry is ServerNodeCapability =>
        allowed.has(String(entry) as ServerNodeCapability),
      );
    }
  } catch {
    // fall through
  }

  return [];
}

function mapServerNode(row: RawServerNodeRow): ServerNodeRecord {
  return {
    ...row,
    capabilities: parseCapabilities(row.capabilities),
  };
}

const serverNodeSelect = `
  SELECT
    id,
    name,
    "workerUrl",
    "routingHost",
    status,
    "lastHeartbeatAt",
    capabilities,
    "workerSigningSecret",
    "workerApiToken",
    "allowInsecureWorkerHttp",
    version,
    "createdAt",
    "updatedAt"
  FROM "ServerNode"
`;

const serverNodeReturning = `
  RETURNING
    id,
    name,
    "workerUrl",
    "routingHost",
    status,
    "lastHeartbeatAt",
    capabilities,
    "workerSigningSecret",
    "workerApiToken",
    "allowInsecureWorkerHttp",
    version,
    "createdAt",
    "updatedAt"
`;

export const serverNodeRepository = {
  async create(input: CreateServerNodeInput): Promise<ServerNodeRecord> {
    const rows = await query<RawServerNodeRow>(
      `
        INSERT INTO "ServerNode" (
          id,
          name,
          "workerUrl",
          "routingHost",
          status,
          capabilities,
          "workerSigningSecret",
          "workerApiToken",
          "allowInsecureWorkerHttp",
          version,
          "createdAt",
          "updatedAt"
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), NOW())
        ${serverNodeReturning}
      `,
      [
        input.id ?? createId("server"),
        input.name,
        input.workerUrl,
        input.routingHost,
        input.status ?? "unknown",
        JSON.stringify(input.capabilities),
        input.workerSigningSecret,
        input.workerApiToken,
        input.allowInsecureWorkerHttp,
        input.version ?? null,
      ],
    );

    return mapServerNode(rows[0] as RawServerNodeRow);
  },

  async upsertLocal(input: CreateServerNodeInput): Promise<ServerNodeRecord> {
    const rows = await query<RawServerNodeRow>(
      `
        INSERT INTO "ServerNode" (
          id,
          name,
          "workerUrl",
          "routingHost",
          status,
          capabilities,
          "workerSigningSecret",
          "workerApiToken",
          "allowInsecureWorkerHttp",
          version,
          "createdAt",
          "updatedAt"
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), NOW())
        ON CONFLICT (id) DO UPDATE
        SET
          name = EXCLUDED.name,
          "workerUrl" = EXCLUDED."workerUrl",
          "routingHost" = EXCLUDED."routingHost",
          capabilities = EXCLUDED.capabilities,
          "workerSigningSecret" = EXCLUDED."workerSigningSecret",
          "workerApiToken" = EXCLUDED."workerApiToken",
          "allowInsecureWorkerHttp" = EXCLUDED."allowInsecureWorkerHttp",
          version = EXCLUDED.version,
          "updatedAt" = NOW()
        ${serverNodeReturning}
      `,
      [
        input.id ?? createId("server"),
        input.name,
        input.workerUrl,
        input.routingHost,
        input.status ?? "unknown",
        JSON.stringify(input.capabilities),
        input.workerSigningSecret,
        input.workerApiToken,
        input.allowInsecureWorkerHttp,
        input.version ?? null,
      ],
    );

    return mapServerNode(rows[0] as RawServerNodeRow);
  },

  async findAll(): Promise<ServerNodeRecord[]> {
    const rows = await query<RawServerNodeRow>(`
      ${serverNodeSelect}
      ORDER BY name ASC
    `);

    return rows.map(mapServerNode);
  },

  async findById(id: string): Promise<ServerNodeRecord | null> {
    const rows = await query<RawServerNodeRow>(
      `
        ${serverNodeSelect}
        WHERE id = $1
      `,
      [id],
    );

    return rows[0] ? mapServerNode(rows[0]) : null;
  },

  async update(
    id: string,
    input: UpdateServerNodeInput,
  ): Promise<ServerNodeRecord | null> {
    const assignments: string[] = [];
    const values: Array<string | boolean | null> = [id];

    function add(column: string, value: string | boolean | null): void {
      values.push(value);
      assignments.push(`${column} = $${values.length}`);
    }

    if (input.name !== undefined) add("name", input.name);
    if (input.workerUrl !== undefined) add('"workerUrl"', input.workerUrl);
    if (input.routingHost !== undefined)
      add('"routingHost"', input.routingHost);
    if (input.capabilities !== undefined) {
      add("capabilities", JSON.stringify(input.capabilities));
    }
    if (input.allowInsecureWorkerHttp !== undefined) {
      add('"allowInsecureWorkerHttp"', input.allowInsecureWorkerHttp);
    }
    if (input.version !== undefined) add("version", input.version);

    if (assignments.length === 0) {
      return this.findById(id);
    }

    const rows = await query<RawServerNodeRow>(
      `
        UPDATE "ServerNode"
        SET
          ${assignments.join(",\n          ")},
          "updatedAt" = NOW()
        WHERE id = $1
        ${serverNodeReturning}
      `,
      values,
    );

    return rows[0] ? mapServerNode(rows[0]) : null;
  },

  async markHeartbeat(input: {
    id: string;
    status?: "online" | "offline" | "unknown";
    version?: string | null;
    capabilities?: ServerNodeCapability[];
  }): Promise<ServerNodeRecord | null> {
    const rows = await query<RawServerNodeRow>(
      `
        UPDATE "ServerNode"
        SET
          status = $2,
          "lastHeartbeatAt" = NOW(),
          version = COALESCE($3::text, version),
          capabilities = COALESCE($4::text, capabilities),
          "updatedAt" = NOW()
        WHERE id = $1
        ${serverNodeReturning}
      `,
      [
        input.id,
        input.status ?? "online",
        input.version ?? null,
        input.capabilities ? JSON.stringify(input.capabilities) : null,
      ],
    );

    return rows[0] ? mapServerNode(rows[0]) : null;
  },

  async delete(id: string): Promise<ServerNodeRecord | null> {
    const rows = await query<RawServerNodeRow>(
      `
        DELETE FROM "ServerNode"
        WHERE id = $1
        ${serverNodeReturning}
      `,
      [id],
    );

    return rows[0] ? mapServerNode(rows[0]) : null;
  },

  async createRegistrationToken(input: {
    tokenHash: string;
    expiresAt: Date;
  }): Promise<ServerRegistrationTokenRecord> {
    const rows = await query<ServerRegistrationTokenRecord>(
      `
        INSERT INTO "ServerRegistrationToken" (
          id,
          "tokenHash",
          "expiresAt",
          "createdAt"
        )
        VALUES ($1, $2, $3, NOW())
        RETURNING id, "tokenHash", "expiresAt", "usedAt", "createdAt"
      `,
      [createId("server_token"), input.tokenHash, input.expiresAt],
    );

    return rows[0] as ServerRegistrationTokenRecord;
  },

  async consumeRegistrationToken(
    tokenHash: string,
  ): Promise<ServerRegistrationTokenRecord | null> {
    const rows = await query<ServerRegistrationTokenRecord>(
      `
        UPDATE "ServerRegistrationToken"
        SET "usedAt" = NOW()
        WHERE "tokenHash" = $1
          AND "usedAt" IS NULL
          AND "expiresAt" > NOW()
        RETURNING id, "tokenHash", "expiresAt", "usedAt", "createdAt"
      `,
      [tokenHash],
    );

    return rows[0] ?? null;
  },
};
