import { randomBytes } from "node:crypto";
import { query } from "../../database/query.js";
import type {
  CreateProjectInput,
  DeploymentPatch,
  DeploymentRecord,
  ProjectRecord,
  UpdateProjectInput,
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
    "createdAt",
    "updatedAt"
  FROM "Project"
`;

const deploymentSelect = `
  SELECT
    id,
    "projectId",
    "triggeredByUserId",
    "gitRef",
    "rollbackFromDeploymentId",
    status,
    "commitSha",
    "imageTag",
    "containerName",
    "hostPort",
    "hostPorts",
    "resolvedCompose",
    logs,
    error,
    "cancellationRequestedAt",
    "createdAt",
    "updatedAt",
    "finishedAt"
  FROM "Deployment"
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
    "createdAt",
    "updatedAt"
`;

const deploymentReturning = `
  RETURNING
    id,
    "projectId",
    "triggeredByUserId",
    "gitRef",
    "rollbackFromDeploymentId",
    status,
    "commitSha",
    "imageTag",
    "containerName",
    "hostPort",
    "hostPorts",
    "resolvedCompose",
    logs,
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

    const rows = await query<ProjectRecord>(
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
          "createdAt",
          "updatedAt"
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW(), NOW())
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
      ],
    );

    return rows[0] as ProjectRecord;
  },

  async findProjectById(id: string): Promise<ProjectRecord | null> {
    const rows = await query<ProjectRecord>(
      `
        ${projectSelect}
        WHERE id = $1
      `,
      [id],
    );

    return rows[0] ?? null;
  },

  async findProjectByDomain(domain: string): Promise<ProjectRecord | null> {
    const rows = await query<ProjectRecord>(
      `
        ${projectSelect}
        WHERE domain = $1
      `,
      [domain],
    );

    return rows[0] ?? null;
  },

  findProjects(): Promise<ProjectRecord[]> {
    return query<ProjectRecord>(`
      ${projectSelect}
      ORDER BY "createdAt" DESC
    `);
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
          "gitRef",
          "rollbackFromDeploymentId",
          status,
          logs,
          "createdAt",
          "updatedAt"
        )
        VALUES ($1, $2, $3, $4, $5, 'queued'::"DeploymentStatus", '', NOW(), NOW())
        ${deploymentReturning}
      `,
      [
        id,
        projectId,
        triggeredByUserId,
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
        WHERE id = $1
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
        WHERE id = $1
          AND "projectId" = $2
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
        WHERE "projectId" = $1
        ORDER BY "createdAt" DESC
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
        WHERE "projectId" = $1
        ORDER BY "createdAt" DESC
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
      SELECT DISTINCT ON ("projectId")
        id,
        "projectId",
        "triggeredByUserId",
        "gitRef",
        "rollbackFromDeploymentId",
        status,
        "commitSha",
        "imageTag",
        "containerName",
        "hostPort",
        "hostPorts",
        "resolvedCompose",
        logs,
        error,
        "cancellationRequestedAt",
        "createdAt",
        "updatedAt",
        "finishedAt"
      FROM "Deployment"
      ORDER BY "projectId", "createdAt" DESC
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
          "resolvedCompose" = COALESCE($8::text, "resolvedCompose"),
          logs = COALESCE($9::text, logs),
          error = CASE
            WHEN $10::boolean THEN $11::text
            ELSE error
          END,
          "finishedAt" = CASE
            WHEN $12::boolean THEN $13::timestamp
            ELSE "finishedAt"
          END,
          "cancellationRequestedAt" = CASE
            WHEN $14::boolean THEN $15::timestamp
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
      WHERE status = 'queued'::"DeploymentStatus"
        AND "finishedAt" IS NULL
        AND "cancellationRequestedAt" IS NULL
      ORDER BY "createdAt" ASC
    `);

    return rows.map(mapDeployment);
  },

  async findActiveDeploymentByProject(
    projectId: string,
  ): Promise<DeploymentRecord | null> {
    const rows = await query<RawDeploymentRow>(
      `
        ${deploymentSelect}
        WHERE "projectId" = $1
          AND status IN (
            'queued'::"DeploymentStatus",
            'cloning'::"DeploymentStatus",
            'building'::"DeploymentStatus",
            'deploying'::"DeploymentStatus"
          )
        ORDER BY "createdAt" DESC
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
        WHERE "projectId" = $1
          AND status = 'running'::"DeploymentStatus"
        ORDER BY "createdAt" DESC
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
          "updatedAt" = NOW()
        WHERE id = $1
      `,
      [id, chunk],
    );
  },
};
