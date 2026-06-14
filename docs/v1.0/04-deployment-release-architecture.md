# Deployment And Release Architecture

## 1. Purpose

This document defines how Glide should build, deploy, evaluate, promote, roll back, cancel, and retain releases in v1.0. It includes the current legacy deployment path and the target release-group path.

## 2. Current Legacy Deployment Model

Current primary objects:

- `Project`
- `Deployment`
- `ServerNode`
- `Domain`

Current flow:

1. User creates a project or triggers redeploy.
2. API creates a `Deployment` with status `queued`.
3. API resolves build/deploy placement from request, project defaults, or global settings.
4. API sends signed `POST /jobs/run` to the selected worker.
5. Worker fetches manifest from `GET /api/worker/jobs/:jobId`.
6. Worker clones, builds, packages, deploys, and reports logs/status.
7. API updates `Deployment`.
8. API applies Caddy reverse proxy when deployment is running.
9. UI shows latest deployment and logs.

Status flow:

```txt
queued -> cloning -> building -> deploying -> running
queued -> cloning/building/deploying -> failed
queued/cloning/building/deploying -> stopped
```

Current strengths:

- Simple mental model.
- Works for single service git projects and compose projects.
- Supports cross-server build/deploy through registry image push/pull.
- Supports cancellation polling.
- Supports rollback to latest running deployment commit.

Current shortcomings:

- One deployment row represents the whole app, so multi-service partial success is hard to express.
- Logs are one text field.
- Promotion is implicit when a deployment becomes running.
- There is no candidate release stage separate from active traffic.
- Rollback is legacy deployment based, not release-group based.
- Retention settings exist on environment but are not applied to legacy deployment logs.

## 3. Target v1.0 Release Model

Primary objects:

- `Project`
- `ProjectEnvironment`
- `ProjectService`
- `ReleaseGroup`
- `ServiceRelease`
- `Route`
- `MarketplaceResource`
- `ServerNode`

Core rule:

- A release group is a candidate for one project environment.
- A service release is one service's build/deploy result inside the group.
- Promotion updates environment routes to point at the promoted service releases.

## 4. Release Group Lifecycle

### Create

Input:

- Project id.
- Environment id.
- Selected services.
- Commit selection per service.
- Optional server placement overrides.
- Triggering user id.

API work:

1. Load project, environment, services, settings, and server nodes.
2. Validate permissions.
3. Validate selected services belong to project.
4. Validate environment belongs to project.
5. Capture environment snapshot.
6. Create `ReleaseGroup` with status `queued`.
7. Create one `ServiceRelease` per selected service with status `queued`.
8. Dispatch service release jobs to workers.

Environment snapshot should include:

- Environment variables.
- Project-level variables that still apply.
- Marketplace resource connection info that can be safely referenced.
- Service definitions.
- Build/deploy server selection.
- Registry settings reference, not raw password in snapshot returned to UI.

### Build And Deploy

Each service release moves independently:

```txt
queued -> building -> deploying -> health_checking -> healthy
queued -> building -> build_failed
queued -> building/deploying/health_checking -> failed
queued/building/deploying/health_checking -> stopped
```

Worker responsibilities:

- Build image or compose service.
- Push/pull image when cross-server.
- Start runtime service/container.
- Run health check if configured.
- Stream logs.
- Report status.

API responsibilities:

- Validate worker assignment.
- Store logs and status.
- Recompute release group state.
- Dispatch deploy phase when build phase completes on a different node.
- Never let worker promote traffic directly.

### Evaluate

After every service release update, API evaluates the release group.

Healthy statuses:

- `healthy`
- `running`

Failed statuses:

- `build_failed`
- `failed`
- `stopped`

Pending statuses:

- `queued`
- `building`
- `deploying`
- `health_checking`

Evaluation rules:

- No service releases: `queued`.
- All services healthy/running: `healthy`.
- All services failed/stopped/build_failed: `failed`.
- Some failed and some not failed: `partial_failed`.
- Some healthy and some pending: `partially_healthy`.
- Any building and no failure: `building`.
- Any deploying or health checking and no failure: `deploying`.
- Otherwise: `queued`.

Current code:

- `evaluateReleaseGroupStatus()` already implements most of this logic.

### Promote

Automatic promotion:

- Allowed only when all required services are healthy/running.
- Should normally happen when release group becomes `healthy`, unless environment is configured for manual approval in a future setting.

Manual promotion:

- Allowed for partial release groups only with explicit warning acceptance.
- API records `manualPromotionWarningAcceptedAt`.
- API should record `triggeredByUserId` or a separate promotion actor field/event.

Promotion decision:

```txt
if no services:
  reject no_services

if any required service failed:
  if warning was not accepted:
    reject required_services_failed
  else:
    allow with warning

if any required service is not healthy:
  reject required_services_pending

otherwise:
  allow
```

Warning text:

```txt
This release has failed required services. Promoting it may break traffic.
```

Current code:

- `decidePromotion()` implements this policy.

API promotion steps:

1. Load release group with service releases and service definitions.
2. Validate release group belongs to project/environment.
3. Validate user has deploy permission.
4. Run promotion decision.
5. If warning is required, require request body `acceptPartialPromotionWarning: true`.
6. In a transaction, write warning accepted timestamp when applicable.
7. Update routes to target promoted service releases.
8. Set release group `status='active'` and `activatedAt=now`.
9. Mark previous active release group for same environment as `superseded`.
10. Sync Caddy from route table.
11. Emit email/activity event.

Atomicity rule:

- Database changes should be transactional.
- Caddy sync is external and can fail. If it fails after DB commit, API must surface route sync failure and enqueue/allow retry. v1.0 should include route reconciliation.

### Discard

Purpose:

- Let the user discard a candidate release group that should not become active.

Rules:

- Cannot discard current active release.
- Discarding does not immediately delete logs.
- Discarded release group is eligible for release retention cleanup.

### Supersede

Purpose:

- Mark old active release group after a new group becomes active.

Rules:

- Superseded service releases may keep running briefly for rollback or graceful drain.
- v1.0 needs a configurable drain/cleanup policy.

### Rollback

Target v1.0 rollback:

- Promote a previous healthy/superseded release group.
- Or create a new release group using commits/images from a previous active release.

Recommended first version:

1. User selects previous release group.
2. API verifies all required service releases have image/runtime metadata.
3. API creates a new release group with source references.
4. API deploys those artifacts without rebuilding when possible.
5. Promotion uses the same promotion rules.

Do not mutate old release group back to `active` without a new audit trail. A new release group preserves history.

## 5. Service Release Failure Policy

Decision:

- Keep failed service releases for logs and debugging.

Rules:

- Worker reports failure.
- API sets `status='build_failed'` or `status='failed'`.
- API stores `error`.
- API appends final failure log chunk.
- API recomputes release group status.
- API does not delete the service release.
- API does not silently stop all other service releases.
- UI keeps failed service visible.
- Logs remain until `logRetentionDays` cleanup.

When can resources be cleaned?

- If build failed before runtime existed: cleanup temporary build containers/volumes after log capture.
- If runtime started but health failed: keep runtime metadata and logs. A future cleanup can stop it when release is discarded or retention applies.
- If user explicitly discards release: stop candidate runtimes according to cleanup policy.
- If release is superseded: stop old runtime after drain period or according to retention policy.

Why this matters:

- Operators need failure logs and runtime state to debug.
- Auto-stopping failed services can hide the real issue.
- Partial release groups need visible per-service failure context before manual promotion.

## 6. Log Retention In Release Flow

Decision:

- Logs have retention settings.

Write path:

1. Worker streams chunks.
2. API authenticates worker and validates assignment.
3. API stores chunk against service release.
4. API publishes chunk to WebSocket subscribers.

Read path:

1. User opens release group or logs view.
2. API checks permission.
3. API returns logs if retained.
4. If pruned, API returns metadata that logs were pruned by retention.

Retention path:

1. Scheduled cleanup finds environments.
2. For each environment, compute cutoff from `logRetentionDays`.
3. Delete/archive old log chunks.
4. Keep service release metadata.
5. Record cleanup result.

Recommended v1.0 addition:

- Add `logsPrunedAt` to `ServiceRelease` or a separate log metadata table.

## 7. Build Strategies

Current project service build strategies:

- `auto`
- `dockerfile`
- `compose-service`
- `nixpacks`
- `buildpack`

### `auto`

Expected behavior:

- Detect lockfile/package manager.
- Run install/build/start commands.
- Package runtime image if needed.

Current legacy behavior:

- Git deployment service clones repo, installs based on lockfile, runs build command, starts container.

### `dockerfile`

Expected behavior:

- Build Dockerfile with context root.
- Use configured Dockerfile path.
- Push image if deploy server differs.

Missing:

- Full v1.0 Dockerfile service-release route/manifest path.

### `compose-service`

Expected behavior:

- Import one app service from compose file.
- Reject database-like services into marketplace resources.

Current support:

- Compose project deployment exists.
- `classifyComposeService()` can identify database-looking services.

### `nixpacks` And `buildpack`

Expected behavior:

- Future build engines.

Current support:

- Type values exist.
- Execution not implemented.

## 8. Server Placement

Current placement rules:

- Project can have default build and deploy server.
- Deployment request can override build and deploy server.
- Global deployment settings can define default build and deploy server.
- Compose projects deploy on deploy server and do not use separate build server.
- Cross-server git deploys require registry settings.

v1.0 service release placement:

- Release group can accept build/deploy overrides.
- Service can later have preferred placement.
- Environment can later have placement policy.

Resolution order:

1. Explicit release request override.
2. Service preferred server, if introduced.
3. Project defaults.
4. Global settings.
5. Local worker fallback only if registered.

Validation:

- Build server must have `build` capability.
- Deploy server must have `deploy` capability.
- Caddy changes require a node with `caddy` capability when remote.
- Backup jobs require `backup` capability.
- Registry required when build and deploy nodes differ.

## 9. Routing And Promotion

Current:

- Legacy deployment wires project domain to latest running deployment.
- Domain assignment syncs Caddy if latest running deployment exists.

v1.0:

- Routes should point to service releases.
- Promotion updates routes from candidate service releases to active targets.
- Preview routes can point to candidate service releases before promotion.
- Custom routes can target a specific public service.

Route types:

- `primary`: main environment route.
- `custom`: custom hostname.
- `preview`: candidate/PR/preview route.
- `dashboard`: Glide dashboard route.

Target types:

- `service_release`
- `static_response`

Promotion route update:

```txt
Route(hostname=api.example.com)
  old serviceReleaseId = sr_old_api
  new serviceReleaseId = sr_new_api
```

Caddy sync:

- API reads `Route`.
- API resolves target service release runtime host/port.
- API writes generated Caddy config locally or through worker.
- API validates and reloads Caddy.

Shortcoming:

- Route table exists but current Caddy sync mostly operates from domains and project deployments.

## 10. Cancellation

Current legacy:

- User calls cancel endpoint.
- API writes `cancellationRequestedAt`.
- Queued job becomes `stopped` immediately.
- Worker polls API and stops with `Deployment canceled`.

v1.0 target:

- Release group cancel marks release group cancellation requested.
- API marks queued service releases as `stopped`.
- Active workers poll service release cancellation.
- Worker reports stopped.
- Release group becomes `discarded` or `failed` depending on policy.

Recommended rule:

- User-initiated cancel should produce `discarded` release group when no service was promoted.
- Service releases should become `stopped`.

## 11. Webhook Releases

Current:

- GitHub webhook triggers legacy deployment for project.

v1.0:

- Webhook should create release group for default environment.
- Branch filter should apply per project/service.
- Commit selection should come from webhook payload for the changed service or all services using same repo.

Missing:

- Service-to-repository mapping webhook resolver.
- Release-group creation path from webhook.
- Signature handling should prefer GitHub's `X-Hub-Signature-256`.

## 12. Marketplace Resources In Releases

Marketplace resources are not release-group services. They are environment resources.

Rules:

- Release group can depend on resources being healthy/available.
- Resource creation/update has its own lifecycle.
- Backups are resource-specific.
- Resource connection values can be injected into service env snapshots.
- A failed resource should block promotion when required by selected services.

Missing:

- Resource dependency model.
- Resource health model.
- Backup execution.

## 13. Email And Notifications

Current email events:

- Project created/updated/deleted.
- Domain created/activated/failed/deleted.
- Deployment succeeded/failed.
- User created/updated/deleted.

v1.0 release events:

- Release group created.
- Service release failed.
- Release group healthy.
- Release group partial failed.
- Manual partial promotion accepted.
- Release group promoted.
- Release group discarded.
- Retention cleanup pruned logs.

Rule:

- Email failure must not fail deployment/release state changes.

## 14. Release Architecture Shortcomings

Current shortcomings:

- `ReleaseGroup` and `ServiceRelease` schema exists but no end-to-end route/controller/repository implementation.
- Promotion logic exists as pure functions but is not wired to API endpoints.
- Manual warning acceptance timestamp exists but there is no endpoint to set it.
- Logs are text fields, not chunked or paginated.
- No retention cleanup process.
- No release group route sync reconciliation.
- No audit table for promotion/discard/cleanup actions.
- No persistent job queue.
- No retry model for individual service releases.
- No first-class health check worker callback for service releases.
- No UI for release group creation, service-level statuses, partial promotion warning, or retention editing.

