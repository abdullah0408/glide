import { randomBytes } from "node:crypto";
import {
  query,
  withTransaction,
  type QueryExecutor,
} from "../../database/query.js";
import type {
  ReleaseGroupRecord,
  ReleaseGroupStatus,
  ReleaseGroupWithServiceReleasesRecord,
  ServiceReleaseRecord,
  ServiceReleaseStatus,
  ServiceReleaseWithServiceRecord,
} from "./project.types.js";

function createId(prefix: string): string {
  return `${prefix}_${randomBytes(8).toString("hex")}`;
}

const releaseGroupColumnNames = [
  "id",
  '"projectId"',
  '"environmentId"',
  "status",
  '"triggeredByUserId"',
  '"commitSelection"',
  '"environmentSnapshot"',
  '"manualPromotionWarningAcceptedAt"',
  '"activatedAt"',
  '"createdAt"',
  '"updatedAt"',
];

function releaseGroupSelect(alias = ""): string {
  const prefix = alias ? `${alias}.` : "";
  return releaseGroupColumnNames
    .map((column) => `${prefix}${column}`)
    .join(",\n  ");
}

const releaseGroupColumns = releaseGroupSelect();

const releaseGroupReturning = `
  RETURNING ${releaseGroupColumns}
`;

const serviceReleaseColumns = `
  sr.id,
  sr."releaseGroupId",
  sr."projectServiceId",
  sr.status,
  sr."imageTag",
  sr."commitSha",
  sr."swarmServiceName",
  sr."runtimeHost",
  sr."runtimePort",
  sr."previewDomain",
  sr.logs,
  sr."logsPrunedAt",
  sr.error,
  sr."createdAt",
  sr."updatedAt",
  sr."finishedAt",
  ps.name AS "serviceName",
  ps.slug AS "serviceSlug",
  ps."requiredForPromotion",
  ps."isPublic"
`;

async function findServiceReleasesForGroups(
  releaseGroupIds: string[],
  executor: QueryExecutor = query,
): Promise<Map<string, ServiceReleaseWithServiceRecord[]>> {
  const grouped = new Map<string, ServiceReleaseWithServiceRecord[]>();

  if (releaseGroupIds.length === 0) {
    return grouped;
  }

  const rows = await executor<ServiceReleaseWithServiceRecord>(
    `
      SELECT
        ${serviceReleaseColumns}
      FROM "ServiceRelease" sr
      JOIN "ProjectService" ps
        ON ps.id = sr."projectServiceId"
      WHERE sr."releaseGroupId" = ANY($1::text[])
      ORDER BY ps.name ASC, sr."createdAt" ASC
    `,
    [releaseGroupIds],
  );

  for (const row of rows) {
    const entries = grouped.get(row.releaseGroupId) ?? [];
    entries.push(row);
    grouped.set(row.releaseGroupId, entries);
  }

  return grouped;
}

async function attachServiceReleases(
  releaseGroups: ReleaseGroupRecord[],
  executor: QueryExecutor = query,
): Promise<ReleaseGroupWithServiceReleasesRecord[]> {
  const serviceReleases = await findServiceReleasesForGroups(
    releaseGroups.map((releaseGroup) => releaseGroup.id),
    executor,
  );

  return releaseGroups.map((releaseGroup) => ({
    ...releaseGroup,
    serviceReleases: serviceReleases.get(releaseGroup.id) ?? [],
  }));
}

export type CreateReleaseGroupRecordInput = {
  projectId: string;
  environmentId: string;
  triggeredByUserId: string | null;
  commitSelection: string;
  environmentSnapshot: string;
  serviceIds: string[];
};

export type ServiceReleasePatch = Partial<{
  status: ServiceReleaseStatus;
  imageTag: string | null;
  commitSha: string | null;
  swarmServiceName: string | null;
  runtimeHost: string | null;
  runtimePort: number | null;
  previewDomain: string | null;
  error: string | null;
  finishedAt: Date | null;
}>;

export const projectReleaseRepository = {
  async createReleaseGroup(
    input: CreateReleaseGroupRecordInput,
  ): Promise<ReleaseGroupWithServiceReleasesRecord> {
    return withTransaction(async (executor) => {
      const releaseGroupId = createId("rg");
      const releaseRows = await executor<ReleaseGroupRecord>(
        `
          INSERT INTO "ReleaseGroup" (
            id,
            "projectId",
            "environmentId",
            "triggeredByUserId",
            status,
            "commitSelection",
            "environmentSnapshot",
            "createdAt",
            "updatedAt"
          )
          VALUES ($1, $2, $3, $4, 'queued', $5, $6, NOW(), NOW())
          ${releaseGroupReturning}
        `,
        [
          releaseGroupId,
          input.projectId,
          input.environmentId,
          input.triggeredByUserId,
          input.commitSelection,
          input.environmentSnapshot,
        ],
      );

      for (const serviceId of input.serviceIds) {
        await executor<ServiceReleaseRecord>(
          `
            INSERT INTO "ServiceRelease" (
              id,
              "releaseGroupId",
              "projectServiceId",
              status,
              logs,
              "createdAt",
              "updatedAt"
            )
            VALUES ($1, $2, $3, 'queued', '', NOW(), NOW())
          `,
          [createId("sr"), releaseGroupId, serviceId],
        );
      }

      const [releaseGroup] = await attachServiceReleases(releaseRows, executor);
      return releaseGroup as ReleaseGroupWithServiceReleasesRecord;
    });
  },

  async listReleaseGroups(
    projectId: string,
    environmentId: string,
  ): Promise<ReleaseGroupWithServiceReleasesRecord[]> {
    const rows = await query<ReleaseGroupRecord>(
      `
        SELECT ${releaseGroupColumns}
        FROM "ReleaseGroup"
        WHERE "projectId" = $1
          AND "environmentId" = $2
        ORDER BY "createdAt" DESC
      `,
      [projectId, environmentId],
    );

    return attachServiceReleases(rows);
  },

  async findReleaseGroup(
    projectId: string,
    environmentId: string,
    releaseGroupId: string,
  ): Promise<ReleaseGroupWithServiceReleasesRecord | null> {
    const rows = await query<ReleaseGroupRecord>(
      `
        SELECT ${releaseGroupColumns}
        FROM "ReleaseGroup"
        WHERE "projectId" = $1
          AND "environmentId" = $2
          AND id = $3
      `,
      [projectId, environmentId, releaseGroupId],
    );

    const [releaseGroup] = await attachServiceReleases(rows);
    return releaseGroup ?? null;
  },

  async findReleaseGroupByServiceReleaseId(
    serviceReleaseId: string,
  ): Promise<ReleaseGroupWithServiceReleasesRecord | null> {
    const rows = await query<ReleaseGroupRecord>(
      `
        SELECT ${releaseGroupSelect("rg")}
        FROM "ReleaseGroup" rg
        JOIN "ServiceRelease" sr
          ON sr."releaseGroupId" = rg.id
        WHERE sr.id = $1
      `,
      [serviceReleaseId],
    );

    const [releaseGroup] = await attachServiceReleases(rows);
    return releaseGroup ?? null;
  },

  async findReleaseGroupById(
    releaseGroupId: string,
  ): Promise<ReleaseGroupWithServiceReleasesRecord | null> {
    const rows = await query<ReleaseGroupRecord>(
      `
        SELECT ${releaseGroupColumns}
        FROM "ReleaseGroup"
        WHERE id = $1
      `,
      [releaseGroupId],
    );

    const [releaseGroup] = await attachServiceReleases(rows);
    return releaseGroup ?? null;
  },

  async findServiceRelease(
    projectId: string,
    environmentId: string,
    releaseGroupId: string,
    serviceReleaseId: string,
  ): Promise<ServiceReleaseWithServiceRecord | null> {
    const rows = await query<ServiceReleaseWithServiceRecord>(
      `
        SELECT
          ${serviceReleaseColumns}
        FROM "ServiceRelease" sr
        JOIN "ReleaseGroup" rg
          ON rg.id = sr."releaseGroupId"
        JOIN "ProjectService" ps
          ON ps.id = sr."projectServiceId"
        WHERE rg."projectId" = $1
          AND rg."environmentId" = $2
          AND sr."releaseGroupId" = $3
          AND sr.id = $4
      `,
      [projectId, environmentId, releaseGroupId, serviceReleaseId],
    );

    return rows[0] ?? null;
  },

  async updateReleaseGroupStatus(
    releaseGroupId: string,
    status: ReleaseGroupStatus,
  ): Promise<ReleaseGroupRecord | null> {
    const rows = await query<ReleaseGroupRecord>(
      `
        UPDATE "ReleaseGroup"
        SET
          status = $2,
          "updatedAt" = NOW()
        WHERE id = $1
        ${releaseGroupReturning}
      `,
      [releaseGroupId, status],
    );

    return rows[0] ?? null;
  },

  async updateServiceRelease(
    serviceReleaseId: string,
    patch: ServiceReleasePatch,
  ): Promise<ServiceReleaseWithServiceRecord | null> {
    const assignments: string[] = [];
    const values: Array<string | number | Date | null> = [serviceReleaseId];

    function addAssignment(
      column: string,
      value: string | number | Date | null,
    ): void {
      values.push(value);
      assignments.push(`${column} = $${values.length}`);
    }

    if (patch.status !== undefined) addAssignment("status", patch.status);
    if (patch.imageTag !== undefined) addAssignment('"imageTag"', patch.imageTag);
    if (patch.commitSha !== undefined) {
      addAssignment('"commitSha"', patch.commitSha);
    }
    if (patch.swarmServiceName !== undefined) {
      addAssignment('"swarmServiceName"', patch.swarmServiceName);
    }
    if (patch.runtimeHost !== undefined) {
      addAssignment('"runtimeHost"', patch.runtimeHost);
    }
    if (patch.runtimePort !== undefined) {
      addAssignment('"runtimePort"', patch.runtimePort);
    }
    if (patch.previewDomain !== undefined) {
      addAssignment('"previewDomain"', patch.previewDomain);
    }
    if (patch.error !== undefined) addAssignment("error", patch.error);
    if (patch.finishedAt !== undefined) {
      addAssignment('"finishedAt"', patch.finishedAt);
    }

    if (assignments.length === 0) {
      const releaseGroup =
        await this.findReleaseGroupByServiceReleaseId(serviceReleaseId);
      return (
        releaseGroup?.serviceReleases.find(
          (serviceRelease) => serviceRelease.id === serviceReleaseId,
        ) ?? null
      );
    }

    await query(
      `
        UPDATE "ServiceRelease"
        SET
          ${assignments.join(",\n          ")},
          "updatedAt" = NOW()
        WHERE id = $1
      `,
      values,
    );

    const releaseGroup =
      await this.findReleaseGroupByServiceReleaseId(serviceReleaseId);
    return (
      releaseGroup?.serviceReleases.find(
        (serviceRelease) => serviceRelease.id === serviceReleaseId,
      ) ?? null
    );
  },

  async appendServiceReleaseLogs(
    serviceReleaseId: string,
    chunk: string,
  ): Promise<boolean> {
    const rows = await query<ServiceReleaseRecord>(
      `
        UPDATE "ServiceRelease"
        SET
          logs = logs || $2,
          "logsPrunedAt" = NULL,
          "updatedAt" = NOW()
        WHERE id = $1
        RETURNING id
      `,
      [serviceReleaseId, chunk],
    );

    return rows.length > 0;
  },

  async retryServiceRelease(
    serviceReleaseId: string,
  ): Promise<ServiceReleaseWithServiceRecord | null> {
    await query(
      `
        UPDATE "ServiceRelease"
        SET
          status = 'queued',
          logs = logs || $2,
          "logsPrunedAt" = NULL,
          error = NULL,
          "finishedAt" = NULL,
          "updatedAt" = NOW()
        WHERE id = $1
      `,
      [serviceReleaseId, "\nRetry requested; preserving previous logs.\n"],
    );

    const releaseGroup =
      await this.findReleaseGroupByServiceReleaseId(serviceReleaseId);
    return (
      releaseGroup?.serviceReleases.find(
        (serviceRelease) => serviceRelease.id === serviceReleaseId,
      ) ?? null
    );
  },

  async stopServiceRelease(
    serviceReleaseId: string,
    reason: string,
  ): Promise<ServiceReleaseWithServiceRecord | null> {
    return this.updateServiceRelease(serviceReleaseId, {
      status: "stopped",
      error: reason,
      finishedAt: new Date(),
    });
  },

  async stopPendingServiceReleases(releaseGroupId: string): Promise<void> {
    await query(
      `
        UPDATE "ServiceRelease"
        SET
          status = 'stopped',
          error = COALESCE(error, 'Release group canceled'),
          "finishedAt" = COALESCE("finishedAt", NOW()),
          "updatedAt" = NOW()
        WHERE "releaseGroupId" = $1
          AND status IN ('queued', 'building', 'deploying', 'health_checking')
      `,
      [releaseGroupId],
    );
  },

  async promoteReleaseGroup(input: {
    projectId: string;
    environmentId: string;
    releaseGroupId: string;
    warningAcceptedAt: Date | null;
  }): Promise<ReleaseGroupWithServiceReleasesRecord | null> {
    return withTransaction(async (executor) => {
      await executor(
        `
          UPDATE "ReleaseGroup"
          SET
            status = 'superseded',
            "updatedAt" = NOW()
          WHERE "projectId" = $1
            AND "environmentId" = $2
            AND status = 'active'
            AND id <> $3
        `,
        [input.projectId, input.environmentId, input.releaseGroupId],
      );

      const rows = await executor<ReleaseGroupRecord>(
        `
          UPDATE "ReleaseGroup"
          SET
            status = 'active',
            "activatedAt" = COALESCE("activatedAt", NOW()),
            "manualPromotionWarningAcceptedAt" = COALESCE(
              "manualPromotionWarningAcceptedAt",
              $4::timestamp
            ),
            "updatedAt" = NOW()
          WHERE "projectId" = $1
            AND "environmentId" = $2
            AND id = $3
          ${releaseGroupReturning}
        `,
        [
          input.projectId,
          input.environmentId,
          input.releaseGroupId,
          input.warningAcceptedAt,
        ],
      );

      const [releaseGroup] = await attachServiceReleases(rows, executor);
      return releaseGroup ?? null;
    });
  },

  async discardReleaseGroup(
    projectId: string,
    environmentId: string,
    releaseGroupId: string,
  ): Promise<ReleaseGroupWithServiceReleasesRecord | null> {
    const rows = await query<ReleaseGroupRecord>(
      `
        UPDATE "ReleaseGroup"
        SET
          status = 'discarded',
          "updatedAt" = NOW()
        WHERE "projectId" = $1
          AND "environmentId" = $2
          AND id = $3
          AND status <> 'active'
        ${releaseGroupReturning}
      `,
      [projectId, environmentId, releaseGroupId],
    );

    const [releaseGroup] = await attachServiceReleases(rows);
    return releaseGroup ?? null;
  },
};
