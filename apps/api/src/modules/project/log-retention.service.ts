import { logger } from "../../config/logger.js";
import { query } from "../../database/query.js";

const LOG_RETENTION_INTERVAL_MS = 6 * 60 * 60 * 1000;

type PruneResultRow = {
  count: number | string | null;
};

function rowCount(rows: PruneResultRow[]): number {
  const value = rows.at(0)?.count ?? 0;
  return Number(value);
}

async function pruneServiceReleaseLogs(): Promise<number> {
  const rows = await query<PruneResultRow>(`
    WITH pruned AS (
      UPDATE "ServiceRelease" sr
      SET
        logs = '',
        "logsPrunedAt" = NOW(),
        "updatedAt" = NOW()
      FROM "ReleaseGroup" rg
      JOIN "ProjectEnvironment" env
        ON env.id = rg."environmentId"
      WHERE sr."releaseGroupId" = rg.id
        AND sr.logs <> ''
        AND sr."logsPrunedAt" IS NULL
        AND sr.status NOT IN ('queued', 'building', 'deploying')
        AND rg.status <> 'active'
        AND COALESCE(sr."finishedAt", sr."updatedAt", sr."createdAt") <
          NOW() - (env."logRetentionDays" * INTERVAL '1 day')
      RETURNING sr.id
    )
    SELECT COUNT(*)::int AS count FROM pruned
  `);

  return rowCount(rows);
}

async function pruneDeploymentLogs(): Promise<number> {
  const rows = await query<PruneResultRow>(`
    WITH pruned AS (
      UPDATE "Deployment" d
      SET
        logs = '',
        "logsPrunedAt" = NOW(),
        "updatedAt" = NOW()
      FROM "ProjectEnvironment" env
      WHERE env."projectId" = d."projectId"
        AND env.slug = 'production'
        AND d.logs <> ''
        AND d."logsPrunedAt" IS NULL
        AND d.status <> 'running'
        AND COALESCE(d."finishedAt", d."updatedAt", d."createdAt") <
          NOW() - (env."logRetentionDays" * INTERVAL '1 day')
      RETURNING d.id
    )
    SELECT COUNT(*)::int AS count FROM pruned
  `);

  return rowCount(rows);
}

export const logRetentionService = {
  async runOnce(): Promise<{
    serviceReleaseLogsPruned: number;
    deploymentLogsPruned: number;
  }> {
    const [serviceReleaseLogsPruned, deploymentLogsPruned] = await Promise.all([
      pruneServiceReleaseLogs(),
      pruneDeploymentLogs(),
    ]);

    return { serviceReleaseLogsPruned, deploymentLogsPruned };
  },

  start(): NodeJS.Timeout {
    void this.runOnce().then((result) => {
      if (result.serviceReleaseLogsPruned > 0 || result.deploymentLogsPruned > 0) {
        logger.info("log retention cleanup completed", result);
      }
    }).catch((error) => {
      logger.error("log retention cleanup failed", { error });
    });

    const timer = setInterval(() => {
      void this.runOnce().then((result) => {
        if (
          result.serviceReleaseLogsPruned > 0 ||
          result.deploymentLogsPruned > 0
        ) {
          logger.info("log retention cleanup completed", result);
        }
      }).catch((error) => {
        logger.error("log retention cleanup failed", { error });
      });
    }, LOG_RETENTION_INTERVAL_MS);

    timer.unref();
    return timer;
  },
};
