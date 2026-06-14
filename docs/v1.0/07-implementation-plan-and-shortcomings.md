# Implementation Plan And Shortcomings

## 1. Purpose

This document lists the shortcomings in the current codebase against the v1.0 architecture and proposes an implementation order. It is written as an execution map for future development.

## 2. What Is Already Done

The project already has meaningful v1.0 groundwork.

### Monorepo And Boundaries

Done:

- pnpm workspace.
- Separate web, API, worker, connector, shared, marketplace packages.
- Layer boundary check script.
- Shared contracts for deployments, domains, permissions, marketplace, server nodes.

Remaining:

- Keep new release-group work inside API/project and worker modules.
- Avoid importing app internals across layers.

### Authentication And Permissions

Done:

- Root setup.
- Login/logout.
- Password change with session rotation.
- Session list/revoke.
- HttpOnly cookie sessions.
- Global permissions.
- Admin bypass.
- Project permission types.

Remaining:

- Consistent project-scoped permission enforcement.
- UI for project-specific grants.
- Audit logs for sensitive actions.

### Server Nodes And Worker Trust

Done:

- Server node registration.
- Per-node worker signing secret.
- Per-node worker API token.
- Worker heartbeat.
- API-to-worker HMAC signing.
- Worker-to-API bearer auth.
- HTTPS/private host worker URL guard.

Remaining:

- Persistent nonce store for horizontally scaled workers.
- Worker capacity and queue scheduling.
- Service-release callback routes.

### Legacy Deployments

Done:

- Project create triggers deployment.
- Manual redeploy.
- Rollback.
- Cancel.
- Cross-server build/deploy with registry requirement.
- Compose project deployment.
- Deployment log streaming.
- Caddy reverse proxy on running deployment.

Remaining:

- Release group creation.
- Service release execution.
- Candidate preview routing.
- Promotion.
- Retention cleanup.

### v1.0 Schema

Done:

- `ProjectEnvironment`.
- `ProjectService`.
- `ReleaseGroup`.
- `ServiceRelease`.
- `Route`.
- `MarketplaceResource`.
- `BackupTarget`.
- `BackupPolicy`.
- `BackupRun`.
- `ProjectPermission`.

Remaining:

- Repository/controller/service coverage for these tables.
- Public routes.
- UI flows.
- Cleanup jobs.

### Promotion Logic

Done:

- Pure status evaluation and promotion decision functions.
- Manual warning policy represented in code.
- `manualPromotionWarningAcceptedAt` field.

Remaining:

- Promotion endpoint.
- Route update transaction.
- Warning acceptance persistence from API request.
- UI warning modal.
- Audit/event record.

### Retention Groundwork

Done:

- `ProjectEnvironment.logRetentionDays`.
- `releaseRetentionCount`.
- `imageRetentionCount`.
- Defaults.

Remaining:

- Update routes.
- Cleanup worker/job.
- Log chunk table or external storage.
- UI for editing and displaying pruning state.

## 3. Shortcomings By Area

### Product Model

Shortcomings:

- Current UI and API are still centered on legacy `Deployment`.
- v1.0 release group model is partially present but not user-facing.
- There is no explicit route ownership model in UI.
- Marketplace resources and backups have schema but little runtime behavior.

Risk:

- Product can feel inconsistent if old deployments and new release groups both appear without a clear migration story.

Recommendation:

- Keep legacy deployment routes stable.
- Add release groups as the new detail model.
- For single-service projects, create release groups behind the scenes and later show both compatibility data and release data.

### API

Shortcomings:

- No release group routes.
- No service release routes.
- No environment mutation routes.
- No service mutation routes.
- No route mutation routes.
- No marketplace resource routes.
- No backup routes.
- No project-scoped permission middleware.
- No audit/event table.

Recommendation:

- Add one module at a time under `apps/api/src/modules/project`.
- Keep release-group code close to project until it grows enough for a dedicated module.
- Add repository tests first for complex SQL and status transitions.

### Worker

Shortcomings:

- Service release manifest not implemented.
- Worker callback routes target `Deployment`.
- No first-class health check status in release flow.
- No durable queue.
- No durable log buffer.
- Cleanup is project scoped.

Recommendation:

- Add service release worker API alongside legacy job API.
- Reuse Docker deployment primitives.
- Introduce service-release labels.
- Keep old deployment worker path until UI migrates.

### Data

Shortcomings:

- Startup schema patching is not a formal migration system.
- Statuses for v1.0 release/service/resource/backup are plain text.
- Logs as large text columns will not scale.
- Retention settings are not enforced.
- JSON stored as text requires disciplined validation.

Recommendation:

- Introduce SQL migration files before v1.0 release.
- Add log chunk table.
- Add audit/activity table.
- Add indexes for release group listing, service release status queries, and log retention cleanup.

### UI

Shortcomings:

- No release group UI.
- No partial promotion warning UI.
- No service release logs UI.
- No retention edit UI.
- No backup/resource UI.
- No project route UI.

Recommendation:

- Extend project detail with environment tabs first.
- Add release group list/detail.
- Add service release table and logs.
- Add warning modal.
- Add retention settings in environment settings.

### Operations

Shortcomings:

- No persistent queue.
- No retention cleanup scheduler.
- No route reconciliation job.
- No stuck job monitor.
- No disk usage guard.

Recommendation:

- Start with API startup recovery and a periodic in-process cleanup loop.
- Later move to explicit job runner/queue.

## 4. Implementation Phases

### Phase 1: Stabilize Contracts

Goal:

- Make v1.0 types and routes explicit without breaking legacy deployments.

Tasks:

- Add shared release group and service release response types if web needs them.
- Add API validation schemas for environment/service/release routes.
- Add repository methods for:
  - Environments create/update/delete.
  - Services create/update/delete.
  - Release groups create/find/list/update.
  - Service releases create/find/list/update/log append.
  - Routes create/update/list.
- Add tests for `release-promotion.ts` if not complete for all edge cases.

Acceptance:

- Existing tests pass.
- Legacy deployment routes continue working.
- Read routes can return release group data if seeded.

### Phase 2: Environment And Service Management

Goal:

- Expose the project architecture tables.

Routes:

- `POST /api/projects/:projectId/environments`
- `PATCH /api/projects/:projectId/environments/:environmentId`
- `DELETE /api/projects/:projectId/environments/:environmentId`
- `POST /api/projects/:projectId/services`
- `PATCH /api/projects/:projectId/services/:serviceId`
- `DELETE /api/projects/:projectId/services/:serviceId`

Rules:

- Cannot delete default production environment.
- Cannot delete service used by active release route without explicit migration/delete confirmation.
- `logRetentionDays`, `releaseRetentionCount`, and `imageRetentionCount` must be bounded.

Tests:

- Validation tests.
- Permission tests.
- Repository uniqueness tests.
- Production environment protection tests.

### Phase 3: Release Group Creation

Goal:

- Create release groups and service releases without promoting traffic yet.

Routes:

- `POST /api/projects/:projectId/environments/:environmentId/release-groups`
- `GET /api/projects/:projectId/environments/:environmentId/release-groups`
- `GET /api/projects/:projectId/environments/:environmentId/release-groups/:releaseGroupId`

API service:

- Validate service selection.
- Capture environment snapshot.
- Resolve placement.
- Create rows transactionally.
- Dispatch service release jobs.

Tests:

- Creates one service release per selected service.
- Rejects services outside project.
- Rejects environment outside project.
- Captures snapshot.
- Handles worker dispatch failure.

### Phase 4: Service Release Worker Path

Goal:

- Workers can execute service releases.

API worker routes:

- `GET /api/worker/service-releases/:serviceReleaseId`
- `GET /api/worker/service-releases/:serviceReleaseId/cancellation`
- `POST /api/worker/service-releases/:serviceReleaseId/status`
- `POST /api/worker/service-releases/:serviceReleaseId/logs`

Worker direct command:

- Reuse `POST /jobs/run` with service release job id, or add `POST /service-releases/run`.

Worker changes:

- Fetch service release manifest.
- Run build/deploy/health.
- Report `build_failed`, `failed`, `healthy`, `running`, `stopped`.
- Apply labels for project/environment/release/service.

Tests:

- Worker cannot fetch unassigned manifest.
- Failed build keeps logs and error.
- Health failure marks service release failed.
- Release group status recomputes after callback.

### Phase 5: Promotion And Routes

Goal:

- Promote release groups and route traffic.

Routes:

- `POST /api/projects/:projectId/environments/:environmentId/release-groups/:releaseGroupId/promote`
- `POST /api/projects/:projectId/environments/:environmentId/release-groups/:releaseGroupId/discard`
- Route CRUD routes.

API service:

- Use `decidePromotion()`.
- Require warning acceptance for failed required services.
- Record `manualPromotionWarningAcceptedAt`.
- Update route targets.
- Mark previous active group superseded.
- Sync Caddy.

Tests:

- Healthy release promotes without warning.
- Failed required service blocks without warning.
- Failed required service promotes with warning accepted.
- Pending required service cannot promote.
- Warning acceptance timestamp is stored.
- Previous active release is superseded.

### Phase 6: UI Release Experience

Goal:

- Users can see and operate release groups.

UI:

- Project environment tabs.
- Release group list.
- Release group detail.
- Service release rows.
- Logs by service release.
- Promote/discard/cancel/retry actions.
- Partial promotion warning modal.
- Retention settings form.

Tests:

- Component/unit tests where available.
- Browser smoke testing for create release and warning modal.
- API error handling for stale promotion state.

### Phase 7: Retention And Cleanup

Goal:

- Enforce retention settings.

Data:

- Add log chunk table or external log storage metadata.
- Add `logsPrunedAt` or equivalent metadata.

Jobs:

- Log cleanup by `logRetentionDays`.
- Release cleanup by `releaseRetentionCount`.
- Image cleanup by `imageRetentionCount`.
- Backup cleanup by backup policy retention.

Rules:

- Do not delete active release group.
- Do not delete currently running candidate release group.
- Failed service release metadata remains until release retention removes it.
- Cleanup logs results.

Tests:

- Keeps active release logs.
- Prunes old inactive logs.
- Keeps failed release metadata after log prune.
- Does not delete images referenced by active release.

### Phase 8: Migration From Legacy Deployment

Goal:

- Make release groups the primary model.

Options:

1. Keep legacy `Deployment` as separate old history.
2. Backfill release groups from deployments for single-service projects.
3. Create compatibility API that maps latest active release group to legacy deployment summary.

Recommended:

- Keep legacy history read-only.
- New deployments use release groups.
- UI labels old history as legacy deployments.
- Remove automatic legacy deployment creation only after release groups are feature complete.

## 5. Boundaries For New Code

### API

Add:

- `project-release.routes.ts` or extend `project.routes.ts` carefully.
- `project-release.controller.ts`.
- `project-release.service.ts`.
- `project-release.repository.ts`.
- `project-release.validation.ts`.

Keep:

- SQL in repository.
- Business rules in service.
- HTTP mapping in controller.
- Pure promotion decisions in `release-promotion.ts`.

### Worker

Add:

- Service release manifest type.
- Service release runner.
- Status mapping for `build_failed`, `health_checking`, `healthy`.

Keep:

- Signature verification in `security.ts`.
- API client calls through `api-client.ts`.
- Docker operations in deployment services.

### Web

Add:

- Release group API functions.
- Project detail release sections.
- Warning modal.
- Service release logs hook.

Keep:

- API as source of truth.
- No direct worker calls.
- No client-only promotion decisions.

## 6. Testing Strategy

### Unit Tests

High value:

- Promotion decisions.
- Environment retention validation.
- Service release status evaluation.
- Route target resolution.
- Worker signature verification.
- Permission logic.

### Repository Tests

High value:

- Release group create/list.
- Service release unique constraint.
- Log append and prune.
- Route unique hostname.
- Retention cleanup selection.

### Controller Tests

High value:

- Promotion requires warning.
- Project/environment mismatch returns 404/400.
- Permission denied returns 403.
- Worker unassigned callback returns 403.

### Worker Tests

High value:

- Build failure maps to `build_failed`.
- Deploy failure maps to `failed`.
- Health failure maps to `failed`.
- Cancellation maps to `stopped`.
- Logs are sent before final failure status where possible.

### End-To-End Smoke Tests

High value:

- Create project.
- Create release group.
- One service succeeds, one fails.
- Promotion is blocked without warning.
- Promotion succeeds with warning.
- Failed service logs remain visible.
- Retention cleanup prunes old logs but keeps metadata.

## 7. Open Design Questions

These should be resolved before v1.0 implementation is finalized.

1. Should release group promotion be automatic by default for production, or should production require manual approval?
2. Should partial promotion be allowed only for admin users, or any user with `projects:deploy`?
3. Should warning acceptance require typing the environment name or a checkbox/button confirmation?
4. Should failed runtimes remain running for inspection, or only failed metadata/logs remain while runtime is stopped on discard?
5. Should logs be stored in Postgres chunks, files, or object storage?
6. Should retention be environment-specific only, or also have global defaults in settings?
7. Should route sync failure roll back DB promotion or create a "promotion pending route sync" state?
8. Should service retry create a new `ServiceRelease` row or update the failed one with an attempt count?
9. Should backup resources be deployed by the same worker job system or a separate backup worker?

## 8. Recommended Answers For Current Mindset

Based on the current product direction:

- Production can auto-promote only fully healthy releases. Partial release promotion must be manual with warning.
- Any user with `projects:deploy` can promote, but accepting a warning should be audited.
- Warning acceptance should be an explicit danger action and API boolean, not only a checkbox stored in UI state.
- Failed service releases should remain visible for debugging. Runtime cleanup can happen on discard/retention, not instantly on failure.
- Logs should move to chunked Postgres first for simplicity, with future object storage support.
- Keep retention environment-specific, with global defaults later.
- Route sync failure should not pretend promotion succeeded completely. Add a route-sync retry/reconciliation state.
- Service retry should create a new attempt record eventually. If keeping one row for v1.0, do not erase old logs.
- Backup jobs can use the worker system but should have separate manifests/statuses from deployment jobs.

## 9. Definition Of Done For v1.0 Release Groups

v1.0 release groups are "done" when:

- User can create a release group for an environment.
- API creates service releases for services.
- Worker executes service releases.
- Service logs stream to UI.
- Release group status reflects service statuses.
- Healthy required services promote automatically or via explicit promote action according to environment policy.
- Partial failed release can be manually promoted only after warning acceptance.
- Warning acceptance is persisted.
- Failed service releases remain visible with logs/errors.
- Environment log retention can be configured.
- Retention cleanup prunes old logs.
- Routes point to promoted service releases.
- Caddy sync can be retried/reconciled.
- Legacy deployment path still works during migration.

