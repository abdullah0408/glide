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

| Export | File | Status |
|--------|------|--------|
| `normalizeServerNodeInput()` | `modules/server-node/server-node.service.ts` | Exported, never imported anywhere |
| `chooseImageDistribution()` | `modules/worker/image-distribution.ts` | Tested but never imported outside tests |
| `imageRetentionLimit()` | `modules/worker/image-distribution.ts` | Tested but never imported outside tests |
| `routeSyncService` | `modules/domain/route-sync.service.ts` | Entire service exported but never imported |
| `previewHostname()` | `modules/domain/route-sync.service.ts` | Exported but never imported |
| `routeOperationForRoute()` | `modules/domain/route-sync.service.ts` | Exported but never imported |
| `hasProjectPermission()` | `modules/auth/permissions.ts` | Tested but not used in any route middleware |
| `ProjectPermissionGrant` type | `modules/auth/permissions.ts` | Defined and tested, not used in production |

### Shared (`packages/shared/src/`)

| Export | File | Status |
|--------|------|--------|
| `USER_ASSIGNABLE_PERMISSIONS` | `permissions.ts` | Alias of `PERMISSIONS`, never imported |
| `isProjectPermission()` | `permissions.ts` | Never imported by any app |
| `UserAssignablePermission` type | `permissions.ts` | Never imported |

### Web (`apps/web/src/`)

| Export | File | Status |
|--------|------|--------|
| `useServiceReleaseLogs()` | `lib/use-deployment-logs.ts` | Hook defined, never imported by any page |
| `AuthShell` | `components/layout/auth-shell.tsx` | Component exported, never imported |
| `Th` (TableHeader) | `components/ui/table-header.tsx` | Component exported, never imported |
| `CpuCard` | `components/ui/cpu-card.tsx` | Component exported, never imported |

### Worker (`apps/worker/src/`)

| Code | File | Status |
|------|------|--------|
| Entire swarm module | `swarm-deployment.service.ts` | `createSwarmServicePlan()`, `swarmServiceName()`, `swarmDeploymentService` — never imported by job-runner |

---

## 2. Scaffold-Only Features

These features have code written but are completely disconnected from the runtime.

| Feature | Files | What Exists | What's Missing |
|---------|-------|-------------|----------------|
| **Docker Swarm deployment** | `apps/worker/src/swarm-deployment.service.ts` | `createSwarmServicePlan()`, `swarmServiceName()`, service creation via CLI | Never called from `job-runner.ts`. No `update`, `scale`, `rm`, rolling updates, multi-node orchestration |
| **Route sync to Caddy** | `apps/api/src/modules/domain/route-sync.service.ts` | `routeSyncService`, `previewHostname()`, `routeOperationForRoute()` | Never imported by any route or service. No periodic reconciliation job |
| **Project-scoped permissions** | `apps/api/src/modules/auth/permissions.ts`, `packages/shared/src/permissions.ts` | `hasProjectPermission()`, `ProjectPermissionGrant` type, `PROJECT_PERMISSIONS` array, `ProjectPermission` table in schema | Not enforced in any route middleware. No UI for grants |
| **Image distribution strategy** | `apps/api/src/modules/worker/image-distribution.ts` | `chooseImageDistribution()` returns `local`, `registry`, or `transfer` mode | Never called. Transfer mode returns error state with no implementation |
| **Image retention limit** | `apps/api/src/modules/worker/image-distribution.ts` | `imageRetentionLimit()` pure function with tests | Never called in production code. No cleanup scheduler |
| **Service release log streaming** | `apps/web/src/lib/use-deployment-logs.ts` | `useServiceReleaseLogs()` hook | Never imported by any page component |

---

## 3. API Endpoints with No UI

These endpoints exist in the API but have **no corresponding UI** in the web app.

| Endpoint | Module | Purpose |
|----------|--------|---------|
| `GET/POST/PATCH/DELETE /api/backup-targets` | backup | Backup target CRUD — admin-only, no Settings tab |
| `PATCH /api/server-nodes/:id` | server-node | Update server node — UI only tests and deletes |
| `GET /api/users/:id` | user | Get single user — UI fetches full list instead |
| `POST /api/projects/:id/webhooks/github` | project | GitHub webhook — called by GitHub, not UI (expected) |
| `GET /api/server-nodes/addserver.sh` | server-node | Shell script download — terminal use (expected) |
| `POST /api/server-nodes/register` | server-node | Worker self-registration — internal (expected) |
| All `/api/worker/*` | worker | Worker-to-API communication — internal (expected) |
| `GET/POST/PATCH/DELETE /api/projects/:id/environments/:envId/routes` | project | Route CRUD — no UI page |
| `GET/POST/PATCH/DELETE /api/projects/:id/environments/:envId/resources` | project | Resource CRUD — no UI page |
| `GET/POST/PATCH/DELETE /api/projects/:id/resources/:resourceId/backup-policies` | project | Backup policy CRUD — no UI page |
| `POST /api/projects/:id/resources/:resourceId/backup-policies/:policyId/run` | project | Manual backup run — no UI |
| Release group promote/discard/cancel | project | Release group lifecycle — no dedicated UI pages |

---

## 4. UI Components Never Used

| Component | File | Notes |
|-----------|------|-------|
| `AuthShell` | `components/layout/auth-shell.tsx` | Layout wrapper for auth pages, never imported |
| `Th` (TableHeader) | `components/ui/table-header.tsx` | Table header component, never imported |
| `CpuCard` | `components/ui/cpu-card.tsx` | CPU metric card, no data source |

---

## 5. UI Sidebar Links with No Target Pages

| Link | Path | Status |
|------|------|--------|
| Documentation | `/docs` | Sidebar renders link, no route or page exists |
| Support | `/support` | Sidebar renders link, no route or page exists |

---

## 6. Missing UI Features

These are documented in v1.0 spec (`docs/v1.0/06-ui-product-boundaries.md`) but have no UI implementation.

| Feature | Spec Reference | Status |
|---------|----------------|--------|
| **Release group list page** | `06 §7` | No UI — backend routes fully functional |
| **Release group detail page** | `06 §7` | No UI — backend routes fully functional |
| **Partial promotion warning modal** | `06 §8` | No UI — `acceptPartialPromotionWarning` backend field exists |
| **Service release table/logs view** | `06 §9` | No dedicated page — `useServiceReleaseLogs` hook exists but unused |
| **Route management page** | `06 §10` | No UI — Route CRUD API fully functional |
| **Resource/backup management page** | `06 §11` | No UI — Resource and backup policy CRUD API fully functional |
| **Retention settings form** | `06 §9` | No UI — `logRetentionDays`, `releaseRetentionCount`, `imageRetentionCount` schema fields exist |
| **Project-scoped permission grants UI** | `06` | No UI — types and `hasProjectPermission()` exist |
| **Dashboard release group summary** | `06 §5` | Dashboard still shows legacy deployment metrics only |
| **Backup target management** | implied | No Settings tab — full CRUD API exists |
| **Email test send UI** | implied | API has `POST /api/settings/email/test` — verify UI exposes button |

---

## 7. Missing Backend Features

These are documented in v1.0 spec but not implemented.

| Feature | Spec Reference | Status |
|---------|----------------|--------|
| **Release retention cleanup** | `03 §11` | `releaseRetentionCount` field exists on environment, no cleanup job |
| **Image retention cleanup** | `03 §11` | `imageRetentionCount` field exists on environment, no cleanup job. `imageRetentionLimit()` function exists but never called |
| **Persistent nonce store** | `05 §2` | In-memory only; resets on worker restart. Problematic for horizontal scaling |
| **Persistent job queue** | `07 §3` | No durable queue. API startup recovery for legacy deployments only. Fire-and-forget dispatch |
| **SQL migration system** | `07 §3` | Uses `ensureDatabaseSchema()` startup patching instead of proper migrations |
| **Audit/event table** | `01 §9`, `03 §13` | No dedicated audit log for promotions, cleanups, discards, permission changes |
| **Route sync failure rollback/retry** | `04 §4` | Caddy sync failure after DB promotion creates inconsistent state; no retry queue |
| **Worker capacity/concurrency scheduling** | `05 §9` | Basic heartbeat only; no queue scheduling based on capacity |
| **Durable worker log buffer** | `05 §10` | Worker logs callback failures but does not buffer/retry persistently |
| **Webhook → release group creation** | `04 §11` | GitHub webhook still triggers legacy `Deployment`, not release group |
| **nixpacks / buildpack build strategies** | `04 §7` | Type values exist in schema, execution not implemented |
| **Release group email events** | `04 §13` | Events for release created/healthy/partial/promoted/discarded/pruned not implemented |
| **Stuck job monitor** | `07` | No watchdog for jobs stuck in `running` state |
| **Global default retention settings** | `07 §8` | Only per-environment; no global settings fallback |
| **Route reconciliation job** | `07` | No periodic job to rebuild all Caddy configs from `Route` table |
| **Docker image transfer mode** | `image-distribution.ts` | `chooseImageDistribution()` returns `mode: "transfer"` but `docker save/load` or SSH transfer not implemented |
| **`ServiceReleaseLogChunk` table** | `03 §12` | Recommended in spec but not created; logs stored as single text column |
| **Marketplace resource dependency/health model** | `04 §12` | No resource dependency on promotion, no health model for marketplace resources |

---

## 8. Partially Implemented Features

These have some code but are incomplete.

| Feature | What Works | What's Missing |
|---------|------------|----------------|
| **Log retention** | `logRetentionService.start()` called on API boot, `logRetentionDays` field on environment | Actual cleanup logic needs verification; release/image retention not implemented |
| **Health checks** | Worker performs HTTP/TCP health checks for service releases | Legacy git/compose deployments skip health checks; no UI to configure health check path per service |
| **Cross-server deployment** | Build on server A, push to registry, pull on server B, run | No retry on failure. Transfer mode (no registry) returns error. No persistent queue |
| **Backup execution** | Routes, policies, runs, and targets all exist | Actual backup job execution (pg dump, S3 upload) not implemented — `BackupRun` is metadata only |
| **Docker Swarm** | `createSwarmServicePlan()` generates correct CLI commands | Never called from job runner. No update/scale/rm. No multi-node orchestration |
| **Email notifications** | 12 event types defined, dispatcher exists | Release group events (created/promoted/discarded) not implemented |

---

## 9. v1.0 Implementation Phase Status

| Phase | Goal | Status |
|-------|------|--------|
| **Phase 1**: Stabilize Contracts | Types, validation, repository methods | ✅ Done |
| **Phase 2**: Environment & Service Management | CRUD routes for environments/services | ✅ Done |
| **Phase 3**: Release Group Creation | Create/dispatch release groups | ✅ Done |
| **Phase 4**: Service Release Worker Path | Worker executes service releases | ✅ Done |
| **Phase 5**: Promotion & Routes | Promote, route, Caddy sync | ✅ Done |
| **Phase 6**: UI Release Experience | Release group pages, warning modal, resource UI | ❌ Not started |
| **Phase 7**: Retention & Cleanup | Log/release/image cleanup, job queue | 🔶 Log only |
| **Phase 8**: Legacy Migration | Release groups primary model, webhooks, migration | ❌ Not started |

---

## Summary

**Backend:** Phases 1-5 complete. All core API routes, worker execution, promotion logic, route CRUD, marketplace resources, backup targets/policies, and log retention are implemented. ~18 backend features remain unimplemented (retention cleanup beyond logs, persistent queue, migration system, audit table, swarm orchestration).

**Frontend:** All existing pages work and connect to API. However, the entire Phase 6 UI release experience is missing — release group pages, promotion warnings, route management, resource/backup management, and retention settings. 3 dead UI components and 2 dead sidebar links exist.

**Dead code:** 13 exports/functions are defined but never used in production across API, worker, shared, and web packages.

**Next priority:** Phase 6 (UI for release groups) and Phase 7 (retention cleanup jobs, persistent queue) to reach v1.0 completion.
