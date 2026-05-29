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

const projectSelect = `
  SELECT
    id,
    name,
    "repositoryUrl",
    "rootDirectory",
    "buildCommand",
    "startCommand",
    "environmentVariables",
    port,
    domain,
    "createdAt",
    "updatedAt"
  FROM "Project"
`;

const deploymentSelect = `
  SELECT
    id,
    "projectId",
    "triggeredByUserId",
    status,
    "commitSha",
    "imageTag",
    "containerName",
    "hostPort",
    logs,
    error,
    "createdAt",
    "updatedAt",
    "finishedAt"
  FROM "Deployment"
`;

const projectReturning = `
  RETURNING
    id,
    name,
    "repositoryUrl",
    "rootDirectory",
    "buildCommand",
    "startCommand",
    "environmentVariables",
    port,
    domain,
    "createdAt",
    "updatedAt"
`;

const deploymentReturning = `
  RETURNING
    id,
    "projectId",
    "triggeredByUserId",
    status,
    "commitSha",
    "imageTag",
    "containerName",
    "hostPort",
    logs,
    error,
    "createdAt",
    "updatedAt",
    "finishedAt"
`;

export const projectRepository = {
  async createProject(input: CreateProjectInput): Promise<ProjectRecord> {
    const id = createId("project");
    const rows = await query<ProjectRecord>(
      `
        INSERT INTO "Project" (
          id,
          name,
          "repositoryUrl",
          "rootDirectory",
          "buildCommand",
          "startCommand",
          "environmentVariables",
          port,
          domain,
          "createdAt",
          "updatedAt"
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW())
        ${projectReturning}
      `,
      [
        id,
        input.name,
        input.repositoryUrl,
        input.rootDirectory,
        input.buildCommand,
        input.startCommand,
        input.environmentVariables,
        input.port,
        input.domain,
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
  ): Promise<DeploymentRecord> {
    const id = createId("deployment");
    const rows = await query<DeploymentRecord>(
      `
        INSERT INTO "Deployment" (
          id,
          "projectId",
          "triggeredByUserId",
          status,
          logs,
          "createdAt",
          "updatedAt"
        )
        VALUES ($1, $2, $3, 'queued'::"DeploymentStatus", '', NOW(), NOW())
        ${deploymentReturning}
      `,
      [id, projectId, triggeredByUserId],
    );

    return rows[0] as DeploymentRecord;
  },

  async findDeploymentById(id: string): Promise<DeploymentRecord | null> {
    const rows = await query<DeploymentRecord>(
      `
        ${deploymentSelect}
        WHERE id = $1
      `,
      [id],
    );

    return rows[0] ?? null;
  },

  async findDeploymentByIdAndProject(
    id: string,
    projectId: string,
  ): Promise<DeploymentRecord | null> {
    const rows = await query<DeploymentRecord>(
      `
        ${deploymentSelect}
        WHERE id = $1
          AND "projectId" = $2
      `,
      [id, projectId],
    );

    return rows[0] ?? null;
  },

  async findDeploymentsByProject(
    projectId: string,
  ): Promise<DeploymentRecord[]> {
    return query<DeploymentRecord>(
      `
        ${deploymentSelect}
        WHERE "projectId" = $1
        ORDER BY "createdAt" DESC
      `,
      [projectId],
    );
  },

  async findLatestDeployment(
    projectId: string,
  ): Promise<DeploymentRecord | null> {
    const rows = await query<DeploymentRecord>(
      `
        ${deploymentSelect}
        WHERE "projectId" = $1
        ORDER BY "createdAt" DESC
        LIMIT 1
      `,
      [projectId],
    );

    return rows[0] ?? null;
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
    const rows = await query<DeploymentRecord>(`
      SELECT DISTINCT ON ("projectId")
        id,
        "projectId",
        "triggeredByUserId",
        status,
        "commitSha",
        "imageTag",
        "containerName",
        "hostPort",
        logs,
        error,
        "createdAt",
        "updatedAt",
        "finishedAt"
      FROM "Deployment"
      ORDER BY "projectId", "createdAt" DESC
    `);

    return new Map(rows.map((row) => [row.projectId, row]));
  },

  async updateProject(
    id: string,
    input: UpdateProjectInput,
  ): Promise<ProjectRecord | null> {
    const assignments: string[] = [];
    const values: Array<string | number> = [id];

    function addAssignment(column: string, value: string | number): void {
      values.push(value);
      assignments.push(`${column} = $${values.length}`);
    }

    if (input.name !== undefined) {
      addAssignment("name", input.name);
    }

    if (input.repositoryUrl !== undefined) {
      addAssignment('"repositoryUrl"', input.repositoryUrl);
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
    const rows = await query<DeploymentRecord>(
      `
        UPDATE "Deployment"
        SET
          status = COALESCE($2::"DeploymentStatus", status),
          "commitSha" = COALESCE($3::text, "commitSha"),
          "imageTag" = COALESCE($4::text, "imageTag"),
          "containerName" = COALESCE($5::text, "containerName"),
          "hostPort" = COALESCE($6::integer, "hostPort"),
          logs = COALESCE($7::text, logs),
          error = CASE
            WHEN $8::boolean THEN $9::text
            ELSE error
          END,
          "finishedAt" = CASE
            WHEN $10::boolean THEN $11::timestamp
            ELSE "finishedAt"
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
        patch.logs ?? null,
        Object.hasOwn(patch, "error"),
        patch.error ?? null,
        Object.hasOwn(patch, "finishedAt"),
        patch.finishedAt ?? null,
      ],
    );

    return rows[0] as DeploymentRecord;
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
