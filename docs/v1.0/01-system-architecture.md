# System Architecture

## 1. Scope

This document describes Glide v1.0 as a deployable system. It covers runtime services, package boundaries, module ownership, request flows, deployment flows, domain flows, logs, and the difference between current implementation and target v1.0 architecture.

## 2. Repository Shape

Glide is a pnpm monorepo.

| Path | Layer | Responsibility |
| --- | --- | --- |
| `apps/web` | Web dashboard | React/Vite dashboard, browser routes, UI state, API calls. |
| `apps/api` | Control plane API | Express routes, auth, validation, database access, deployment dispatch, domains, settings, email, worker callbacks. |
| `apps/worker` | Execution worker | Signed job receiver, Docker execution, Caddy operations, public IP lookup, worker heartbeats. |
| `apps/github-connector` | Optional managed connector | Standalone Next.js app for central GitHub App based private repo access. |
| `packages/shared` | Shared contracts | Cross-layer TypeScript types, statuses, permissions, logger contracts. |
| `packages/marketplace` | Marketplace catalog | Template discovery and compose template loading. |
| `packages/config` | Build config | Shared TypeScript config. |
| `prisma` | Schema model | Prisma schema mirroring runtime database shape. Runtime data access uses handwritten SQL through `pg`. |
| `infra/docker` | Container build | API, web, worker, runtime Dockerfiles. |
| `infra/gateway` | Caddy gateway | Base Caddyfile and generated site config location. |
| `storage` | Runtime storage | Repos, builds, certs, logs, volumes. |
| `scripts` | Setup helpers | Linux setup and server registration helper scripts. |

## 3. Deployable Services

### Web Dashboard

Package: `@glide/web`

Current entrypoints:

- `apps/web/src/main.tsx`
- `apps/web/src/app.tsx`
- `apps/web/src/lib/api.ts`
- `apps/web/src/lib/use-deployment-logs.ts`

Responsibilities:

- Route users through setup, login, dashboard, projects, project detail, deployments, marketplace, domains, logs, and settings.
- Send credentialed API requests to `/api`.
- Connect to `/ws` for live deployment log chunks.
- Keep browser-only state in components and hooks.
- Avoid owning business decisions such as promotion eligibility, worker assignment, permission checks, or retention cleanup.

Boundary:

- May import from `@glide/shared`.
- Must not import API, worker, connector, or marketplace internals.
- Must treat API responses as the source of truth.

### API Control Plane

Package: `@glide/api`

Current entrypoints:

- `apps/api/src/index.ts`
- `apps/api/src/app.ts`
- `apps/api/src/routes/index.ts`
- `apps/api/src/database/schema.ts`

Responsibilities:

- Authenticate users and workers.
- Enforce permissions.
- Validate every external request.
- Own database reads and writes.
- Decide deployment placement.
- Dispatch signed jobs to workers.
- Accept worker callbacks for manifests, logs, status, cancellation checks, and heartbeat.
- Write and synchronize Caddy routes through local or remote workers.
- Own email event dispatch.
- Own v1.0 release-group promotion decisions.

Boundary:

- May import `@glide/shared` and `@glide/marketplace`.
- Must not import web, worker, or connector source files.
- Must not trust worker input beyond the worker auth token and assigned worker id checks.
- Must not send raw secrets back to web clients.

### Worker

Package: `@glide/worker`

Current entrypoints:

- `apps/worker/src/index.ts`
- `apps/worker/src/job-runner.ts`
- `apps/worker/src/api-client.ts`
- `apps/worker/src/security.ts`
- Docker execution services in `apps/worker/src/*deployment.service.ts`

Responsibilities:

- Accept signed API-to-worker commands.
- Verify HMAC signature, timestamp, nonce, worker id, and raw body.
- Fetch manifest from API after accepting a job.
- Execute git, Docker, compose, swarm, Caddy, cleanup, and public IP tasks.
- Report logs and status to API using worker bearer token.
- Send heartbeats.

Boundary:

- May import `@glide/shared`.
- Must not import API internals or write directly to the database.
- Must not decide whether a job is authorized. It asks the API for a manifest and the API decides.
- Must not expose arbitrary shell execution routes.

### GitHub Connector

Package: `@glide/github-connector`

Responsibilities:

- Own central GitHub App credentials.
- Redirect operators through GitHub App installation.
- Store connector sessions and installation linkage.
- Return repository lists and short-lived installation tokens to connected Glide instances.

Boundary:

- Standalone app with separate deployment and database.
- Does not import API internals.
- Does not store installation tokens permanently.

### Shared Contracts

Package: `@glide/shared`

Responsibilities:

- Deployment statuses.
- Domain statuses.
- Marketplace types.
- Permissions.
- Server node types.
- Logger contracts.

Boundary:

- Must stay small and pure.
- Must not import app internals.
- Should contain cross-layer stable contracts only.

### Marketplace Catalog

Package: `@glide/marketplace`

Responsibilities:

- Load templates from `packages/marketplace/templates`.
- Expose marketplace template metadata and compose files.

Boundary:

- API may import the package public export.
- Web should fetch marketplace data from API, not read package files.
- Stateful resources should be represented as `MarketplaceResource` in v1.0.

## 4. Runtime Request Boundaries

### Browser To API

Transport:

- HTTP JSON under `/api`.
- Credentialed requests with HttpOnly session cookie.
- WebSocket at `/ws` for authenticated log streaming.

Rules:

- API sends successful responses as `{ "success": true, "data": ... }`.
- API sends errors as `{ "error": "message" }`.
- Browser sends JSON only for JSON endpoints.
- Unsafe requests must pass trusted-origin checks.
- Browser never receives password hashes, session token hashes, worker secrets, GitHub tokens, email secrets, registry passwords, or connector secrets.

### API To Worker

Transport:

- Direct HTTP POST to worker routes.
- HMAC signed with per-node `workerSigningSecret`.
- Headers: `X-Glide-Worker-Id`, `X-Glide-Timestamp`, `X-Glide-Nonce`, `X-Glide-Signature`.

Rules:

- API signs method, path, timestamp, nonce, and exact JSON body string.
- Worker verifies before parsing and trusting the body.
- Worker rejects stale timestamps and replayed nonces.
- Worker URL must use HTTPS unless it is a trusted private/local host or explicitly allowed as insecure.

### Worker To API

Transport:

- HTTP JSON under `/api/worker`.
- Bearer token with `GLIDE_WORKER_API_TOKEN` or registered node token.
- Header: `X-Glide-Worker-Id`.

Rules:

- API looks up server node by worker id.
- API compares bearer token with the stored worker API token using timing-safe comparison.
- API only returns manifests or accepts status/log callbacks for workers assigned to the job phase.

### API To Database

Transport:

- PostgreSQL through `pg` and handwritten SQL.
- Schema is created/patched by `ensureDatabaseSchema()`.

Rules:

- Repositories own SQL.
- Services own workflow decisions.
- Controllers own HTTP parsing and status codes.
- Prisma schema mirrors the model but Prisma Client is not the runtime data layer.

## 5. Current Core Flows

### Setup And Login

1. Web calls `GET /api/auth/status`.
2. If `needsSetup` is true, web routes to `/setup`.
3. User creates the first admin through `POST /api/auth/setup`.
4. User logs in through `POST /api/auth/login`.
5. API stores only a SHA-256 session token hash.
6. Browser receives only the opaque session token in an HttpOnly cookie.

### Project Creation

1. Web posts project settings to `POST /api/projects`.
2. API validates project type, repo URL, commands, env vars, domain, and server placement.
3. API creates `Project`, default `ProjectEnvironment`, default `ProjectService`, and initial legacy `Deployment`.
4. API dispatches the deployment to the selected worker.
5. Worker fetches the manifest and deploys.
6. Worker reports status/logs back to `/api/worker/jobs/:jobId/*`.
7. API updates `Deployment`, emits WebSocket log chunks, and applies Caddy reverse proxy when running.

### Domain Provisioning

1. Web creates or updates domains through `/api/domains` or `/api/projects/:id/domains`.
2. API normalizes and stores the domain.
3. API starts domain provisioning worker code inside the API process.
4. DNS service checks A/CNAME resolution.
5. Caddy service writes generated config and reloads Caddy locally or through worker.
6. SSL monitor checks HTTPS reachability.
7. Domain status becomes `active`, `failed`, or `domain_not_found`.

Shortcoming:

- Domain provisioning code is named as worker code but lives inside the API. v1.0 should move long-running provisioning to a real job/worker boundary.

### Legacy Deployment

1. API creates a `Deployment` with status `queued`.
2. API dispatches `/jobs/run` to the build worker.
3. Worker moves status through `cloning`, `building`, `deploying`, `running` or `failed`.
4. Cross-server deployment uses registry image push/pull.
5. API wires Caddy when the deploy worker reports a runtime host/port.

Shortcoming:

- This path handles one app/container stack per project deployment. v1.0 needs release groups and service releases for multi-service projects.

## 6. Target v1.0 Release Model

The v1.0 model should make the following objects primary:

- `Project`: product/application container.
- `ProjectEnvironment`: production, staging, preview, or future environments.
- `ProjectService`: deployable service inside a project.
- `ReleaseGroup`: one release attempt for a project environment.
- `ServiceRelease`: one service result inside a release group.
- `Route`: hostname routing to either a service release or static response.
- `MarketplaceResource`: stateful resource attached to an environment.
- `BackupPolicy` and `BackupRun`: resource backup configuration and history.

Target deployment flow:

1. User starts a release group for a project environment.
2. API creates a `ReleaseGroup` and one `ServiceRelease` per selected service.
3. API dispatches service release jobs to workers.
4. Worker reports per-service statuses and logs.
5. API evaluates release group status after every service update.
6. API automatically promotes only when every required service is healthy.
7. User may manually promote partial/failed required services only after accepting warning.
8. Promotion updates `Route` records and Caddy config atomically from the API perspective.
9. Old active releases become `superseded`.
10. Logs and images are cleaned by retention settings.

## 7. Status Ownership

API owns final status transitions. Workers can request status changes, but API validates them.

Current legacy deployment statuses:

- `queued`
- `cloning`
- `building`
- `deploying`
- `running`
- `failed`
- `stopped`

Target release group statuses:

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

Target service release statuses:

- `queued`
- `building`
- `build_failed`
- `deploying`
- `health_checking`
- `healthy`
- `failed`
- `running`
- `stopped`

## 8. Module Ownership Rules

### API Module Pattern

Each API module should follow this shape:

- `*.routes.ts`: Express route declarations and middleware ordering.
- `*.controller.ts`: HTTP parsing, validation result to status code, response shape.
- `*.validation.ts`: input validation and normalization.
- `*.service.ts`: business workflow and cross-repository orchestration.
- `*.repository.ts`: SQL only.
- `*.types.ts`: module-local data shapes.
- `*.test.ts`: unit and integration-style tests for boundaries.

### Boundary Rules

- Controllers do not write SQL.
- Repositories do not dispatch emails or workers.
- Services do not read Express `Request` objects.
- Workers do not update PostgreSQL directly.
- Web never embeds business permission logic as security.
- Shared package never imports from `apps/*`.

## 9. Reliability Boundaries

### Idempotency

Needed for v1.0:

- Promotion endpoint must be idempotent for the same release group.
- Worker job dispatch should be safe to retry.
- Route sync should be safe to retry.
- Log appends should tolerate duplicate chunks if a worker retries after network failure.

Current:

- Worker nonce replay prevents API-to-worker command replay.
- Job runner ignores duplicate in-process jobs with `runningJobs`.
- There is no persistent queue or idempotency key table.

### Recovery

Current:

- API recovers queued legacy deployments on startup.
- Worker heartbeats mark server nodes alive.

Needed for v1.0:

- Recover queued service releases.
- Reconcile release groups from service release statuses.
- Reconcile Caddy routes from `Route` rows.
- Detect worker jobs stuck after heartbeat loss.

### Observability

Current:

- App logs use local logger.
- Deployment logs are stored in DB text fields.
- WebSocket fanout streams live log chunks in memory.
- Caddy access analytics reads JSON access logs.

Needed for v1.0:

- Structured `ServiceReleaseLogChunk` table or external log object storage.
- Retention cleanup and retention audit.
- Release group activity timeline.
- Promotion audit events.

