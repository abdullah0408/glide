# Glide v1.0 Architecture Documentation

This folder is the v1.0 product and implementation architecture for Glide. It is intentionally more detailed than the older project docs because v1.0 is not only "what exists today"; it is the implementation map for the multi-service release architecture that the current schema has started to support.

## Product Intent

Glide is a self-hosted deployment control plane for operators who want to deploy GitHub projects, compose apps, and marketplace resources onto their own servers. The v1.0 direction is:

- Keep the product understandable for a single-server install.
- Support multi-server build and deploy placement.
- Move from single legacy `Deployment` records toward environment-scoped `ReleaseGroup` records containing one `ServiceRelease` per project service.
- Promote only healthy complete releases automatically.
- Allow an operator to manually promote a partial release group, but only after accepting a clear warning.
- Keep failed service releases and their logs for debugging. Do not automatically stop, delete, or hide them just because they failed.
- Store logs according to retention settings, not forever.
- Keep module boundaries strict so web, API, worker, marketplace, connector, and shared contracts do not import each other's internals.

## Important Product Decisions

### Manual Promotion Of Partial Release Groups

Decision: yes, users can manually promote a partial release group, with warning.

Rule:

- Automatic promotion requires all required services to be healthy.
- A release group with failed required services cannot be promoted silently.
- Manual promotion is allowed only when the user accepts the warning and the API records `manualPromotionWarningAcceptedAt`.
- The warning must say that failed required services can break traffic.
- Manual promotion should be auditable through user id, timestamp, release group id, service release states, and target environment.

Current code support:

- `ReleaseGroup.manualPromotionWarningAcceptedAt` exists in the schema.
- `apps/api/src/modules/project/release-promotion.ts` already evaluates release group status and promotion decisions.
- Tests exist in `release-promotion.test.ts`.

Missing for v1.0:

- Public API routes for release group promotion.
- Repository methods for release group and service release mutation.
- UI flow for warning acceptance.
- Event/audit record beyond the timestamp on `ReleaseGroup`.

### Log Retention

Decision: logs must have retention settings.

Rule:

- Logs are not stored forever by default.
- Each project environment owns `logRetentionDays`.
- Default retention is 30 days.
- Service release logs, legacy deployment logs, Caddy access logs, and backup run logs should all have explicit retention behavior.
- Retention cleanup must not delete the latest active release logs.
- The UI should show the retention setting near environment/project settings and logs views.

Current code support:

- `ProjectEnvironment.logRetentionDays` exists.
- `DEFAULT_LOG_RETENTION_DAYS` is 30.
- The project detail UI displays `logRetentionDays`.

Missing for v1.0:

- API to update environment retention.
- Scheduled cleanup worker/job.
- Separate log chunk table or external log storage. Current legacy deployments store logs as one text field.
- Caddy access log pruning.

### Failed Service Releases

Decision: keep failed service releases for logs and debugging.

Rule:

- A failed service release remains visible.
- Logs and error details remain queryable until retention removes them.
- Failed service release state contributes to release group state.
- Failed services should not be automatically stopped as a way to hide the failure.
- Runtime resources may be cleaned only when the service release never became runnable, when the user explicitly deletes/discards the release, or when retention cleanup applies.

Current code support:

- `ServiceRelease.logs`, `ServiceRelease.error`, and `ServiceRelease.finishedAt` exist.
- `ServiceReleaseStatus` includes `build_failed`, `failed`, and `stopped`.
- Legacy deployment failure handling appends failure logs and marks the deployment failed.

Missing for v1.0:

- Service-release worker callback endpoints.
- Per-service log streaming.
- Cleanup policy that distinguishes failed build artifacts from failed running services.

## Documents

- [01-system-architecture.md](01-system-architecture.md): services, layers, module boundaries, runtime flows.
- [02-api-routes-and-contracts.md](02-api-routes-and-contracts.md): implemented routes, target v1.0 routes, permissions, request/response boundaries.
- [03-data-model-and-retention.md](03-data-model-and-retention.md): database ownership, status values, retention rules, schema gaps.
- [04-deployment-release-architecture.md](04-deployment-release-architecture.md): legacy deployment flow and target release-group architecture.
- [05-worker-security-and-runtime.md](05-worker-security-and-runtime.md): signed worker API, worker callback API, runtime and Caddy responsibilities.
- [06-ui-product-boundaries.md](06-ui-product-boundaries.md): dashboard routes, page ownership, UI states, warning flows.
- [07-implementation-plan-and-shortcomings.md](07-implementation-plan-and-shortcomings.md): known shortcomings and implementation phases.

## Current Implementation Posture

Glide currently has two overlapping deployment models:

- The implemented model uses `Deployment` records and `/api/projects/:id/deployments` routes.
- The v1.0 model is partially present in schema and types through `ProjectEnvironment`, `ProjectService`, `ReleaseGroup`, `ServiceRelease`, `Route`, `MarketplaceResource`, `BackupTarget`, `BackupPolicy`, and `BackupRun`.

These docs describe both. When a feature is already implemented, it is labeled "current". When a route or behavior is required for v1.0 but not currently implemented, it is labeled "v1.0 target".

