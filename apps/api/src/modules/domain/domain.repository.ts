import { randomBytes } from "node:crypto";
import { query, type QueryExecutor } from "../../database/query.js";
import type { DomainProvisioningPatch, DomainRecord } from "./domain.types.js";

function createDomainId(): string {
  return `domain_${randomBytes(8).toString("hex")}`;
}

const domainSelect = `
  SELECT
    d.id,
    d.domain,
    d."projectId",
    p.name AS "projectName",
    d.status,
    d."sslStatus",
    d."dnsResolved",
    d."httpsReachable",
    d."lastError",
    d."createdAt",
    d."updatedAt"
  FROM "Domain" d
  LEFT JOIN "Project" p ON p.id = d."projectId"
`;

const domainReturning = `
  RETURNING
    id,
    domain,
    "projectId",
    (
      SELECT name
      FROM "Project"
      WHERE "Project".id = "Domain"."projectId"
    ) AS "projectName",
    status,
    "sslStatus",
    "dnsResolved",
    "httpsReachable",
    "lastError",
    "createdAt",
    "updatedAt"
`;

export const domainRepository = {
  async create(
    domain: string,
    projectId: string | null,
  ): Promise<DomainRecord> {
    const id = createDomainId();
    const rows = await query<DomainRecord>(
      `
        INSERT INTO "Domain" (
          id,
          domain,
          "projectId",
          status,
          "sslStatus",
          "dnsResolved",
          "httpsReachable",
          "lastError",
          "createdAt",
          "updatedAt"
        )
        VALUES (
          $1,
          $2,
          $3,
          'pending'::"DomainStatus",
          'pending'::"SslStatus",
          false,
          false,
          NULL,
          NOW(),
          NOW()
        )
        ${domainReturning}
      `,
      [id, domain, projectId],
    );

    return rows[0] as DomainRecord;
  },

  async findById(id: string): Promise<DomainRecord | null> {
    const rows = await query<DomainRecord>(
      `
        ${domainSelect}
        WHERE d.id = $1
      `,
      [id],
    );

    return rows[0] ?? null;
  },

  async findByDomain(domain: string): Promise<DomainRecord | null> {
    const rows = await query<DomainRecord>(
      `
        ${domainSelect}
        WHERE d.domain = $1
      `,
      [domain],
    );

    return rows[0] ?? null;
  },

  findMany(): Promise<DomainRecord[]> {
    return query<DomainRecord>(`
      ${domainSelect}
      ORDER BY d."createdAt" DESC
    `);
  },

  async assignProject(
    id: string,
    projectId: string | null,
    executor: QueryExecutor = query,
  ): Promise<DomainRecord | null> {
    const rows = await executor<DomainRecord>(
      `
        UPDATE "Domain"
        SET
          "projectId" = $2,
          "updatedAt" = NOW()
        WHERE id = $1
        ${domainReturning}
      `,
      [id, projectId],
    );

    return rows[0] ?? null;
  },

  async delete(
    id: string,
    executor: QueryExecutor = query,
  ): Promise<DomainRecord | null> {
    const rows = await executor<DomainRecord>(
      `
        DELETE FROM "Domain"
        WHERE id = $1
        ${domainReturning}
      `,
      [id],
    );

    return rows[0] ?? null;
  },

  async resetProvisioning(id: string): Promise<DomainRecord | null> {
    const rows = await query<DomainRecord>(
      `
        UPDATE "Domain"
        SET
          status = 'pending'::"DomainStatus",
          "sslStatus" = 'pending'::"SslStatus",
          "dnsResolved" = false,
          "httpsReachable" = false,
          "lastError" = NULL,
          "updatedAt" = NOW()
        WHERE id = $1
        ${domainReturning}
      `,
      [id],
    );

    return rows[0] ?? null;
  },

  async updateProvisioning(
    id: string,
    patch: DomainProvisioningPatch,
  ): Promise<DomainRecord> {
    const rows = await query<DomainRecord>(
      `
        UPDATE "Domain"
        SET
          status = COALESCE($2::"DomainStatus", status),
          "sslStatus" = COALESCE($3::"SslStatus", "sslStatus"),
          "dnsResolved" = COALESCE($4::boolean, "dnsResolved"),
          "httpsReachable" = COALESCE($5::boolean, "httpsReachable"),
          "lastError" = CASE
            WHEN $6::boolean THEN $7::text
            ELSE "lastError"
          END,
          "updatedAt" = NOW()
        WHERE id = $1
        ${domainReturning}
      `,
      [
        id,
        patch.status ?? null,
        patch.sslStatus ?? null,
        patch.dnsResolved ?? null,
        patch.httpsReachable ?? null,
        Object.hasOwn(patch, "lastError"),
        patch.lastError ?? null,
      ],
    );

    const domain = rows[0];

    if (!domain) {
      throw new Error(`Domain not found: ${id}`);
    }

    return domain;
  },
};
