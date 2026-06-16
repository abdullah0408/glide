import { query } from "./query.js";

export async function ensureDatabaseSchema(): Promise<void> {
  await query(`
    DO $$
    BEGIN
      CREATE TYPE "DomainStatus" AS ENUM (
        'pending',
        'validating_dns',
        'generating_ssl',
        'active',
        'failed',
        'domain_not_found'
      );
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await query(`
    DO $$
    BEGIN
      CREATE TYPE "SslStatus" AS ENUM (
        'pending',
        'requesting',
        'active',
        'failed'
      );
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await query(`
    DO $$
    BEGIN
      CREATE TYPE "DeploymentStatus" AS ENUM (
        'queued',
        'cloning',
        'building',
        'deploying',
        'running',
        'failed',
        'stopped'
      );
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS "User" (
      id text PRIMARY KEY,
      name text NOT NULL,
      email text NOT NULL UNIQUE,
      password text NOT NULL,
      avatar text,
      role text NOT NULL DEFAULT 'user',
      "createdAt" timestamp(3) NOT NULL DEFAULT NOW(),
      "updatedAt" timestamp(3) NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    UPDATE "User"
    SET role = 'admin'
    WHERE role = 'super_admin';
  `);

  await query(`
    UPDATE "User"
    SET role = 'user'
    WHERE role = 'sub_admin';
  `);

  await query(`
    DROP INDEX IF EXISTS "User_super_admin_once_idx";
  `);

  await query(`
    CREATE UNIQUE INDEX IF NOT EXISTS "User_admin_once_idx"
    ON "User" ((role))
    WHERE role = 'admin';
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS "UserPermission" (
      id text PRIMARY KEY,
      "userId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
      permission text NOT NULL,
      "createdAt" timestamp(3) NOT NULL DEFAULT NOW(),
      UNIQUE ("userId", permission)
    );
  `);

  await query(`
    CREATE INDEX IF NOT EXISTS "UserPermission_userId_idx"
    ON "UserPermission"("userId");
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS "Session" (
      id text PRIMARY KEY,
      "userId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
      "tokenHash" text NOT NULL UNIQUE,
      "expiresAt" timestamp(3) NOT NULL,
      "ipAddress" text,
      "userAgent" text,
      browser text,
      os text,
      device text,
      location text,
      "createdAt" timestamp(3) NOT NULL DEFAULT NOW(),
      "lastSeenAt" timestamp(3) NOT NULL DEFAULT NOW(),
      "revokedAt" timestamp(3)
    );
  `);

  await query(`
    ALTER TABLE "Session"
      ADD COLUMN IF NOT EXISTS "ipAddress" text,
      ADD COLUMN IF NOT EXISTS "userAgent" text,
      ADD COLUMN IF NOT EXISTS browser text,
      ADD COLUMN IF NOT EXISTS os text,
      ADD COLUMN IF NOT EXISTS device text,
      ADD COLUMN IF NOT EXISTS location text;
  `);

  await query(`
    CREATE INDEX IF NOT EXISTS "Session_userId_idx"
    ON "Session"("userId");
  `);

  await query(`
    CREATE INDEX IF NOT EXISTS "Session_expiresAt_idx"
    ON "Session"("expiresAt");
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS "AppSetting" (
      key text PRIMARY KEY,
      value text NOT NULL,
      "updatedAt" timestamp(3) NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS "ServerNode" (
      id text PRIMARY KEY,
      name text NOT NULL,
      "workerUrl" text NOT NULL,
      "routingHost" text NOT NULL,
      status text NOT NULL DEFAULT 'unknown',
      "lastHeartbeatAt" timestamp(3),
      capabilities text NOT NULL DEFAULT '[]',
      "workerSigningSecret" text NOT NULL,
      "workerApiToken" text NOT NULL,
      "allowInsecureWorkerHttp" boolean NOT NULL DEFAULT false,
      version text,
      "createdAt" timestamp(3) NOT NULL DEFAULT NOW(),
      "updatedAt" timestamp(3) NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS "ServerRegistrationToken" (
      id text PRIMARY KEY,
      "tokenHash" text NOT NULL UNIQUE,
      "expiresAt" timestamp(3) NOT NULL,
      "usedAt" timestamp(3),
      "createdAt" timestamp(3) NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE INDEX IF NOT EXISTS "ServerRegistrationToken_expiresAt_idx"
    ON "ServerRegistrationToken"("expiresAt");
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS "Domain" (
      id text PRIMARY KEY,
      domain text NOT NULL UNIQUE,
      status "DomainStatus" NOT NULL DEFAULT 'pending',
      "sslStatus" "SslStatus" NOT NULL DEFAULT 'pending',
      "dnsResolved" boolean NOT NULL DEFAULT false,
      "httpsReachable" boolean NOT NULL DEFAULT false,
      "lastError" text,
      "createdAt" timestamp(3) NOT NULL DEFAULT NOW(),
      "updatedAt" timestamp(3) NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS "Project" (
      id text PRIMARY KEY,
      name text NOT NULL,
      "repositoryUrl" text NOT NULL,
      "rootDirectory" text NOT NULL DEFAULT '.',
      "buildCommand" text NOT NULL DEFAULT 'npm run build',
      "startCommand" text NOT NULL DEFAULT 'npm run start',
      "environmentVariables" text NOT NULL DEFAULT '',
      port integer NOT NULL DEFAULT 3000,
      domain text NOT NULL UNIQUE,
      "createdAt" timestamp(3) NOT NULL DEFAULT NOW(),
      "updatedAt" timestamp(3) NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    ALTER TABLE "Project"
      ADD COLUMN IF NOT EXISTS "environmentVariables" text NOT NULL DEFAULT '';
  `);

  await query(`
    ALTER TABLE "Project"
      ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'git',
      ADD COLUMN IF NOT EXISTS branch text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS "webhookSecret" text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS "composeFile" text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS "templateSlug" text,
      ADD COLUMN IF NOT EXISTS "defaultBuildServerId" text,
      ADD COLUMN IF NOT EXISTS "defaultDeployServerId" text;
  `);

  await query(`
    ALTER TABLE "Project"
      ALTER COLUMN domain DROP NOT NULL;
  `);

  await query(`
    UPDATE "Project"
    SET "webhookSecret" = 'webhook_' || md5(random()::text || clock_timestamp()::text)
    WHERE "webhookSecret" = '';
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS "ProjectEnvironment" (
      id text PRIMARY KEY,
      "projectId" text NOT NULL REFERENCES "Project"(id) ON DELETE CASCADE,
      name text NOT NULL,
      slug text NOT NULL,
      "environmentVariables" text NOT NULL DEFAULT '',
      "releaseRetentionCount" integer NOT NULL DEFAULT 3,
      "imageRetentionCount" integer NOT NULL DEFAULT 5,
      "logRetentionDays" integer NOT NULL DEFAULT 30,
      "createdAt" timestamp(3) NOT NULL DEFAULT NOW(),
      "updatedAt" timestamp(3) NOT NULL DEFAULT NOW(),
      UNIQUE ("projectId", slug)
    );
  `);

  await query(`
    CREATE INDEX IF NOT EXISTS "ProjectEnvironment_projectId_idx"
    ON "ProjectEnvironment"("projectId");
  `);

  await query(`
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
    SELECT
      'env_' || substr(md5(p.id || ':production'), 1, 16),
      p.id,
      'production',
      'production',
      COALESCE(p."environmentVariables", ''),
      3,
      5,
      30,
      NOW(),
      NOW()
    FROM "Project" p
    ON CONFLICT ("projectId", slug) DO NOTHING;
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS "ProjectService" (
      id text PRIMARY KEY,
      "projectId" text NOT NULL REFERENCES "Project"(id) ON DELETE CASCADE,
      name text NOT NULL,
      slug text NOT NULL,
      "repositoryUrl" text NOT NULL DEFAULT '',
      "gitRef" text NOT NULL DEFAULT '',
      "rootDirectory" text NOT NULL DEFAULT '.',
      "buildStrategy" text NOT NULL DEFAULT 'auto',
      "dockerfilePath" text,
      "composeServiceName" text,
      port integer,
      "healthCheckPath" text,
      "requiredForPromotion" boolean NOT NULL DEFAULT true,
      "isPublic" boolean NOT NULL DEFAULT true,
      "createdAt" timestamp(3) NOT NULL DEFAULT NOW(),
      "updatedAt" timestamp(3) NOT NULL DEFAULT NOW(),
      UNIQUE ("projectId", slug)
    );
  `);

  await query(`
    CREATE INDEX IF NOT EXISTS "ProjectService_projectId_idx"
    ON "ProjectService"("projectId");
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS "ProjectPermission" (
      id text PRIMARY KEY,
      "userId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
      "projectId" text NOT NULL REFERENCES "Project"(id) ON DELETE CASCADE,
      permission text NOT NULL,
      "createdAt" timestamp(3) NOT NULL DEFAULT NOW(),
      UNIQUE ("userId", "projectId", permission)
    );
  `);

  await query(`
    CREATE INDEX IF NOT EXISTS "ProjectPermission_projectId_idx"
    ON "ProjectPermission"("projectId");
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS "ReleaseGroup" (
      id text PRIMARY KEY,
      "projectId" text NOT NULL REFERENCES "Project"(id) ON DELETE CASCADE,
      "environmentId" text NOT NULL REFERENCES "ProjectEnvironment"(id) ON DELETE CASCADE,
      status text NOT NULL DEFAULT 'queued',
      "triggeredByUserId" text REFERENCES "User"(id) ON DELETE SET NULL,
      "commitSelection" text NOT NULL DEFAULT '{}',
      "environmentSnapshot" text NOT NULL DEFAULT '',
      "manualPromotionWarningAcceptedAt" timestamp(3),
      "activatedAt" timestamp(3),
      "createdAt" timestamp(3) NOT NULL DEFAULT NOW(),
      "updatedAt" timestamp(3) NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE INDEX IF NOT EXISTS "ReleaseGroup_projectId_idx"
    ON "ReleaseGroup"("projectId");
  `);

  await query(`
    CREATE INDEX IF NOT EXISTS "ReleaseGroup_environmentId_idx"
    ON "ReleaseGroup"("environmentId");
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS "ServiceRelease" (
      id text PRIMARY KEY,
      "releaseGroupId" text NOT NULL REFERENCES "ReleaseGroup"(id) ON DELETE CASCADE,
      "projectServiceId" text NOT NULL REFERENCES "ProjectService"(id) ON DELETE CASCADE,
      status text NOT NULL DEFAULT 'queued',
      "imageTag" text,
      "commitSha" text,
      "swarmServiceName" text,
      "runtimeHost" text,
      "runtimePort" integer,
      "previewDomain" text,
      logs text NOT NULL DEFAULT '',
      error text,
      "logsPrunedAt" timestamp(3),
      "createdAt" timestamp(3) NOT NULL DEFAULT NOW(),
      "updatedAt" timestamp(3) NOT NULL DEFAULT NOW(),
      "finishedAt" timestamp(3),
      UNIQUE ("releaseGroupId", "projectServiceId")
    );
  `);

  await query(`
    CREATE INDEX IF NOT EXISTS "ServiceRelease_releaseGroupId_idx"
    ON "ServiceRelease"("releaseGroupId");
  `);

  await query(`
    CREATE INDEX IF NOT EXISTS "ServiceRelease_projectServiceId_idx"
    ON "ServiceRelease"("projectServiceId");
  `);

  await query(`
    ALTER TABLE "ServiceRelease"
      ADD COLUMN IF NOT EXISTS "logsPrunedAt" timestamp(3);
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS "Route" (
      id text PRIMARY KEY,
      "projectId" text REFERENCES "Project"(id) ON DELETE CASCADE,
      "environmentId" text REFERENCES "ProjectEnvironment"(id) ON DELETE CASCADE,
      "projectServiceId" text REFERENCES "ProjectService"(id) ON DELETE SET NULL,
      "serviceReleaseId" text REFERENCES "ServiceRelease"(id) ON DELETE SET NULL,
      hostname text NOT NULL UNIQUE,
      kind text NOT NULL,
      "targetType" text NOT NULL DEFAULT 'service_release',
      "targetHost" text,
      "targetPort" integer,
      "staticResponse" text,
      "createdAt" timestamp(3) NOT NULL DEFAULT NOW(),
      "updatedAt" timestamp(3) NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE INDEX IF NOT EXISTS "Route_projectId_idx"
    ON "Route"("projectId");
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS "MarketplaceResource" (
      id text PRIMARY KEY,
      "projectId" text NOT NULL REFERENCES "Project"(id) ON DELETE CASCADE,
      "environmentId" text NOT NULL REFERENCES "ProjectEnvironment"(id) ON DELETE CASCADE,
      kind text NOT NULL,
      name text NOT NULL,
      status text NOT NULL DEFAULT 'pending',
      "internalHost" text,
      "internalPort" integer,
      config text NOT NULL DEFAULT '{}',
      "backupEnabled" boolean NOT NULL DEFAULT false,
      "createdAt" timestamp(3) NOT NULL DEFAULT NOW(),
      "updatedAt" timestamp(3) NOT NULL DEFAULT NOW(),
      UNIQUE ("environmentId", name)
    );
  `);

  await query(`
    CREATE INDEX IF NOT EXISTS "MarketplaceResource_environmentId_idx"
    ON "MarketplaceResource"("environmentId");
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS "BackupTarget" (
      id text PRIMARY KEY,
      provider text NOT NULL,
      name text NOT NULL,
      config text NOT NULL DEFAULT '{}',
      enabled boolean NOT NULL DEFAULT true,
      "createdAt" timestamp(3) NOT NULL DEFAULT NOW(),
      "updatedAt" timestamp(3) NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS "BackupPolicy" (
      id text PRIMARY KEY,
      "resourceId" text NOT NULL REFERENCES "MarketplaceResource"(id) ON DELETE CASCADE,
      "targetId" text REFERENCES "BackupTarget"(id) ON DELETE SET NULL,
      schedule text NOT NULL,
      timezone text NOT NULL DEFAULT 'UTC',
      "retentionCount" integer NOT NULL DEFAULT 7,
      "retentionDays" integer NOT NULL DEFAULT 30,
      enabled boolean NOT NULL DEFAULT true,
      "createdAt" timestamp(3) NOT NULL DEFAULT NOW(),
      "updatedAt" timestamp(3) NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE INDEX IF NOT EXISTS "BackupPolicy_resourceId_idx"
    ON "BackupPolicy"("resourceId");
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS "BackupRun" (
      id text PRIMARY KEY,
      "policyId" text NOT NULL REFERENCES "BackupPolicy"(id) ON DELETE CASCADE,
      status text NOT NULL DEFAULT 'queued',
      "storagePath" text,
      "sizeBytes" bigint,
      checksum text,
      error text,
      "startedAt" timestamp(3),
      "completedAt" timestamp(3),
      "createdAt" timestamp(3) NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE INDEX IF NOT EXISTS "BackupRun_policyId_idx"
    ON "BackupRun"("policyId");
  `);

  await query(`
    ALTER TABLE "Domain"
      ADD COLUMN IF NOT EXISTS "projectId" text;
  `);

  await query(`
    DO $$
    BEGIN
      ALTER TABLE "Domain"
        ADD CONSTRAINT "Domain_projectId_fkey"
        FOREIGN KEY ("projectId") REFERENCES "Project"(id)
        ON DELETE SET NULL;
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await query(`
    CREATE INDEX IF NOT EXISTS "Domain_projectId_idx"
    ON "Domain"("projectId");
  `);

  await query(`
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
    SELECT
      'domain_' || substr(md5(p.id || ':' || p.domain), 1, 16),
      p.domain,
      p.id,
      'pending'::"DomainStatus",
      'pending'::"SslStatus",
      false,
      false,
      NULL,
      NOW(),
      NOW()
    FROM "Project" p
    WHERE p.domain IS NOT NULL
    ON CONFLICT (domain) DO UPDATE
    SET
      "projectId" = EXCLUDED."projectId",
      "updatedAt" = NOW()
    WHERE "Domain"."projectId" IS NULL;
  `);

  await query(`
    DO $$
    BEGIN
      ALTER TABLE "Project"
        ADD CONSTRAINT "Project_defaultBuildServerId_fkey"
        FOREIGN KEY ("defaultBuildServerId") REFERENCES "ServerNode"(id)
        ON DELETE SET NULL;
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await query(`
    DO $$
    BEGIN
      ALTER TABLE "Project"
        ADD CONSTRAINT "Project_defaultDeployServerId_fkey"
        FOREIGN KEY ("defaultDeployServerId") REFERENCES "ServerNode"(id)
        ON DELETE SET NULL;
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS "Deployment" (
      id text PRIMARY KEY,
      "projectId" text NOT NULL REFERENCES "Project"(id) ON DELETE CASCADE,
      "triggeredByUserId" text REFERENCES "User"(id) ON DELETE SET NULL,
      status "DeploymentStatus" NOT NULL DEFAULT 'queued',
      "commitSha" text,
      "imageTag" text,
      "containerName" text,
      "hostPort" integer,
      logs text NOT NULL DEFAULT '',
      error text,
      "logsPrunedAt" timestamp(3),
      "createdAt" timestamp(3) NOT NULL DEFAULT NOW(),
      "updatedAt" timestamp(3) NOT NULL DEFAULT NOW(),
      "finishedAt" timestamp(3)
    );
  `);

  await query(`
    ALTER TABLE "Deployment"
      ADD COLUMN IF NOT EXISTS "hostPort" integer,
      ADD COLUMN IF NOT EXISTS "triggeredByUserId" text,
      ADD COLUMN IF NOT EXISTS "gitRef" text,
      ADD COLUMN IF NOT EXISTS "rollbackFromDeploymentId" text,
      ADD COLUMN IF NOT EXISTS "hostPorts" text NOT NULL DEFAULT '[]',
      ADD COLUMN IF NOT EXISTS "resolvedCompose" text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS "logsPrunedAt" timestamp(3),
      ADD COLUMN IF NOT EXISTS "cancellationRequestedAt" timestamp(3),
      ADD COLUMN IF NOT EXISTS "buildServerId" text,
      ADD COLUMN IF NOT EXISTS "deployServerId" text,
      ADD COLUMN IF NOT EXISTS "runtimeHost" text,
      ADD COLUMN IF NOT EXISTS "runtimePort" integer;
  `);

  await query(`
    DO $$
    BEGIN
      ALTER TABLE "Deployment"
        ADD CONSTRAINT "Deployment_triggeredByUserId_fkey"
        FOREIGN KEY ("triggeredByUserId") REFERENCES "User"(id)
        ON DELETE SET NULL;
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await query(`
    DO $$
    BEGIN
      ALTER TABLE "Deployment"
        ADD CONSTRAINT "Deployment_buildServerId_fkey"
        FOREIGN KEY ("buildServerId") REFERENCES "ServerNode"(id)
        ON DELETE SET NULL;
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await query(`
    DO $$
    BEGIN
      ALTER TABLE "Deployment"
        ADD CONSTRAINT "Deployment_deployServerId_fkey"
        FOREIGN KEY ("deployServerId") REFERENCES "ServerNode"(id)
        ON DELETE SET NULL;
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS "EmailSettings" (
      id integer PRIMARY KEY DEFAULT 1,
      provider text,
      "fromAddress" text,
      "fromName" text,
      enabled boolean NOT NULL DEFAULT false,
      config text NOT NULL DEFAULT '{}',
      "updatedAt" timestamp(3) NOT NULL DEFAULT NOW(),
      CONSTRAINT email_settings_singleton CHECK (id = 1)
    );
  `);

  await query(`
    INSERT INTO "EmailSettings" (id, enabled, config)
    VALUES (1, false, '{}')
    ON CONFLICT (id) DO NOTHING;
  `);
}
