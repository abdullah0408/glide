import { logger } from "../../config/logger.js";
import { query } from "../../database/query.js";
import { serverNodeService } from "../server-node/server-node.service.js";
import { workerClient } from "../worker/worker-client.js";

const RETENTION_INTERVAL_MS = 6 * 60 * 60 * 1000;

type PruneResultRow = {
  count: number | string | null;
};

type ReleasePruneResultRow = PruneResultRow & {
  imageTags: string[] | null;
};

type ImageTagRow = {
  imageTag: string | null;
};

function rowCount(rows: PruneResultRow[]): number {
  const value = rows.at(0)?.count ?? 0;
  return Number(value);
}

function uniqueImageTags(values: Array<string | null | undefined>): string[] {
  return [
    ...new Set(
      values
        .map((value) => value?.trim())
        .filter((value): value is string => Boolean(value)),
    ),
  ].sort();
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

async function pruneReleaseGroups(): Promise<{
  releaseGroupsPruned: number;
  imageTags: string[];
}> {
  const rows = await query<ReleasePruneResultRow>(`
    WITH ranked AS (
      SELECT
        rg.id,
        ROW_NUMBER() OVER (
          PARTITION BY rg."environmentId"
          ORDER BY
            COALESCE(rg."activatedAt", rg."updatedAt", rg."createdAt") DESC,
            rg."createdAt" DESC,
            rg.id DESC
        ) AS retention_rank,
        GREATEST(env."releaseRetentionCount", 1) AS keep_count
      FROM "ReleaseGroup" rg
      JOIN "ProjectEnvironment" env
        ON env.id = rg."environmentId"
      WHERE rg.status IN ('superseded', 'discarded', 'failed', 'partial_failed')
    ),
    candidates AS (
      SELECT id
      FROM ranked
      WHERE retention_rank > keep_count
    ),
    image_tags AS (
      SELECT DISTINCT sr."imageTag"
      FROM "ServiceRelease" sr
      JOIN candidates candidate
        ON candidate.id = sr."releaseGroupId"
      WHERE sr."imageTag" IS NOT NULL
    ),
    pruned AS (
      DELETE FROM "ReleaseGroup" rg
      USING candidates candidate
      WHERE rg.id = candidate.id
      RETURNING rg.id
    )
    SELECT
      (SELECT COUNT(*)::int FROM pruned) AS count,
      COALESCE((SELECT ARRAY_AGG("imageTag") FROM image_tags), ARRAY[]::text[])
        AS "imageTags"
  `);

  const row = rows.at(0);

  return {
    releaseGroupsPruned: rowCount(rows),
    imageTags: uniqueImageTags(row?.imageTags ?? []),
  };
}

async function findStaleServiceReleaseImageTags(): Promise<string[]> {
  const rows = await query<ImageTagRow>(`
    WITH active_images AS (
      SELECT DISTINCT sr."imageTag"
      FROM "ServiceRelease" sr
      JOIN "ReleaseGroup" rg
        ON rg.id = sr."releaseGroupId"
      WHERE rg.status = 'active'
        AND sr."imageTag" IS NOT NULL
    ),
    ranked AS (
      SELECT
        sr.id,
        sr."imageTag",
        ROW_NUMBER() OVER (
          PARTITION BY rg."environmentId", sr."projectServiceId"
          ORDER BY
            COALESCE(sr."finishedAt", sr."updatedAt", sr."createdAt") DESC,
            sr."createdAt" DESC,
            sr.id DESC
        ) AS retention_rank,
        GREATEST(env."imageRetentionCount", 1) AS keep_count
      FROM "ServiceRelease" sr
      JOIN "ReleaseGroup" rg
        ON rg.id = sr."releaseGroupId"
      JOIN "ProjectEnvironment" env
        ON env.id = rg."environmentId"
      WHERE sr."imageTag" IS NOT NULL
        AND rg.status IN ('superseded', 'discarded', 'failed', 'partial_failed')
        AND NOT EXISTS (
          SELECT 1
          FROM active_images active
          WHERE active."imageTag" = sr."imageTag"
        )
    )
    SELECT DISTINCT "imageTag"
    FROM ranked
    WHERE retention_rank > keep_count
    ORDER BY "imageTag" ASC
  `);

  return uniqueImageTags(rows.map((row) => row.imageTag));
}

async function pruneWorkerImages(imageTags: string[]): Promise<{
  imageTagsPruneRequested: number;
  workerRequestsSent: number;
  workerRequestsFailed: number;
}> {
  const tags = uniqueImageTags(imageTags);

  if (tags.length === 0) {
    return {
      imageTagsPruneRequested: 0,
      workerRequestsSent: 0,
      workerRequestsFailed: 0,
    };
  }

  const nodes = (await serverNodeService.listRecords()).filter(
    (node) =>
      node.workerSigningSecret &&
      node.workerUrl &&
      node.capabilities.some((capability) =>
        ["build", "deploy", "registry"].includes(capability),
      ),
  );

  let workerRequestsSent = 0;
  let workerRequestsFailed = 0;

  await Promise.all(
    nodes.map(async (node) => {
      try {
        await workerClient.sendPruneImagesRequest(tags, node);
        workerRequestsSent += 1;
      } catch (error) {
        workerRequestsFailed += 1;
        logger.warn("failed to request worker image retention cleanup", {
          nodeId: node.id,
          nodeName: node.name,
          imageTagCount: tags.length,
          error,
        });
      }
    }),
  );

  return {
    imageTagsPruneRequested: tags.length,
    workerRequestsSent,
    workerRequestsFailed,
  };
}

export const logRetentionService = {
  async runOnce(): Promise<{
    serviceReleaseLogsPruned: number;
    deploymentLogsPruned: number;
    releaseGroupsPruned: number;
    imageTagsPruneRequested: number;
    workerImagePruneRequestsSent: number;
    workerImagePruneRequestsFailed: number;
  }> {
    const [serviceReleaseLogsPruned, deploymentLogsPruned, releasePruneResult] =
      await Promise.all([
        pruneServiceReleaseLogs(),
        pruneDeploymentLogs(),
        pruneReleaseGroups(),
      ]);
    const staleImageTags = await findStaleServiceReleaseImageTags();
    const imagePruneResult = await pruneWorkerImages([
      ...releasePruneResult.imageTags,
      ...staleImageTags,
    ]);

    return {
      serviceReleaseLogsPruned,
      deploymentLogsPruned,
      releaseGroupsPruned: releasePruneResult.releaseGroupsPruned,
      imageTagsPruneRequested: imagePruneResult.imageTagsPruneRequested,
      workerImagePruneRequestsSent: imagePruneResult.workerRequestsSent,
      workerImagePruneRequestsFailed: imagePruneResult.workerRequestsFailed,
    };
  },

  start(): NodeJS.Timeout {
    void this.runOnce()
      .then((result) => {
        if (retentionDidWork(result)) {
          logger.info("retention cleanup completed", result);
        }
      })
      .catch((error) => {
        logger.error("retention cleanup failed", { error });
      });

    const timer = setInterval(() => {
      void this.runOnce()
        .then((result) => {
          if (retentionDidWork(result)) {
            logger.info("retention cleanup completed", result);
          }
        })
        .catch((error) => {
          logger.error("retention cleanup failed", { error });
        });
    }, RETENTION_INTERVAL_MS);

    timer.unref();
    return timer;
  },
};

function retentionDidWork(
  result: Awaited<ReturnType<typeof logRetentionService.runOnce>>,
) {
  return (
    result.serviceReleaseLogsPruned > 0 ||
    result.deploymentLogsPruned > 0 ||
    result.releaseGroupsPruned > 0 ||
    result.imageTagsPruneRequested > 0 ||
    result.workerImagePruneRequestsFailed > 0
  );
}
