import { randomBytes } from "node:crypto";
import { query } from "../../database/query.js";
import type { RouteRecord } from "./project.types.js";
import type {
  CreateRouteInput,
  UpdateRouteInput,
} from "./project-route.validation.js";

function createId(prefix: string): string {
  return `${prefix}_${randomBytes(8).toString("hex")}`;
}

const routeColumns = `
  id,
  "projectId",
  "environmentId",
  "projectServiceId",
  "serviceReleaseId",
  hostname,
  kind,
  "targetType",
  "targetHost",
  "targetPort",
  "staticResponse",
  "createdAt",
  "updatedAt"
`;

const routeReturning = `RETURNING ${routeColumns}`;

export const projectRouteRepository = {
  listRoutes(projectId: string, environmentId: string): Promise<RouteRecord[]> {
    return query<RouteRecord>(
      `
        SELECT ${routeColumns}
        FROM "Route"
        WHERE "projectId" = $1
          AND "environmentId" = $2
        ORDER BY
          CASE kind
            WHEN 'primary' THEN 0
            WHEN 'custom' THEN 1
            WHEN 'preview' THEN 2
            ELSE 3
          END,
          hostname ASC
      `,
      [projectId, environmentId],
    );
  },

  async createRoute(
    projectId: string,
    environmentId: string,
    input: CreateRouteInput,
  ): Promise<RouteRecord> {
    const rows = await query<RouteRecord>(
      `
        INSERT INTO "Route" (
          id,
          "projectId",
          "environmentId",
          "projectServiceId",
          "serviceReleaseId",
          hostname,
          kind,
          "targetType",
          "targetHost",
          "targetPort",
          "staticResponse",
          "createdAt",
          "updatedAt"
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW(), NOW())
        ${routeReturning}
      `,
      [
        createId("route"),
        projectId,
        environmentId,
        input.projectServiceId,
        input.serviceReleaseId,
        input.hostname,
        input.kind,
        input.targetType,
        input.targetHost,
        input.targetPort,
        input.staticResponse,
      ],
    );

    return rows[0] as RouteRecord;
  },

  async findRoute(
    projectId: string,
    environmentId: string,
    routeId: string,
  ): Promise<RouteRecord | null> {
    const rows = await query<RouteRecord>(
      `
        SELECT ${routeColumns}
        FROM "Route"
        WHERE "projectId" = $1
          AND "environmentId" = $2
          AND id = $3
      `,
      [projectId, environmentId, routeId],
    );

    return rows[0] ?? null;
  },

  async updateRoute(
    projectId: string,
    environmentId: string,
    routeId: string,
    input: UpdateRouteInput,
  ): Promise<RouteRecord | null> {
    const assignments: string[] = [];
    const values: Array<string | number | null> = [
      projectId,
      environmentId,
      routeId,
    ];

    function addAssignment(column: string, value: string | number | null): void {
      values.push(value);
      assignments.push(`${column} = $${values.length}`);
    }

    if (input.kind !== undefined) addAssignment("kind", input.kind);
    if (input.targetType !== undefined) {
      addAssignment('"targetType"', input.targetType);
    }
    if (input.projectServiceId !== undefined) {
      addAssignment('"projectServiceId"', input.projectServiceId);
    }
    if (input.serviceReleaseId !== undefined) {
      addAssignment('"serviceReleaseId"', input.serviceReleaseId);
    }
    if (input.targetHost !== undefined) {
      addAssignment('"targetHost"', input.targetHost);
    }
    if (input.targetPort !== undefined) {
      addAssignment('"targetPort"', input.targetPort);
    }
    if (input.staticResponse !== undefined) {
      addAssignment('"staticResponse"', input.staticResponse);
    }

    if (assignments.length === 0) {
      return this.findRoute(projectId, environmentId, routeId);
    }

    const rows = await query<RouteRecord>(
      `
        UPDATE "Route"
        SET
          ${assignments.join(",\n          ")},
          "updatedAt" = NOW()
        WHERE "projectId" = $1
          AND "environmentId" = $2
          AND id = $3
        ${routeReturning}
      `,
      values,
    );

    return rows[0] ?? null;
  },

  async deleteRoute(
    projectId: string,
    environmentId: string,
    routeId: string,
  ): Promise<RouteRecord | null> {
    const rows = await query<RouteRecord>(
      `
        DELETE FROM "Route"
        WHERE "projectId" = $1
          AND "environmentId" = $2
          AND id = $3
        ${routeReturning}
      `,
      [projectId, environmentId, routeId],
    );

    return rows[0] ?? null;
  },
};
