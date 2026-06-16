import { randomBytes } from "node:crypto";
import { query } from "../../database/query.js";
import type {
  BackupPolicyRecord,
  BackupRunRecord,
  BackupTargetRecord,
  MarketplaceResourceRecord,
} from "./project.types.js";
import type {
  CreateBackupPolicyInput,
  CreateBackupTargetInput,
  CreateResourceInput,
  UpdateBackupPolicyInput,
  UpdateBackupTargetInput,
  UpdateResourceInput,
} from "./project-resource.validation.js";

function createId(prefix: string): string {
  return `${prefix}_${randomBytes(8).toString("hex")}`;
}

const resourceColumns = `
  id,
  "projectId",
  "environmentId",
  kind,
  name,
  status,
  "internalHost",
  "internalPort",
  config,
  "backupEnabled",
  "createdAt",
  "updatedAt"
`;

const targetColumns = `
  id,
  provider,
  name,
  config,
  enabled,
  "createdAt",
  "updatedAt"
`;

const policyColumns = `
  id,
  "resourceId",
  "targetId",
  schedule,
  timezone,
  "retentionCount",
  "retentionDays",
  enabled,
  "createdAt",
  "updatedAt"
`;

const runColumns = `
  id,
  "policyId",
  status,
  "storagePath",
  "sizeBytes",
  checksum,
  error,
  "startedAt",
  "completedAt",
  "createdAt"
`;

export const projectResourceRepository = {
  listResources(
    projectId: string,
    environmentId: string,
  ): Promise<MarketplaceResourceRecord[]> {
    return query<MarketplaceResourceRecord>(
      `
        SELECT ${resourceColumns}
        FROM "MarketplaceResource"
        WHERE "projectId" = $1
          AND "environmentId" = $2
        ORDER BY name ASC
      `,
      [projectId, environmentId],
    );
  },

  async createResource(
    projectId: string,
    environmentId: string,
    input: CreateResourceInput,
  ): Promise<MarketplaceResourceRecord> {
    const rows = await query<MarketplaceResourceRecord>(
      `
        INSERT INTO "MarketplaceResource" (
          id,
          "projectId",
          "environmentId",
          kind,
          name,
          status,
          "internalHost",
          "internalPort",
          config,
          "backupEnabled",
          "createdAt",
          "updatedAt"
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), NOW())
        RETURNING ${resourceColumns}
      `,
      [
        createId("res"),
        projectId,
        environmentId,
        input.kind,
        input.name,
        input.status,
        input.internalHost,
        input.internalPort,
        input.config,
        input.backupEnabled,
      ],
    );

    return rows[0] as MarketplaceResourceRecord;
  },

  async findResource(
    projectId: string,
    environmentId: string,
    resourceId: string,
  ): Promise<MarketplaceResourceRecord | null> {
    const rows = await query<MarketplaceResourceRecord>(
      `
        SELECT ${resourceColumns}
        FROM "MarketplaceResource"
        WHERE "projectId" = $1
          AND "environmentId" = $2
          AND id = $3
      `,
      [projectId, environmentId, resourceId],
    );

    return rows[0] ?? null;
  },

  async updateResource(
    projectId: string,
    environmentId: string,
    resourceId: string,
    input: UpdateResourceInput,
  ): Promise<MarketplaceResourceRecord | null> {
    const assignments: string[] = [];
    const values: Array<string | number | boolean | null> = [
      projectId,
      environmentId,
      resourceId,
    ];
    const add = (column: string, value: string | number | boolean | null) => {
      values.push(value);
      assignments.push(`${column} = $${values.length}`);
    };

    if (input.name !== undefined) add("name", input.name);
    if (input.status !== undefined) add("status", input.status);
    if (input.internalHost !== undefined) add('"internalHost"', input.internalHost);
    if (input.internalPort !== undefined) add('"internalPort"', input.internalPort);
    if (input.config !== undefined) add("config", input.config);
    if (input.backupEnabled !== undefined) add('"backupEnabled"', input.backupEnabled);

    if (assignments.length === 0) {
      return this.findResource(projectId, environmentId, resourceId);
    }

    const rows = await query<MarketplaceResourceRecord>(
      `
        UPDATE "MarketplaceResource"
        SET
          ${assignments.join(",\n          ")},
          "updatedAt" = NOW()
        WHERE "projectId" = $1
          AND "environmentId" = $2
          AND id = $3
        RETURNING ${resourceColumns}
      `,
      values,
    );

    return rows[0] ?? null;
  },

  async deleteResource(
    projectId: string,
    environmentId: string,
    resourceId: string,
  ): Promise<MarketplaceResourceRecord | null> {
    const rows = await query<MarketplaceResourceRecord>(
      `
        DELETE FROM "MarketplaceResource"
        WHERE "projectId" = $1
          AND "environmentId" = $2
          AND id = $3
        RETURNING ${resourceColumns}
      `,
      [projectId, environmentId, resourceId],
    );

    return rows[0] ?? null;
  },

  listBackupTargets(): Promise<BackupTargetRecord[]> {
    return query<BackupTargetRecord>(
      `SELECT ${targetColumns} FROM "BackupTarget" ORDER BY name ASC`,
    );
  },

  async createBackupTarget(
    input: CreateBackupTargetInput,
  ): Promise<BackupTargetRecord> {
    const rows = await query<BackupTargetRecord>(
      `
        INSERT INTO "BackupTarget" (
          id,
          provider,
          name,
          config,
          enabled,
          "createdAt",
          "updatedAt"
        )
        VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
        RETURNING ${targetColumns}
      `,
      [createId("backup_target"), input.provider, input.name, input.config, input.enabled],
    );

    return rows[0] as BackupTargetRecord;
  },

  async updateBackupTarget(
    id: string,
    input: UpdateBackupTargetInput,
  ): Promise<BackupTargetRecord | null> {
    const assignments: string[] = [];
    const values: Array<string | boolean> = [id];
    const add = (column: string, value: string | boolean) => {
      values.push(value);
      assignments.push(`${column} = $${values.length}`);
    };

    if (input.provider !== undefined) add("provider", input.provider);
    if (input.name !== undefined) add("name", input.name);
    if (input.config !== undefined) add("config", input.config);
    if (input.enabled !== undefined) add("enabled", input.enabled);

    if (assignments.length === 0) {
      const rows = await query<BackupTargetRecord>(
        `SELECT ${targetColumns} FROM "BackupTarget" WHERE id = $1`,
        [id],
      );
      return rows[0] ?? null;
    }

    const rows = await query<BackupTargetRecord>(
      `
        UPDATE "BackupTarget"
        SET
          ${assignments.join(",\n          ")},
          "updatedAt" = NOW()
        WHERE id = $1
        RETURNING ${targetColumns}
      `,
      values,
    );

    return rows[0] ?? null;
  },

  async deleteBackupTarget(id: string): Promise<BackupTargetRecord | null> {
    const rows = await query<BackupTargetRecord>(
      `
        UPDATE "BackupTarget"
        SET enabled = false, "updatedAt" = NOW()
        WHERE id = $1
        RETURNING ${targetColumns}
      `,
      [id],
    );

    return rows[0] ?? null;
  },

  listBackupPolicies(resourceId: string): Promise<BackupPolicyRecord[]> {
    return query<BackupPolicyRecord>(
      `
        SELECT ${policyColumns}
        FROM "BackupPolicy"
        WHERE "resourceId" = $1
        ORDER BY "createdAt" DESC
      `,
      [resourceId],
    );
  },

  async createBackupPolicy(
    resourceId: string,
    input: CreateBackupPolicyInput,
  ): Promise<BackupPolicyRecord> {
    const rows = await query<BackupPolicyRecord>(
      `
        INSERT INTO "BackupPolicy" (
          id,
          "resourceId",
          "targetId",
          schedule,
          timezone,
          "retentionCount",
          "retentionDays",
          enabled,
          "createdAt",
          "updatedAt"
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
        RETURNING ${policyColumns}
      `,
      [
        createId("backup_policy"),
        resourceId,
        input.targetId,
        input.schedule,
        input.timezone,
        input.retentionCount,
        input.retentionDays,
        input.enabled,
      ],
    );

    return rows[0] as BackupPolicyRecord;
  },

  async updateBackupPolicy(
    resourceId: string,
    policyId: string,
    input: UpdateBackupPolicyInput,
  ): Promise<BackupPolicyRecord | null> {
    const assignments: string[] = [];
    const values: Array<string | number | boolean | null> = [resourceId, policyId];
    const add = (column: string, value: string | number | boolean | null) => {
      values.push(value);
      assignments.push(`${column} = $${values.length}`);
    };

    if (input.targetId !== undefined) add('"targetId"', input.targetId);
    if (input.schedule !== undefined) add("schedule", input.schedule);
    if (input.timezone !== undefined) add("timezone", input.timezone);
    if (input.retentionCount !== undefined) add('"retentionCount"', input.retentionCount);
    if (input.retentionDays !== undefined) add('"retentionDays"', input.retentionDays);
    if (input.enabled !== undefined) add("enabled", input.enabled);

    if (assignments.length === 0) {
      const rows = await query<BackupPolicyRecord>(
        `SELECT ${policyColumns} FROM "BackupPolicy" WHERE "resourceId" = $1 AND id = $2`,
        [resourceId, policyId],
      );
      return rows[0] ?? null;
    }

    const rows = await query<BackupPolicyRecord>(
      `
        UPDATE "BackupPolicy"
        SET
          ${assignments.join(",\n          ")},
          "updatedAt" = NOW()
        WHERE "resourceId" = $1
          AND id = $2
        RETURNING ${policyColumns}
      `,
      values,
    );

    return rows[0] ?? null;
  },

  async createBackupRun(policyId: string): Promise<BackupRunRecord> {
    const rows = await query<BackupRunRecord>(
      `
        INSERT INTO "BackupRun" (
          id,
          "policyId",
          status,
          "createdAt"
        )
        VALUES ($1, $2, 'queued', NOW())
        RETURNING ${runColumns}
      `,
      [createId("backup_run"), policyId],
    );

    return rows[0] as BackupRunRecord;
  },

  listBackupRuns(policyId: string): Promise<BackupRunRecord[]> {
    return query<BackupRunRecord>(
      `
        SELECT ${runColumns}
        FROM "BackupRun"
        WHERE "policyId" = $1
        ORDER BY "createdAt" DESC
      `,
      [policyId],
    );
  },
};
