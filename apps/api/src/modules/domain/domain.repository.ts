import { randomBytes } from "node:crypto";
import { query } from "../../database/query.js";
import type { DomainProvisioningPatch, DomainRecord } from "./domain.types.js";

function createDomainId(): string {
  return `domain_${randomBytes(8).toString("hex")}`;
}

const domainSelect = `
  SELECT
    id,
    domain,
    status,
    "sslStatus",
    "dnsResolved",
    "httpsReachable",
    "lastError",
    "createdAt",
    "updatedAt"
  FROM "Domain"
`;

const domainReturning = `
  RETURNING
    id,
    domain,
    status,
    "sslStatus",
    "dnsResolved",
    "httpsReachable",
    "lastError",
    "createdAt",
    "updatedAt"
`;

export const domainRepository = {
  async create(domain: string): Promise<DomainRecord> {
    const id = createDomainId();
    const rows = await query<DomainRecord>(
      `
        INSERT INTO "Domain" (
          id,
          domain,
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
      [id, domain]
    );

    return rows[0] as DomainRecord;
  },

  async findById(id: string): Promise<DomainRecord | null> {
    const rows = await query<DomainRecord>(
      `
        ${domainSelect}
        WHERE id = $1
      `,
      [id]
    );

    return rows[0] ?? null;
  },

  async findByDomain(domain: string): Promise<DomainRecord | null> {
    const rows = await query<DomainRecord>(
      `
        ${domainSelect}
        WHERE domain = $1
      `,
      [domain]
    );

    return rows[0] ?? null;
  },

  findMany(): Promise<DomainRecord[]> {
    return query<DomainRecord>(`
      ${domainSelect}
      ORDER BY "createdAt" DESC
    `);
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
      [id]
    );

    return rows[0] ?? null;
  },

  async updateProvisioning(
    id: string,
    patch: DomainProvisioningPatch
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
        patch.lastError ?? null
      ]
    );

    const domain = rows[0];

    if (!domain) {
      throw new Error(`Domain not found: ${id}`);
    }

    return domain;
  }
};
