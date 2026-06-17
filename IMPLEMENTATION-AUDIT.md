# Glide v1.0 Implementation Audit

> Comprehensive audit of dead code, missing UI, scaffold-only features, and unimplemented v1.0 spec items.
> Generated from full codebase analysis.

---

## Table of Contents

1. [Dead Code & Unused Exports](#1-dead-code--unused-exports)
2. [Scaffold-Only Features (Defined but Never Called)](#2-scaffold-only-features)
3. [API Endpoints with No UI](#3-api-endpoints-with-no-ui)
4. [UI Components Never Used](#4-ui-components-never-used)
5. [UI Sidebar Links with No Target Pages](#5-ui-sidebar-links-with-no-target-pages)
6. [Missing UI Features (Documented in v1.0)](#6-missing-ui-features)
7. [Missing Backend Features (Documented in v1.0)](#7-missing-backend-features)
8. [Partially Implemented Features](#8-partially-implemented-features)
9. [v1.0 Implementation Phase Status](#9-v10-implementation-phase-status)

---

## 1. Dead Code & Unused Exports

### API (`apps/api/src/`)

| Export                        | File                                         | Status                                      |
| ----------------------------- | -------------------------------------------- | ------------------------------------------- |
| `normalizeServerNodeInput()`  | `modules/server-node/server-node.service.ts` | Exported, never imported anywhere           |
| `chooseImageDistribution()`   | `modules/worker/image-distribution.ts`       | Tested but never imported outside tests     |
| `imageRetentionLimit()`       | `modules/worker/image-distribution.ts`       | Tested but never imported outside tests     |
| `routeSyncService`            | `modules/domain/route-sync.service.ts`       | Entire service exported but never imported  |
| `previewHostname()`           | `modules/domain/route-sync.service.ts`       | Exported but never imported                 |
| `routeOperationForRoute()`    | `modules/domain/route-sync.service.ts`       | Exported but never imported                 |
| `hasProjectPermission()`      | `modules/auth/permissions.ts`                | Tested but not used in any route middleware |
| `ProjectPermissionGrant` type | `modules/auth/permissions.ts`                | Defined and tested, not used in production  |

### Shared (`packages/shared/src/`)

| Export                          | File             | Status                                 |
| ------------------------------- | ---------------- | -------------------------------------- |
| `USER_ASSIGNABLE_PERMISSIONS`   | `permissions.ts` | Alias of `PERMISSIONS`, never imported |
| `isProjectPermission()`         | `permissions.ts` | Never imported by any app              |
| `UserAssignablePermission` type | `permissions.ts` | Never imported                         |

### Web (`apps/web/src/`)

| Export                    | File                               | Status                                                    |
| ------------------------- | ---------------------------------- | --------------------------------------------------------- |
| `useServiceReleaseLogs()` | `lib/use-deployment-logs.ts`       | ✅ Used by `ProjectDetailPage` service release log viewer |
| `AuthShell`               | `components/layout/auth-shell.tsx` | Component exported, never imported                        |
| `Th` (TableHeader)        | `components/ui/table-header.tsx`   | ✅ Used by project detail tables                          |
| `CpuCard`                 | `components/ui/cpu-card.tsx`       | Component exported, never imported                        |

### Worker (`apps/worker/src/`)

| Code                | File                          | Status                                                                                                    |
| ------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------- |
| Entire swarm module | `swarm-deployment.service.ts` | `createSwarmServicePlan()`, `swarmServiceName()`, `swarmDeploymentService` — never imported by job-runner |

---

## 2. Scaffold-Only Features

These features have code written but are completely disconnected from the runtime.

| Feature                           | Files                                                                            | What Exists                                                                                                               | What's Missing                                                                                           |
| --------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| **Docker Swarm deployment**       | `apps/worker/src/swarm-deployment.service.ts`                                    | `createSwarmServicePlan()`, `swarmServiceName()`, service creation via CLI                                                | Never called from `job-runner.ts`. No `update`, `scale`, `rm`, rolling updates, multi-node orchestration |
| **Route sync to Caddy**           | `apps/api/src/modules/domain/route-sync.service.ts`                              | `routeSyncService`, `previewHostname()`, `routeOperationForRoute()`                                                       | Never imported by any route or service. No periodic reconciliation job                                   |
| **Project-scoped permissions**    | `apps/api/src/modules/auth/permissions.ts`, `packages/shared/src/permissions.ts` | `hasProjectPermission()`, `ProjectPermissionGrant` type, `PROJECT_PERMISSIONS` array, `ProjectPermission` table in schema | Not enforced in any route middleware. No UI for grants                                                   |
| **Image distribution strategy**   | `apps/api/src/modules/worker/image-distribution.ts`                              | `chooseImageDistribution()` returns `local`, `registry`, or `transfer` mode                                               | Never called. Transfer mode returns error state with no implementation                                   |
| **Image retention limit**         | `apps/api/src/modules/worker/image-distribution.ts`                              | `imageRetentionLimit()` pure function with tests                                                                          | Pure helper still unused; retention enforcement now runs through `logRetentionService` SQL selection     |
| **Service release log streaming** | `apps/web/src/lib/use-deployment-logs.ts`                                        | `useServiceReleaseLogs()` hook                                                                                            | ✅ Connected in `ProjectDetailPage` service release log viewer                                           |

---

## 3. API Endpoints with No UI

These endpoints exist in the API but have **no corresponding UI** in the web app.

| Endpoint                                                                        | Module      | Purpose                                                                     |
| ------------------------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------- |
| `GET/POST/PATCH/DELETE /api/backup-targets`                                     | backup      | ✅ Admin Settings > Backups tab manages backup targets                      |
| `PATCH /api/server-nodes/:id`                                                   | server-node | Update server node — UI only tests and deletes                              |
| `GET /api/users/:id`                                                            | user        | Get single user — UI fetches full list instead                              |
| `POST /api/projects/:id/webhooks/github`                                        | project     | GitHub webhook — called by GitHub, not UI (expected)                        |
| `GET /api/server-nodes/addserver.sh`                                            | server-node | Shell script download — terminal use (expected)                             |
| `POST /api/server-nodes/register`                                               | server-node | Worker self-registration — internal (expected)                              |
| All `/api/worker/*`                                                             | worker      | Worker-to-API communication — internal (expected)                           |
| `GET/POST/PATCH/DELETE /api/projects/:id/environments/:envId/routes`            | project     | ✅ Project detail routes panel lists, creates, and deletes routes           |
| `GET/POST/PATCH/DELETE /api/projects/:id/environments/:envId/resources`         | project     | ✅ Project detail resources panel lists, creates, and deletes resources     |
| `GET/POST/PATCH/DELETE /api/projects/:id/resources/:resourceId/backup-policies` | project     | ✅ Project detail resources panel creates policies and lists policies       |
| `POST /api/projects/:id/resources/:resourceId/backup-policies/:policyId/run`    | project     | ✅ Project detail resources panel exposes manual run                        |
| Release group promote/discard/cancel                                            | project     | ✅ Project detail release group panel exposes create/promote/discard/cancel |

---

## 4. UI Components Never Used

| Component          | File                               | Notes                                         |
| ------------------ | ---------------------------------- | --------------------------------------------- |
| `AuthShell`        | `components/layout/auth-shell.tsx` | Layout wrapper for auth pages, never imported |
| `Th` (TableHeader) | `components/ui/table-header.tsx`   | Table header component, never imported        |
| `CpuCard`          | `components/ui/cpu-card.tsx`       | CPU metric card, no data source               |

---

## 5. UI Sidebar Links with No Target Pages

| Link          | Path       | Status                        |
| ------------- | ---------- | ----------------------------- |
| Documentation | `/docs`    | ✅ Route and page implemented |
| Support       | `/support` | ✅ Route and page implemented |

---

## 6. Missing UI Features

These are documented in v1.0 spec (`docs/v1.0/06-ui-product-boundaries.md`) but have no UI implementation.

| Feature                                 | Spec Reference | Status                                                                                           |
| --------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------ |
| **Release group list page**             | `06 §7`        | ✅ Implemented inside project detail release group panel                                         |
| **Release group detail page**           | `06 §7`        | ✅ Implemented inside project detail release group panel                                         |
| **Partial promotion warning modal**     | `06 §8`        | ✅ Implemented with `acceptPartialPromotionWarning` submission                                   |
| **Service release table/logs view**     | `06 §9`        | ✅ Service release table and live log viewer implemented                                         |
| **Route management page**               | `06 §10`       | ✅ Implemented inside project detail routes panel                                                |
| **Resource/backup management page**     | `06 §11`       | ✅ Implemented inside project detail resources panel                                             |
| **Retention settings form**             | `06 §9`        | ✅ Environment form edits `logRetentionDays`, `releaseRetentionCount`, and `imageRetentionCount` |
| **Project-scoped permission grants UI** | `06`           | No UI — types and `hasProjectPermission()` exist                                                 |
| **Dashboard release group summary**     | `06 §5`        | Dashboard still shows legacy deployment metrics only                                             |
| **Backup target management**            | implied        | ✅ Admin Settings > Backups tab manages target CRUD                                              |
| **Email test send UI**                  | implied        | ✅ Settings email panel exposes test send                                                        |

---

## 7. Missing Backend Features

These are documented in v1.0 spec but not implemented.

| Feature                                          | Spec Reference          | Status                                                                                                          |
| ------------------------------------------------ | ----------------------- | --------------------------------------------------------------------------------------------------------------- |
| **Remote registry image deletion**               | `03 §11`                | Local worker Docker image pruning is implemented; deleting tags from remote registries is still not implemented |
| **Persistent nonce store**                       | `05 §2`                 | In-memory only; resets on worker restart. Problematic for horizontal scaling                                    |
| **Persistent job queue**                         | `07 §3`                 | No durable queue. API startup recovery for legacy deployments only. Fire-and-forget dispatch                    |
| **SQL migration system**                         | `07 §3`                 | Uses `ensureDatabaseSchema()` startup patching instead of proper migrations                                     |
| **Audit/event table**                            | `01 §9`, `03 §13`       | No dedicated audit log for promotions, cleanups, discards, permission changes                                   |
| **Route sync failure rollback/retry**            | `04 §4`                 | Caddy sync failure after DB promotion creates inconsistent state; no retry queue                                |
| **Worker capacity/concurrency scheduling**       | `05 §9`                 | Basic heartbeat only; no queue scheduling based on capacity                                                     |
| **Durable worker log buffer**                    | `05 §10`                | Worker logs callback failures but does not buffer/retry persistently                                            |
| **Webhook → release group creation**             | `04 §11`                | GitHub webhook still triggers legacy `Deployment`, not release group                                            |
| **nixpacks / buildpack build strategies**        | `04 §7`                 | Type values exist in schema, execution not implemented                                                          |
| **Release group email events**                   | `04 §13`                | Events for release created/healthy/partial/promoted/discarded/pruned not implemented                            |
| **Stuck job monitor**                            | `07`                    | No watchdog for jobs stuck in `running` state                                                                   |
| **Global default retention settings**            | `07 §8`                 | Only per-environment; no global settings fallback                                                               |
| **Route reconciliation job**                     | `07`                    | No periodic job to rebuild all Caddy configs from `Route` table                                                 |
| **Docker image transfer mode**                   | `image-distribution.ts` | `chooseImageDistribution()` returns `mode: "transfer"` but `docker save/load` or SSH transfer not implemented   |
| **`ServiceReleaseLogChunk` table**               | `03 §12`                | Recommended in spec but not created; logs stored as single text column                                          |
| **Marketplace resource dependency/health model** | `04 §12`                | No resource dependency on promotion, no health model for marketplace resources                                  |

---

## 8. Partially Implemented Features

These have some code but are incomplete.

| Feature                     | What Works                                                                                                                                        | What's Missing                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **Retention cleanup**       | `logRetentionService.start()` called on API boot; prunes service/legacy logs, old closed release groups, and stale local worker Docker image tags | Remote registry deletion, backup run retention, and durable cleanup audit records are not implemented |
| **Health checks**           | Worker performs HTTP/TCP health checks for service releases                                                                                       | Legacy git/compose deployments skip health checks; no UI to configure health check path per service   |
| **Cross-server deployment** | Build on server A, push to registry, pull on server B, run                                                                                        | No retry on failure. Transfer mode (no registry) returns error. No persistent queue                   |
| **Backup execution**        | Routes, policies, runs, and targets all exist                                                                                                     | Actual backup job execution (pg dump, S3 upload) not implemented — `BackupRun` is metadata only       |
| **Docker Swarm**            | `createSwarmServicePlan()` generates correct CLI commands                                                                                         | Never called from job runner. No update/scale/rm. No multi-node orchestration                         |
| **Email notifications**     | 12 event types defined, dispatcher exists                                                                                                         | Release group events (created/promoted/discarded) not implemented                                     |

---

## 9. v1.0 Implementation Phase Status

| Phase                                         | Goal                                              | Status                                                                                               |
| --------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **Phase 1**: Stabilize Contracts              | Types, validation, repository methods             | ✅ Done                                                                                              |
| **Phase 2**: Environment & Service Management | CRUD routes for environments/services             | ✅ Done                                                                                              |
| **Phase 3**: Release Group Creation           | Create/dispatch release groups                    | ✅ Done                                                                                              |
| **Phase 4**: Service Release Worker Path      | Worker executes service releases                  | ✅ Done                                                                                              |
| **Phase 5**: Promotion & Routes               | Promote, route, Caddy sync                        | ✅ Done                                                                                              |
| **Phase 6**: UI Release Experience            | Release group pages, warning modal, resource UI   | 🔶 Mostly done — project-scoped grants and dashboard summary remain                                  |
| **Phase 7**: Retention & Cleanup              | Log/release/image cleanup, job queue              | 🔶 Log/release/local image cleanup done; persistent queue, registry pruning, backup retention remain |
| **Phase 8**: Legacy Migration                 | Release groups primary model, webhooks, migration | ❌ Not started                                                                                       |

---

## Summary

**Backend:** Phases 1-5 complete. All core API routes, worker execution, promotion logic, route CRUD, marketplace resources, backup targets/policies, log retention, release retention, and local worker image pruning are implemented. Remaining backend gaps include persistent queueing, migration files, audit/activity records, route reconciliation, remote registry image deletion, and swarm orchestration.

**Frontend:** Phase 6 release UI is largely present in project detail: release groups, promotion warning, service release logs, route management, resources, backup policies, retention settings, backup targets, and email test send. Remaining UI gaps are project-scoped permission grants and dashboard release group summary.

**Dead code:** Several exports/components remain unused, but `useServiceReleaseLogs()` and `Th` are now used in production UI.

**Next priority:** finish project-scoped permission enforcement/UI, route reconciliation, persistent queueing, and remote registry image deletion to tighten the remaining v1.0 operational gaps.
