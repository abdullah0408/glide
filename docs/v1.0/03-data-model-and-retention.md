# Data Model And Retention

## 1. Data Layer Rules

Glide currently uses PostgreSQL through handwritten SQL in `apps/api/src/database/query.ts`. The runtime schema is created and patched by `apps/api/src/database/schema.ts`. `prisma/schema.prisma` mirrors the same model as documentation and future migration guidance, but Prisma Client is not used as the runtime data layer.

Ownership rules:

- API repositories own SQL.
- API services own workflow decisions.
- API controllers own HTTP status mapping.
- Worker never writes database rows directly.
- Web never writes storage directly.
- Shared package owns cross-layer status/type contracts only.

Migration rule for v1.0:

- Add new columns/tables in both `apps/api/src/database/schema.ts` and `prisma/schema.prisma`.
- Add repository mappers and tests in the owning API module.
- Update shared contracts only when the web or worker needs the type.

## 2. Core Identity Tables

### `User`

Purpose:

- Stores dashboard users.

Fields:

| Field | Type | Rule |
| --- | --- | --- |
| `id` | text/string | Primary key. |
| `name` | text | Required. |
| `email` | text | Required, unique. |
| `password` / `passwordHash` | text | Versioned scrypt hash. Never returned. |
| `avatar` | text nullable | Optional image URL/string. |
| `role` | text | `admin` or `user`. |
| `createdAt` | timestamp | Created time. |
| `updatedAt` | timestamp | Updated time. |

Rules:

- First setup creates one admin.
- Database has partial unique index allowing only one admin.
- Admin account is protected from update/delete in user service.

### `UserPermission`

Purpose:

- Grants global permissions to non-admin users.

Fields:

| Field | Rule |
| --- | --- |
| `id` | Primary key. |
| `userId` | References `User`, cascade delete. |
| `permission` | One value from `PERMISSIONS`. |
| `createdAt` | Grant time. |

Unique key:

- `(userId, permission)`.

Current permissions:

- `projects:view`
- `projects:create`
- `projects:edit`
- `projects:delete`
- `projects:deploy`
- `domains:view`
- `domains:create`
- `domains:edit`
- `domains:delete`
- `domains:retry`
- `logs:view`
- `github:view`
- `github:connect`
- `github:edit`
- `marketplace:view`
- `marketplace:install`
- `users:view`
- `users:create`
- `users:edit`
- `users:delete`
- `users:permissions:edit`

### `ProjectPermission`

Purpose:

- Grants project-scoped permissions.

Fields:

| Field | Rule |
| --- | --- |
| `id` | Primary key. |
| `userId` | References `User`, cascade delete. |
| `projectId` | References `Project`, cascade delete. |
| `permission` | One value from `PROJECT_PERMISSIONS`. |
| `createdAt` | Grant time. |

Unique key:

- `(userId, projectId, permission)`.

Current project permissions:

- `project:view`
- `project:edit`
- `project:deploy`
- `project:redeploy`
- `project:rollback`
- `project:logs:view`
- `project:domains:manage`
- `project:resources:manage`

Shortcoming:

- Project permissions are defined but not consistently enforced on current project routes. v1.0 should add project-aware permission middleware and repository lookups.

### `Session`

Purpose:

- Stores authenticated dashboard sessions.

Fields:

| Field | Rule |
| --- | --- |
| `id` | Primary key. |
| `userId` | References `User`, cascade delete. |
| `tokenHash` | SHA-256 hash, unique. |
| `expiresAt` | Expiry time. |
| `ipAddress` | Optional. |
| `userAgent` | Optional. |
| `browser` | Optional parsed browser. |
| `os` | Optional parsed OS. |
| `device` | Optional parsed device. |
| `location` | Optional parsed city/region/country. |
| `createdAt` | Created time. |
| `lastSeenAt` | Updated on valid session use. |
| `revokedAt` | Set on logout/revoke/password change. |

Rules:

- Raw token is never stored.
- Session cookie is HttpOnly.
- Password change revokes existing sessions and issues a fresh one.
- Expired sessions are cleaned opportunistically.

## 3. Settings And Server Tables

### `AppSetting`

Purpose:

- Stores JSON settings by key.

Known keys:

- `dashboard_domain_settings`
- `deployment_settings`
- GitHub integration settings live in the GitHub module repository.

Rules:

- Secrets stored here are sensitive database content.
- API responses must mask secrets.

### `ServerNode`

Purpose:

- Registered worker/server node.

Fields:

| Field | Rule |
| --- | --- |
| `id` | Primary key, also worker id. |
| `name` | Human-readable server name. |
| `workerUrl` | Direct API-to-worker URL. |
| `routingHost` | Host Caddy should use to reach runtime ports. |
| `status` | `online`, `offline`, or `unknown`. |
| `lastHeartbeatAt` | Last worker heartbeat. |
| `capabilities` | JSON string array. |
| `workerSigningSecret` | HMAC secret for API-to-worker commands. |
| `workerApiToken` | Bearer token for worker-to-API callbacks. |
| `allowInsecureWorkerHttp` | Allows HTTP worker URL outside normal HTTPS checks. |
| `version` | Optional worker version. |
| `createdAt` | Created time. |
| `updatedAt` | Updated time. |

Capabilities:

- `build`
- `deploy`
- `swarm`
- `caddy`
- `registry`
- `backup`

Rules:

- Worker secrets are masked in API responses.
- Each worker should have its own signing secret and API token.
- Server node deletion should clear default deployment settings that reference it.

### `ServerRegistrationToken`

Purpose:

- One-time add-server registration tokens.

Fields:

| Field | Rule |
| --- | --- |
| `id` | Primary key. |
| `tokenHash` | Hash of one-time token, unique. |
| `expiresAt` | Expiry time. |
| `usedAt` | Set after successful registration. |
| `createdAt` | Created time. |

Rules:

- Token is returned only once.
- Expired or used token cannot register a node.

## 4. Domain Tables

### `Domain`

Purpose:

- Tracks custom domains and DNS/SSL state.

Fields:

| Field | Rule |
| --- | --- |
| `id` | Primary key. |
| `domain` | Unique hostname. |
| `projectId` | Optional project assignment, set null on project delete. |
| `status` | Domain lifecycle status. |
| `sslStatus` | SSL lifecycle status. |
| `dnsResolved` | Whether DNS matched expected public IP. |
| `httpsReachable` | Whether HTTPS check succeeded. |
| `lastError` | Latest provisioning error. |
| `createdAt` | Created time. |
| `updatedAt` | Updated time. |

Domain statuses:

- `pending`
- `validating_dns`
- `generating_ssl`
- `active`
- `failed`
- `domain_not_found`

SSL statuses:

- `pending`
- `requesting`
- `active`
- `failed`

Rules:

- `domain` is globally unique.
- Assigning a domain to a project should sync route/Caddy when possible.
- Deleting a domain should remove generated Caddy config before deleting the row.

v1.0 direction:

- `Domain` should become a compatibility surface around `Route` where the route owns the target and `Domain` owns DNS/SSL validation, or the models should be merged. Keeping both requires a clear rule:
  - `Domain`: DNS/SSL ownership.
  - `Route`: request routing ownership.

## 5. Project Tables

### `Project`

Purpose:

- Top-level deployable application.

Fields:

| Field | Rule |
| --- | --- |
| `id` | Primary key. |
| `name` | Display name. |
| `kind` | `git` or `compose`. |
| `repositoryUrl` | Git repository URL for git projects. |
| `branch` | Default git ref. |
| `rootDirectory` | App root within repo. |
| `buildCommand` | Build command for legacy git deployment. |
| `startCommand` | Start command for legacy git deployment. |
| `environmentVariables` | Project-level env vars, legacy compatibility. |
| `port` | Legacy/default app port. |
| `domain` | Optional unique primary domain, legacy compatibility. |
| `webhookSecret` | Project webhook fallback secret. |
| `composeFile` | Compose YAML for compose projects. |
| `templateSlug` | Marketplace template slug for compose projects. |
| `defaultBuildServerId` | Optional server default. |
| `defaultDeployServerId` | Optional server default. |
| `createdAt` | Created time. |
| `updatedAt` | Updated time. |

Rules:

- Project owns environments, services, release groups, routes, resources, permissions, and legacy deployments.
- `domain` is nullable in current startup schema.
- v1.0 should prefer `Route` records over project-level `domain`.

### `ProjectEnvironment`

Purpose:

- Environment-specific config and retention.

Fields:

| Field | Rule |
| --- | --- |
| `id` | Primary key. |
| `projectId` | References `Project`, cascade delete. |
| `name` | Display name. |
| `slug` | Stable environment slug. |
| `environmentVariables` | Environment-specific env vars. |
| `releaseRetentionCount` | How many old release groups to keep. Default 3. |
| `imageRetentionCount` | How many old images to keep. Default 5. |
| `logRetentionDays` | How long logs stay queryable. Default 30. |
| `createdAt` | Created time. |
| `updatedAt` | Updated time. |

Unique key:

- `(projectId, slug)`.

Rules:

- Every project gets default `production`.
- `logRetentionDays` is the primary answer to "logs forever?".
- v1.0 must expose environment update routes.

Retention interpretation:

- `releaseRetentionCount`: retain latest N inactive release groups per environment after excluding active and candidate releases still in progress.
- `imageRetentionCount`: retain latest N images per service/environment after excluding active release images.
- `logRetentionDays`: delete or archive log chunks older than this many days, except active release minimum logs if required by product.

### `ProjectService`

Purpose:

- Deployable service inside a project.

Fields:

| Field | Rule |
| --- | --- |
| `id` | Primary key. |
| `projectId` | References `Project`, cascade delete. |
| `name` | Display name. |
| `slug` | Stable service slug. |
| `repositoryUrl` | Service repo URL, may differ from project repo. |
| `gitRef` | Default git ref for service. |
| `rootDirectory` | Service root. |
| `buildStrategy` | `auto`, `dockerfile`, `compose-service`, `nixpacks`, or `buildpack`. |
| `dockerfilePath` | Optional Dockerfile path. |
| `composeServiceName` | Optional compose service name. |
| `port` | Optional exposed service port. |
| `healthCheckPath` | Optional HTTP health check path. |
| `requiredForPromotion` | Controls automatic promotion. |
| `isPublic` | Whether routes can target it publicly. |
| `createdAt` | Created time. |
| `updatedAt` | Updated time. |

Unique key:

- `(projectId, slug)`.

Rules:

- App services belong here.
- Databases and stateful backing services should become `MarketplaceResource`, not `ProjectService`.
- `requiredForPromotion=false` services can fail without blocking automatic promotion, but their failure must remain visible.

## 6. Release Tables

### `ReleaseGroup`

Purpose:

- One release attempt for one project environment.

Fields:

| Field | Rule |
| --- | --- |
| `id` | Primary key. |
| `projectId` | References `Project`, cascade delete. |
| `environmentId` | References `ProjectEnvironment`, cascade delete. |
| `triggeredByUserId` | Optional user who started it, set null on user delete. |
| `status` | Release group lifecycle status. |
| `commitSelection` | JSON string mapping service slug/id to git ref/commit. |
| `environmentSnapshot` | Captured environment config at release creation. |
| `manualPromotionWarningAcceptedAt` | Timestamp when user accepted partial promotion warning. |
| `activatedAt` | Timestamp when release became active. |
| `createdAt` | Created time. |
| `updatedAt` | Updated time. |

Release group statuses:

- `queued`
- `building`
- `deploying`
- `partially_healthy`
- `healthy`
- `partial_failed`
- `failed`
- `active`
- `superseded`
- `discarded`

Rules:

- Automatic status is computed from service release statuses.
- `healthy` means all services are healthy/running.
- `partial_failed` means at least one service failed and at least one did not.
- `failed` means every service failed.
- `active` means traffic routes have been promoted.
- `manualPromotionWarningAcceptedAt` must be set only from an explicit promote request with warning acceptance.

Shortcoming:

- No repository methods currently expose `ReleaseGroup`.
- No API routes currently create, promote, discard, or list release groups.

### `ServiceRelease`

Purpose:

- One service's build/deploy/health result inside a release group.

Fields:

| Field | Rule |
| --- | --- |
| `id` | Primary key. |
| `releaseGroupId` | References `ReleaseGroup`, cascade delete. |
| `projectServiceId` | References `ProjectService`, cascade delete. |
| `status` | Service release lifecycle status. |
| `imageTag` | Built image tag. |
| `commitSha` | Resolved commit. |
| `swarmServiceName` | Runtime swarm service name. |
| `runtimeHost` | Runtime host. |
| `runtimePort` | Runtime port. |
| `previewDomain` | Optional preview hostname. |
| `logs` | Current simple log storage. |
| `error` | Failure message. |
| `finishedAt` | Completion time. |
| `createdAt` | Created time. |
| `updatedAt` | Updated time. |

Unique key:

- `(releaseGroupId, projectServiceId)`.

Service release statuses:

- `queued`
- `building`
- `build_failed`
- `deploying`
- `health_checking`
- `healthy`
- `failed`
- `running`
- `stopped`

Rules:

- Failed service releases are kept for debugging.
- Logs are retained according to environment `logRetentionDays`.
- `build_failed` means build did not produce runnable artifact.
- `failed` means deploy or health check failed.
- `stopped` should be user/system action, not automatic hiding of failure.

Current support:

- Types and schema exist.
- Worker has swarm service creation support.

Shortcoming:

- Worker callback API still updates legacy `Deployment`, not `ServiceRelease`.
- Log storage is a text column, which does not scale well for long logs.

## 7. Routing Tables

### `Route`

Purpose:

- Maps hostnames to release targets or static responses.

Fields:

| Field | Rule |
| --- | --- |
| `id` | Primary key. |
| `projectId` | Optional project reference, cascade delete. |
| `environmentId` | Optional environment reference, cascade delete. |
| `projectServiceId` | Optional service reference, set null on service delete. |
| `serviceReleaseId` | Optional service release target, set null on release delete. |
| `hostname` | Unique hostname. |
| `kind` | `primary`, `custom`, `preview`, or `dashboard`. |
| `targetType` | `service_release` or `static_response`. |
| `targetHost` | Static upstream host override. |
| `targetPort` | Static upstream port override. |
| `staticResponse` | Static response body. |
| `createdAt` | Created time. |
| `updatedAt` | Updated time. |

Rules:

- `hostname` is globally unique.
- Promotion updates route target from old active service release to new service release.
- Static response routes can be used for SSL validation, maintenance, or parked domains.

Shortcoming:

- There are route-sync helpers, but no public route API.
- Project/domain legacy routing still exists and should be reconciled with `Route`.

## 8. Marketplace And Backup Tables

### `MarketplaceResource`

Purpose:

- Stateful environment resources such as Postgres, Redis, MinIO, or custom resources.

Fields:

| Field | Rule |
| --- | --- |
| `id` | Primary key. |
| `projectId` | References `Project`, cascade delete. |
| `environmentId` | References `ProjectEnvironment`, cascade delete. |
| `kind` | `postgres`, `mysql`, `redis`, `mongo`, `minio`, or `custom`. |
| `name` | Resource name, unique per environment. |
| `status` | Resource lifecycle status. |
| `internalHost` | Service-discovery/internal host. |
| `internalPort` | Internal port. |
| `config` | JSON string config. |
| `backupEnabled` | Whether backups are enabled. |
| `createdAt` | Created time. |
| `updatedAt` | Updated time. |

Unique key:

- `(environmentId, name)`.

Rules:

- Databases should be modeled here instead of as public project services.
- Secrets in `config` must be masked in API responses.

### `BackupTarget`

Purpose:

- Destination for backups.

Fields:

| Field | Rule |
| --- | --- |
| `id` | Primary key. |
| `provider` | `local`, `s3`, `r2`, or `google_drive`. |
| `name` | Display name. |
| `config` | JSON string config. |
| `enabled` | Whether target can be used. |
| `createdAt` | Created time. |
| `updatedAt` | Updated time. |

### `BackupPolicy`

Purpose:

- Backup schedule and retention for a resource.

Fields:

| Field | Rule |
| --- | --- |
| `id` | Primary key. |
| `resourceId` | References `MarketplaceResource`, cascade delete. |
| `targetId` | Optional backup target, set null on target delete. |
| `schedule` | Schedule expression. |
| `timezone` | Timezone, default UTC. |
| `retentionCount` | Keep latest N runs, default 7. |
| `retentionDays` | Keep runs for N days, default 30. |
| `enabled` | Whether policy runs. |
| `createdAt` | Created time. |
| `updatedAt` | Updated time. |

### `BackupRun`

Purpose:

- One execution of a backup policy.

Fields:

| Field | Rule |
| --- | --- |
| `id` | Primary key. |
| `policyId` | References `BackupPolicy`, cascade delete. |
| `status` | `queued`, `running`, `succeeded`, `failed`, etc. |
| `storagePath` | Backup object/path. |
| `sizeBytes` | Optional size. |
| `checksum` | Optional checksum. |
| `error` | Failure message. |
| `startedAt` | Start time. |
| `completedAt` | Completion time. |
| `createdAt` | Created time. |

Shortcoming:

- Tables exist, but backup execution, backup routes, and backup worker jobs are not implemented.

## 9. Legacy Deployment Table

### `Deployment`

Purpose:

- Current implemented deployment model.

Fields:

| Field | Rule |
| --- | --- |
| `id` | Primary key. |
| `projectId` | References `Project`, cascade delete. |
| `triggeredByUserId` | Optional user, set null on delete. |
| `buildServerId` | Optional server node, set null on delete. |
| `deployServerId` | Optional server node, set null on delete. |
| `gitRef` | Requested branch/commit. |
| `rollbackFromDeploymentId` | Source deployment for rollback. |
| `status` | Legacy deployment status enum. |
| `commitSha` | Resolved commit. |
| `imageTag` | Built/pushed image. |
| `containerName` | Runtime container. |
| `hostPort` | Primary host port. |
| `hostPorts` | JSON string of host ports. |
| `runtimeHost` | Runtime host for routing. |
| `runtimePort` | Runtime port for routing. |
| `resolvedCompose` | Rendered compose file. |
| `logs` | Accumulated logs text. |
| `error` | Failure message. |
| `cancellationRequestedAt` | Cancellation marker. |
| `createdAt` | Created time. |
| `updatedAt` | Updated time. |
| `finishedAt` | Completion time. |

Statuses:

- `queued`
- `cloning`
- `building`
- `deploying`
- `running`
- `failed`
- `stopped`

v1.0 migration direction:

- Keep `Deployment` for backwards compatibility and current UI.
- Add release-group routes without breaking old deployment routes.
- Eventually map single-service projects onto release groups and make legacy deployment a read-only compatibility view or deprecate it.

## 10. Email Settings Table

### `EmailSettings`

Purpose:

- Singleton email provider configuration.

Fields:

| Field | Rule |
| --- | --- |
| `id` | Always 1. |
| `provider` | SMTP, Resend, SendGrid, etc. |
| `fromAddress` | Sender email. |
| `fromName` | Sender name. |
| `enabled` | Whether emails are sent. |
| `config` | JSON provider config. |
| `updatedAt` | Updated time. |

Rules:

- Provider secrets must be masked in API responses.
- Failed email dispatch should not fail the original project/deployment/domain mutation.

## 11. Retention Policy

Decision:

- Logs are controlled by retention settings, not stored forever.

### Environment Retention

Field:

- `ProjectEnvironment.logRetentionDays`.

Default:

- 30 days.

Applies to:

- `ServiceRelease.logs`.
- Future `ServiceReleaseLogChunk` rows.
- Legacy `Deployment.logs` during migration.
- WebSocket replay/read endpoints.
- Caddy analytics logs, once imported or pruned by project/environment.

Rules:

- Retention cleanup must not delete logs for currently active release group before the minimum operational window.
- Retention cleanup must not break the project detail page. If logs are pruned, API should return a clear marker such as `logsPrunedAt`.
- Failed service releases remain visible even after logs are pruned. Their status, error summary, timestamps, and commit/image metadata should remain until release retention removes the release record.

### Release Retention

Field:

- `ProjectEnvironment.releaseRetentionCount`.

Default:

- 3.

Rules:

- Retain active release group.
- Retain newest N inactive/superseded/discarded groups.
- Never remove currently building/deploying release groups.
- Release retention can delete or archive old `ServiceRelease` rows after log retention has pruned their logs.

### Image Retention

Field:

- `ProjectEnvironment.imageRetentionCount`.

Default:

- 5.

Rules:

- Retain images referenced by active release group.
- Retain newest N inactive images per service/environment.
- Cleanup must support local Docker images and remote registry images separately.
- Failed build artifacts should be cleaned only if no debugging value remains or according to image retention.

### Backup Retention

Fields:

- `BackupPolicy.retentionCount`.
- `BackupPolicy.retentionDays`.

Defaults:

- 7 runs.
- 30 days.

Rules:

- Keep a backup run while either count or time policy requires it.
- Failed backup run metadata should remain until retention cleanup so operators can debug.

## 12. Recommended v1.0 Log Storage Improvement

Current logs are stored as large text fields:

- `Deployment.logs`
- `ServiceRelease.logs`

This is simple but weak for long-running services.

Recommended table:

```sql
CREATE TABLE "ServiceReleaseLogChunk" (
  id text PRIMARY KEY,
  "serviceReleaseId" text NOT NULL REFERENCES "ServiceRelease"(id) ON DELETE CASCADE,
  sequence bigint NOT NULL,
  stream text NOT NULL DEFAULT 'stdout',
  chunk text NOT NULL,
  "createdAt" timestamp(3) NOT NULL DEFAULT NOW(),
  UNIQUE ("serviceReleaseId", sequence)
);
```

Recommended behavior:

- Worker sends chunks.
- API assigns sequence.
- WebSocket publishes chunk.
- API can page logs by sequence/time.
- Retention deletes chunks by `createdAt`.
- `ServiceRelease.logs` can become a small tail/cache or be deprecated.

## 13. Data Model Shortcomings

Current shortcomings to address:

- Runtime schema creation is not a formal migration system.
- `ReleaseGroup`, `ServiceRelease`, `Route`, `MarketplaceResource`, and backup tables exist but have limited or no repository/controller support.
- Log retention field exists but no cleanup process uses it.
- Logs as text columns do not scale.
- Project-level `domain` and `Domain` plus `Route` can overlap unless v1.0 clarifies ownership.
- Project-scoped permissions exist but need consistent enforcement.
- Status fields for release groups and service releases are plain text, not database enums.
- JSON fields are stored as text, so validation must happen at service boundaries.
- No audit/event table for manual partial promotion warning acceptance.

