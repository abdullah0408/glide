import { randomBytes } from "node:crypto";
import {
  query,
  withTransaction,
  type QueryExecutor,
} from "../../database/query.js";
import { defaultEnvironmentDefaults } from "./project-architecture.js";
import { defaultServiceInputForProject } from "./project-service-planner.js";
import type {
  CreateProjectEnvironmentInput,
  CreateProjectInput,
  CreateProjectServiceInput,
  DeploymentPatch,
  DeploymentRecord,
  ProjectEnvironmentRecord,
  ProjectServiceRecord,
  ProjectRecord,
  UpdateProjectEnvironmentInput,
  UpdateProjectInput,
  UpdateProjectServiceInput,
} from "./project.types.js";

function createId(prefix: string): string {
  return `${prefix}_${randomBytes(8).toString("hex")}`;
}

type RawDeploymentRow = Omit<DeploymentRecord, "hostPorts"> & {
  hostPorts: string;
};

function parseHostPorts(value: string | null | undefined): number[] {
  if (!value) {
    return [];
  }

  try {
    const parsed = JSON.parse(value);
    if (
      Array.isArray(parsed) &&
      parsed.every((entry) => typeof entry === "number")
    ) {
      return parsed as number[];
    }
  } catch {
    // fall through
  }

  return [];
}

function mapDeployment(row: RawDeploymentRow): DeploymentRecord {
  return {
    ...row,
    hostPorts: parseHostPorts(row.hostPorts),
  };
}

const projectSelect = `
  SELECT
    p.id,
    p.name,
    p.kind,
    p."repositoryUrl",
    p.branch,
    p."rootDirectory",
    p."buildCommand",
    p."startCommand",
    p."environmentVariables",
    p.port,
    p.domain,
    p."webhookSecret",
    p."composeFile",
    p."templateSlug",
    p."defaultBuildServerId",
    build_node.name AS "defaultBuildServerName",
    p."defaultDeployServerId",
    deploy_node.name AS "defaultDeployServerName",
    p."createdAt",
    p."updatedAt"
  FROM "Project" p
  LEFT JOIN "ServerNode" build_node
    ON build_node.id = p."defaultBuildServerId"
  LEFT JOIN "ServerNode" deploy_node
    ON deploy_node.id = p."defaultDeployServerId"
`;

const deploymentSelect = `
  SELECT
    d.id,
    d."projectId",
    d."triggeredByUserId",
    d."buildServerId",
    build_node.name AS "buildServerName",
    d."deployServerId",
    deploy_node.name AS "deployServerName",
    d."gitRef",
    d."rollbackFromDeploymentId",
    d.status,
    d."commitSha",
    d."imageTag",
    d."containerName",
    d."hostPort",
    d."hostPorts",
    d."runtimeHost",
    d."runtimePort",
    d."resolvedCompose",
    d.logs,
    d."logsPrunedAt",
    d.error,
    d."cancellationRequestedAt",
    d."createdAt",
    d."updatedAt",
    d."finishedAt"
  FROM "Deployment" d
  LEFT JOIN "ServerNode" build_node
    ON build_node.id = d."buildServerId"
  LEFT JOIN "ServerNode" deploy_node
    ON deploy_node.id = d."deployServerId"
`;

const projectReturning = `
  RETURNING
    id,
    name,
    kind,
    "repositoryUrl",
    branch,
    "rootDirectory",
    "buildCommand",
    "startCommand",
    "environmentVariables",
    port,
    domain,
    "webhookSecret",
    "composeFile",
    "templateSlug",
    "defaultBuildServerId",
    NULL::text AS "defaultBuildServerName",
    "defaultDeployServerId",
    NULL::text AS "defaultDeployServerName",
    "createdAt",
    "updatedAt"
`;

const environmentReturning = `
  RETURNING
    id,
    "projectId",
    name,
    slug,
    "environmentVariables",
    "releaseRetentionCount",
    "imageRetentionCount",
    "logRetentionDays",
    "createdAt",
    "updatedAt"
`;

const projectServiceReturning = `
  RETURNING
    id,
    "projectId",
    name,
    slug,
    "repositoryUrl",
    "gitRef",
    "rootDirectory",
    "buildStrategy",
    "dockerfilePath",
    "composeServiceName",
    port,
    "healthCheckPath",
    "requiredForPromotion",
    "isPublic",
    "createdAt",
    "updatedAt"
`;

const deploymentReturning = `
  RETURNING
    id,
    "projectId",
    "triggeredByUserId",
    "buildServerId",
    NULL::text AS "buildServerName",
    "deployServerId",
    NULL::text AS "deployServerName",
    "gitRef",
    "rollbackFromDeploymentId",
    status,
    "commitSha",
    "imageTag",
    "containerName",
    "hostPort",
    "hostPorts",
    "runtimeHost",
    "runtimePort",
    "resolvedCompose",
    logs,
    "logsPrunedAt",
    error,
    "cancellationRequestedAt",
    "createdAt",
    "updatedAt",
    "finishedAt"
`;

export const projectRepository = {
  async createProject(input: CreateProjectInput): Promise<ProjectRecord> {
    const id = createId("project");
    const baseValues =
      input.kind === "git"
        ? {
            repositoryUrl: input.repositoryUrl,
            branch: input.branch,
            rootDirectory: input.rootDirectory,
            buildCommand: input.buildCommand,
            startCommand: input.startCommand,
            composeFile: "",
            templateSlug: null as string | null,
          }
        : {
            repositoryUrl: "",
            branch: "",
            rootDirectory: ".",
            buildCommand: "",
            startCommand: "",
            composeFile: input.composeFile,
            templateSlug: input.templateSlug,
          };

    return withTransaction(async (executor) => {
      const rows = await executor<ProjectRecord>(
        `
          INSERT INTO "Project" (
            id,
            name,
            kind,
            "repositoryUrl",
            branch,
            "rootDirectory",
            "buildCommand",
            "startCommand",
            "environmentVariables",
            port,
            domain,
            "webhookSecret",
            "composeFile",
            "templateSlug",
            "defaultBuildServerId",
            "defaultDeployServerId",
            "createdAt",
            "updatedAt"
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NOW(), NOW())
          ${projectReturning}
        `,
        [
          id,
          input.name,
          input.kind,
          baseValues.repositoryUrl,
          baseValues.branch,
          baseValues.rootDirectory,
          baseValues.buildCommand,
          baseValues.startCommand,
          input.environmentVariables,
          input.port,
          input.domain,
          createId("webhook"),
          baseValues.composeFile,
          baseValues.templateSlug,
          input.defaultBuildServerId,
          input.defaultDeployServerId,
        ],
      );

      const project = rows[0] as ProjectRecord;
      await this.createDefaultEnvironment(project.id, executor);
      await this.createProjectService(
        defaultServiceInputForProject(project.id, input),
        executor,
      );
      return project;
    });
  },

  async createDefaultEnvironment(
    projectId: string,
    executor: QueryExecutor = query,
  ): Promise<ProjectEnvironmentRecord> {
    const id = createId("env");
    const defaults = defaultEnvironmentDefaults();
    const rows = await executor<ProjectEnvironmentRecord>(
      `
        INSERT INTO "ProjectEnvironment" (
          id,
          "projectId",
          name,
          slug,
          "environmentVariables",
          "releaseRetentionCount",
          "imageRetentionCount",
          "logRetentionDays",
          "createdAt",
          "updatedAt"
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
        ON CONFLICT ("projectId", slug) DO UPDATE
        SET
          "updatedAt" = "ProjectEnvironment"."updatedAt"
        ${environmentReturning}
      `,
      [
        id,
        projectId,
        defaults.name,
        defaults.slug,
        defaults.environmentVariables,
        defaults.releaseRetentionCount,
        defaults.imageRetentionCount,
        defaults.logRetentionDays,
      ],
    );

    return rows[0] as ProjectEnvironmentRecord;
  },

  async createProjectService(
    input: CreateProjectServiceInput,
    executor: QueryExecutor = query,
  ): Promise<ProjectServiceRecord> {
    const id = createId("svc");
    const rows = await executor<ProjectServiceRecord>(
      `
        INSERT INTO "ProjectService" (
          id,
          "projectId",
          name,
          slug,
          "repositoryUrl",
          "gitRef",
          "rootDirectory",
          "buildStrategy",
          "dockerfilePath",
          "composeServiceName",
          port,
          "healthCheckPath",
          "requiredForPromotion",
          "isPublic",
          "createdAt",
          "updatedAt"
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW(), NOW())
        ON CONFLICT ("projectId", slug) DO UPDATE
        SET
          "updatedAt" = "ProjectService"."updatedAt"
        ${projectServiceReturning}
      `,
      [
        id,
        input.projectId,
        input.name,
        input.slug,
        input.repositoryUrl,
        input.gitRef,
        input.rootDirectory,
        input.buildStrategy,
        input.dockerfilePath,
        input.composeServiceName,
        input.port,
        input.healthCheckPath,
        input.requiredForPromotion,
        input.isPublic,
      ],
    );

    return rows[0] as ProjectServiceRecord;
  },

  async insertProjectService(
    input: CreateProjectServiceInput,
  ): Promise<ProjectServiceRecord> {
    const id = createId("svc");
    const rows = await query<ProjectServiceRecord>(
      `
        INSERT INTO "ProjectService" (
          id,
          "projectId",
          name,
          slug,
          "repositoryUrl",
          "gitRef",
          "rootDirectory",
          "buildStrategy",
          "dockerfilePath",
          "composeServiceName",
          port,
          "healthCheckPath",
          "requiredForPromotion",
          "isPublic",
          "createdAt",
          "updatedAt"
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW(), NOW())
        ${projectServiceReturning}
      `,
      [
        id,
        input.projectId,
        input.name,
        input.slug,
        input.repositoryUrl,
        input.gitRef,
        input.rootDirectory,
        input.buildStrategy,
        input.dockerfilePath,
        input.composeServiceName,
        input.port,
        input.healthCheckPath,
        input.requiredForPromotion,
        input.isPublic,
      ],
    );

    return rows[0] as ProjectServiceRecord;
  },

  async findDefaultEnvironment(
    projectId: string,
  ): Promise<ProjectEnvironmentRecord | null> {
    const rows = await query<ProjectEnvironmentRecord>(
      `
        SELECT
          id,
          "projectId",
          name,
          slug,
          "environmentVariables",
          "releaseRetentionCount",
          "imageRetentionCount",
          "logRetentionDays",
          "createdAt",
          "updatedAt"
        FROM "ProjectEnvironment"
        WHERE "projectId" = $1
          AND slug = $2
      `,
      [projectId, defaultEnvironmentDefaults().slug],
    );

    return rows[0] ?? null;
  },

  async findProjectById(id: string): Promise<ProjectRecord | null> {
    const rows = await query<ProjectRecord>(
      `
        ${projectSelect}
        WHERE p.id = $1
      `,
      [id],
    );

    return rows[0] ?? null;
  },

  async findProjectByDomain(domain: string): Promise<ProjectRecord | null> {
    const rows = await query<ProjectRecord>(
      `
        ${projectSelect}
        WHERE p.domain = $1
      `,
      [domain],
    );

    return rows[0] ?? null;
  },

  findProjects(): Promise<ProjectRecord[]> {
    return query<ProjectRecord>(`
      ${projectSelect}
      ORDER BY p."createdAt" DESC
    `);
  },

  findProjectEnvironments(
    projectId: string,
  ): Promise<ProjectEnvironmentRecord[]> {
    return query<ProjectEnvironmentRecord>(
      `
        SELECT
          id,
          "projectId",
          name,
          slug,
          "environmentVariables",
          "releaseRetentionCount",
          "imageRetentionCount",
          "logRetentionDays",
          "createdAt",
          "updatedAt"
        FROM "ProjectEnvironment"
        WHERE "projectId" = $1
        ORDER BY
          CASE WHEN slug = 'production' THEN 0 ELSE 1 END,
          name ASC
      `,
      [projectId],
    );
  },

  async createProjectEnvironment(
    input: CreateProjectEnvironmentInput,
  ): Promise<ProjectEnvironmentRecord> {
    const id = createId("env");
    const rows = await query<ProjectEnvironmentRecord>(
      `
        INSERT INTO "ProjectEnvironment" (
          id,
          "projectId",
          name,
          slug,
          "environmentVariables",
          "releaseRetentionCount",
          "imageRetentionCount",
          "logRetentionDays",
          "createdAt",
          "updatedAt"
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
        ${environmentReturning}
      `,
      [
        id,
        input.projectId,
        input.name,
        input.slug,
        input.environmentVariables,
        input.releaseRetentionCount,
        input.imageRetentionCount,
        input.logRetentionDays,
      ],
    );

    return rows[0] as ProjectEnvironmentRecord;
  },

  async findProjectEnvironmentById(
    projectId: string,
    environmentId: string,
  ): Promise<ProjectEnvironmentRecord | null> {
    const rows = await query<ProjectEnvironmentRecord>(
      `
        SELECT
          id,
          "projectId",
          name,
          slug,
          "environmentVariables",
          "releaseRetentionCount",
          "imageRetentionCount",
          "logRetentionDays",
          "createdAt",
          "updatedAt"
        FROM "ProjectEnvironment"
        WHERE "projectId" = $1
          AND id = $2
      `,
      [projectId, environmentId],
    );

    return rows[0] ?? null;
  },

  async updateProjectEnvironment(
    projectId: string,
    environmentId: string,
    input: UpdateProjectEnvironmentInput,
  ): Promise<ProjectEnvironmentRecord | null> {
    const assignments: string[] = [];
    const values: Array<string | number> = [projectId, environmentId];

    function addAssignment(column: string, value: string | number): void {
      values.push(value);
      assignments.push(`${column} = $${values.length}`);
    }

    if (input.name !== undefined) {
      addAssignment("name", input.name);
    }

    if (input.environmentVariables !== undefined) {
      addAssignment('"environmentVariables"', input.environmentVariables);
    }

    if (input.releaseRetentionCount !== undefined) {
      addAssignment('"releaseRetentionCount"', input.releaseRetentionCount);
    }

    if (input.imageRetentionCount !== undefined) {
      addAssignment('"imageRetentionCount"', input.imageRetentionCount);
    }

    if (input.logRetentionDays !== undefined) {
      addAssignment('"logRetentionDays"', input.logRetentionDays);
    }

    if (assignments.length === 0) {
      return this.findProjectEnvironmentById(projectId, environmentId);
    }

    const rows = await query<ProjectEnvironmentRecord>(
      `
        UPDATE "ProjectEnvironment"
        SET
          ${assignments.join(",\n          ")},
          "updatedAt" = NOW()
        WHERE "projectId" = $1
          AND id = $2
        ${environmentReturning}
      `,
      values,
    );

    return rows[0] ?? null;
  },

  async deleteProjectEnvironment(
    projectId: string,
    environmentId: string,
  ): Promise<ProjectEnvironmentRecord | null> {
    const rows = await query<ProjectEnvironmentRecord>(
      `
        DELETE FROM "ProjectEnvironment"
        WHERE "projectId" = $1
          AND id = $2
        ${environmentReturning}
      `,
      [projectId, environmentId],
    );

    return rows[0] ?? null;
  },

  async environmentHasRuntimeReferences(
    environmentId: string,
  ): Promise<boolean> {
    const rows = await query<{ exists: boolean }>(
      `
        SELECT EXISTS (
          SELECT 1
          FROM "ReleaseGroup"
          WHERE "environmentId" = $1
            AND status IN (
              'queued',
              'building',
              'deploying',
              'partially_healthy',
              'healthy',
              'partial_failed',
              'active'
            )
          UNION
          SELECT 1
          FROM "Route"
          WHERE "environmentId" = $1
          UNION
          SELECT 1
          FROM "MarketplaceResource"
          WHERE "environmentId" = $1
        ) AS exists
      `,
      [environmentId],
    );

    return Boolean(rows[0]?.exists);
  },

  findProjectServices(projectId: string): Promise<ProjectServiceRecord[]> {
    return query<ProjectServiceRecord>(
      `
        SELECT
          id,
          "projectId",
          name,
          slug,
          "repositoryUrl",
          "gitRef",
          "rootDirectory",
          "buildStrategy",
          "dockerfilePath",
          "composeServiceName",
          port,
          "healthCheckPath",
          "requiredForPromotion",
          "isPublic",
          "createdAt",
          "updatedAt"
        FROM "ProjectService"
        WHERE "projectId" = $1
        ORDER BY name ASC
      `,
      [projectId],
    );
  },

  async findProjectServiceById(
    projectId: string,
    serviceId: string,
  ): Promise<ProjectServiceRecord | null> {
    const rows = await query<ProjectServiceRecord>(
      `
        SELECT
          id,
          "projectId",
          name,
          slug,
          "repositoryUrl",
          "gitRef",
          "rootDirectory",
          "buildStrategy",
          "dockerfilePath",
          "composeServiceName",
          port,
          "healthCheckPath",
          "requiredForPromotion",
          "isPublic",
          "createdAt",
          "updatedAt"
        FROM "ProjectService"
        WHERE "projectId" = $1
          AND id = $2
      `,
      [projectId, serviceId],
    );

    return rows[0] ?? null;
  },

  async updateProjectService(
    projectId: string,
    serviceId: string,
    input: UpdateProjectServiceInput,
  ): Promise<ProjectServiceRecord | null> {
    const assignments: string[] = [];
    const values: Array<string | number | boolean | null> = [
      projectId,
      serviceId,
    ];

    function addAssignment(
      column: string,
      value: string | number | boolean | null,
    ): void {
      values.push(value);
      assignments.push(`${column} = $${values.length}`);
    }

    if (input.name !== undefined) {
      addAssignment("name", input.name);
    }

    if (input.repositoryUrl !== undefined) {
      addAssignment('"repositoryUrl"', input.repositoryUrl);
    }

    if (input.gitRef !== undefined) {
      addAssignment('"gitRef"', input.gitRef);
    }

    if (input.rootDirectory !== undefined) {
      addAssignment('"rootDirectory"', input.rootDirectory);
    }

    if (input.buildStrategy !== undefined) {
      addAssignment('"buildStrategy"', input.buildStrategy);
    }

    if (input.dockerfilePath !== undefined) {
      addAssignment('"dockerfilePath"', input.dockerfilePath);
    }

    if (input.composeServiceName !== undefined) {
      addAssignment('"composeServiceName"', input.composeServiceName);
    }

    if (input.port !== undefined) {
      addAssignment("port", input.port);
    }

    if (input.healthCheckPath !== undefined) {
      addAssignment('"healthCheckPath"', input.healthCheckPath);
    }

    if (input.requiredForPromotion !== undefined) {
      addAssignment('"requiredForPromotion"', input.requiredForPromotion);
    }

    if (input.isPublic !== undefined) {
      addAssignment('"isPublic"', input.isPublic);
    }

    if (assignments.length === 0) {
      return this.findProjectServiceById(projectId, serviceId);
    }

    const rows = await query<ProjectServiceRecord>(
      `
        UPDATE "ProjectService"
        SET
          ${assignments.join(",\n          ")},
          "updatedAt" = NOW()
        WHERE "projectId" = $1
          AND id = $2
        ${projectServiceReturning}
      `,
      values,
    );

    return rows[0] ?? null;
  },

  async deleteProjectService(
    projectId: string,
    serviceId: string,
  ): Promise<ProjectServiceRecord | null> {
    const rows = await query<ProjectServiceRecord>(
      `
        DELETE FROM "ProjectService"
        WHERE "projectId" = $1
          AND id = $2
        ${projectServiceReturning}
      `,
      [projectId, serviceId],
    );

    return rows[0] ?? null;
  },

  async projectServiceHasRouteTargets(serviceId: string): Promise<boolean> {
    const rows = await query<{ exists: boolean }>(
      `
        SELECT EXISTS (
          SELECT 1
          FROM "Route"
          WHERE "projectServiceId" = $1
          UNION
          SELECT 1
          FROM "Route" r
          JOIN "ServiceRelease" sr
            ON sr.id = r."serviceReleaseId"
          WHERE sr."projectServiceId" = $1
        ) AS exists
      `,
      [serviceId],
    );

    return Boolean(rows[0]?.exists);
  },

  async deleteProject(id: string): Promise<ProjectRecord | null> {
    const rows = await query<ProjectRecord>(
      `
        DELETE FROM "Project"
        WHERE id = $1
        ${projectReturning}
      `,
      [id],
    );

    return rows[0] ?? null;
  },

  async createDeployment(
    projectId: string,
    triggeredByUserId: string | null,
    options: {
      buildServerId?: string | null;
      deployServerId?: string | null;
      gitRef?: string | null;
      rollbackFromDeploymentId?: string | null;
    } = {},
  ): Promise<DeploymentRecord> {
    const id = createId("deployment");
    const rows = await query<RawDeploymentRow>(
      `
        INSERT INTO "Deployment" (
          id,
          "projectId",
          "triggeredByUserId",
          "buildServerId",
          "deployServerId",
          "gitRef",
          "rollbackFromDeploymentId",
          status,
          logs,
          "createdAt",
          "updatedAt"
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'queued'::"DeploymentStatus", '', NOW(), NOW())
        ${deploymentReturning}
      `,
      [
        id,
        projectId,
        triggeredByUserId,
        options.buildServerId ?? null,
        options.deployServerId ?? null,
        options.gitRef ?? null,
        options.rollbackFromDeploymentId ?? null,
      ],
    );

    return mapDeployment(rows[0] as RawDeploymentRow);
  },

  async findDeploymentById(id: string): Promise<DeploymentRecord | null> {
    const rows = await query<RawDeploymentRow>(
      `
        ${deploymentSelect}
        WHERE d.id = $1
      `,
      [id],
    );

    return rows[0] ? mapDeployment(rows[0]) : null;
  },

  async findDeploymentByIdAndProject(
    id: string,
    projectId: string,
  ): Promise<DeploymentRecord | null> {
    const rows = await query<RawDeploymentRow>(
      `
        ${deploymentSelect}
        WHERE d.id = $1
          AND d."projectId" = $2
      `,
      [id, projectId],
    );

    return rows[0] ? mapDeployment(rows[0]) : null;
  },

  async findDeploymentsByProject(
    projectId: string,
  ): Promise<DeploymentRecord[]> {
    const rows = await query<RawDeploymentRow>(
      `
        ${deploymentSelect}
        WHERE d."projectId" = $1
        ORDER BY d."createdAt" DESC
      `,
      [projectId],
    );

    return rows.map(mapDeployment);
  },

  async findLatestDeployment(
    projectId: string,
  ): Promise<DeploymentRecord | null> {
    const rows = await query<RawDeploymentRow>(
      `
        ${deploymentSelect}
        WHERE d."projectId" = $1
        ORDER BY d."createdAt" DESC
        LIMIT 1
      `,
      [projectId],
    );

    return rows[0] ? mapDeployment(rows[0]) : null;
  },

  async stopDeploymentsByProject(projectId: string): Promise<void> {
    await query(
      `
        UPDATE "Deployment"
        SET
          status = 'stopped'::"DeploymentStatus",
          "finishedAt" = COALESCE("finishedAt", NOW()),
          "updatedAt" = NOW()
        WHERE "projectId" = $1
          AND status NOT IN ('failed'::"DeploymentStatus", 'stopped'::"DeploymentStatus")
      `,
      [projectId],
    );
  },

  async findLatestDeployments(): Promise<Map<string, DeploymentRecord>> {
    const rows = await query<RawDeploymentRow>(`
      SELECT DISTINCT ON (d."projectId")
        d.id,
        d."projectId",
        d."triggeredByUserId",
        d."buildServerId",
        build_node.name AS "buildServerName",
        d."deployServerId",
        deploy_node.name AS "deployServerName",
        d."gitRef",
        d."rollbackFromDeploymentId",
        d.status,
        d."commitSha",
        d."imageTag",
        d."containerName",
        d."hostPort",
        d."hostPorts",
        d."runtimeHost",
        d."runtimePort",
        d."resolvedCompose",
        d.logs,
        d.error,
        d."cancellationRequestedAt",
        d."createdAt",
        d."updatedAt",
        d."finishedAt"
      FROM "Deployment" d
      LEFT JOIN "ServerNode" build_node
        ON build_node.id = d."buildServerId"
      LEFT JOIN "ServerNode" deploy_node
        ON deploy_node.id = d."deployServerId"
      ORDER BY d."projectId", d."createdAt" DESC
    `);

    return new Map(rows.map((row) => [row.projectId, mapDeployment(row)]));
  },

  async updateProject(
    id: string,
    input: UpdateProjectInput,
  ): Promise<ProjectRecord | null> {
    const assignments: string[] = [];
    const values: Array<string | number | null> = [id];

    function addAssignment(
      column: string,
      value: string | number | null,
    ): void {
      values.push(value);
      assignments.push(`${column} = $${values.length}`);
    }

    if (input.name !== undefined) {
      addAssignment("name", input.name);
    }

    if (input.repositoryUrl !== undefined) {
      addAssignment('"repositoryUrl"', input.repositoryUrl);
    }

    if (input.branch !== undefined) {
      addAssignment("branch", input.branch);
    }

    if (input.rootDirectory !== undefined) {
      addAssignment('"rootDirectory"', input.rootDirectory);
    }

    if (input.buildCommand !== undefined) {
      addAssignment('"buildCommand"', input.buildCommand);
    }

    if (input.startCommand !== undefined) {
      addAssignment('"startCommand"', input.startCommand);
    }

    if (input.environmentVariables !== undefined) {
      addAssignment('"environmentVariables"', input.environmentVariables);
    }

    if (input.port !== undefined) {
      addAssignment("port", input.port);
    }

    if (input.domain !== undefined) {
      addAssignment("domain", input.domain);
    }

    if (input.composeFile !== undefined) {
      addAssignment('"composeFile"', input.composeFile);
    }

    if (input.defaultBuildServerId !== undefined) {
      addAssignment('"defaultBuildServerId"', input.defaultBuildServerId);
    }

    if (input.defaultDeployServerId !== undefined) {
      addAssignment('"defaultDeployServerId"', input.defaultDeployServerId);
    }

    if (assignments.length === 0) {
      return this.findProjectById(id);
    }

    const rows = await query<ProjectRecord>(
      `
        UPDATE "Project"
        SET
          ${assignments.join(",\n          ")},
          "updatedAt" = NOW()
        WHERE id = $1
        ${projectReturning}
      `,
      values,
    );

    return rows[0] ?? null;
  },

  async updateDeployment(
    id: string,
    patch: DeploymentPatch,
  ): Promise<DeploymentRecord> {
    const rows = await query<RawDeploymentRow>(
      `
        UPDATE "Deployment"
        SET
          status = COALESCE($2::"DeploymentStatus", status),
          "commitSha" = COALESCE($3::text, "commitSha"),
          "imageTag" = COALESCE($4::text, "imageTag"),
          "containerName" = COALESCE($5::text, "containerName"),
          "hostPort" = COALESCE($6::integer, "hostPort"),
          "hostPorts" = COALESCE($7::text, "hostPorts"),
          "runtimeHost" = COALESCE($8::text, "runtimeHost"),
          "runtimePort" = COALESCE($9::integer, "runtimePort"),
          "resolvedCompose" = COALESCE($10::text, "resolvedCompose"),
          logs = COALESCE($11::text, logs),
          "logsPrunedAt" = CASE
            WHEN $11::text IS NULL THEN "logsPrunedAt"
            ELSE NULL
          END,
          error = CASE
            WHEN $12::boolean THEN $13::text
            ELSE error
          END,
          "finishedAt" = CASE
            WHEN $14::boolean THEN $15::timestamp
            ELSE "finishedAt"
          END,
          "cancellationRequestedAt" = CASE
            WHEN $16::boolean THEN $17::timestamp
            ELSE "cancellationRequestedAt"
          END,
          "updatedAt" = NOW()
        WHERE id = $1
        ${deploymentReturning}
      `,
      [
        id,
        patch.status ?? null,
        patch.commitSha ?? null,
        patch.imageTag ?? null,
        patch.containerName ?? null,
        patch.hostPort ?? null,
        patch.hostPorts ? JSON.stringify(patch.hostPorts) : null,
        patch.runtimeHost ?? null,
        patch.runtimePort ?? null,
        patch.resolvedCompose ?? null,
        patch.logs ?? null,
        Object.hasOwn(patch, "error"),
        patch.error ?? null,
        Object.hasOwn(patch, "finishedAt"),
        patch.finishedAt ?? null,
        Object.hasOwn(patch, "cancellationRequestedAt"),
        patch.cancellationRequestedAt ?? null,
      ],
    );

    return mapDeployment(rows[0] as RawDeploymentRow);
  },

  async findRecoverableQueuedDeployments(): Promise<DeploymentRecord[]> {
    const rows = await query<RawDeploymentRow>(`
      ${deploymentSelect}
      WHERE d.status = 'queued'::"DeploymentStatus"
        AND d."finishedAt" IS NULL
        AND d."cancellationRequestedAt" IS NULL
      ORDER BY d."createdAt" ASC
    `);

    return rows.map(mapDeployment);
  },

  async findActiveDeploymentByProject(
    projectId: string,
  ): Promise<DeploymentRecord | null> {
    const rows = await query<RawDeploymentRow>(
      `
        ${deploymentSelect}
        WHERE d."projectId" = $1
          AND d.status IN (
            'queued'::"DeploymentStatus",
            'cloning'::"DeploymentStatus",
            'building'::"DeploymentStatus",
            'deploying'::"DeploymentStatus"
          )
        ORDER BY d."createdAt" DESC
        LIMIT 1
      `,
      [projectId],
    );

    return rows[0] ? mapDeployment(rows[0]) : null;
  },

  async findLatestRunningDeployment(
    projectId: string,
  ): Promise<DeploymentRecord | null> {
    const rows = await query<RawDeploymentRow>(
      `
        ${deploymentSelect}
        WHERE d."projectId" = $1
          AND d.status = 'running'::"DeploymentStatus"
        ORDER BY d."createdAt" DESC
        LIMIT 1
      `,
      [projectId],
    );

    return rows[0] ? mapDeployment(rows[0]) : null;
  },

  async appendDeploymentLogs(id: string, chunk: string): Promise<void> {
    await query(
      `
        UPDATE "Deployment"
        SET
          logs = logs || $2,
          "logsPrunedAt" = NULL,
          "updatedAt" = NOW()
        WHERE id = $1
      `,
      [id, chunk],
    );
  },
};
