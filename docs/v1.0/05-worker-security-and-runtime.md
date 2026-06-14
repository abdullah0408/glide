# Worker Security And Runtime

## 1. Security Model

Glide uses a push model:

```txt
Dashboard user -> API -> authorized deployment or release job
API -> Worker: signed command
Worker -> API: manifest request, status, logs, heartbeat
```

The worker does not trust a request because it reached the worker. The worker trusts a request only when:

- Worker id matches its configured id.
- Signature is valid.
- Timestamp is fresh.
- Nonce has not been used.
- Body shape is valid.
- API later returns a manifest for the job.

The API does not trust worker callbacks because they reached `/api/worker`. The API trusts callbacks only when:

- `X-Glide-Worker-Id` maps to a server node.
- Bearer token matches that node's worker API token.
- Worker is assigned to the job phase or service release.

## 2. Direct API-To-Worker Signing

Required headers:

```txt
X-Glide-Worker-Id: node_123
X-Glide-Timestamp: 1747970000
X-Glide-Nonce: random-uuid
X-Glide-Signature: sha256=<hmac>
```

Signature canonical form:

```txt
METHOD
PATH
TIMESTAMP
NONCE
RAW_BODY
```

Example canonical string:

```txt
POST
/jobs/run
1747970000
nonce_abc123
{"jobId":"deployment_123"}
```

Rules:

- Sign the exact body string sent over the network.
- Use HMAC-SHA256.
- Prefix signature with `sha256=`.
- Reject timestamps outside the 300 second window.
- Reject missing or duplicate nonce.
- Use timing-safe comparison.
- Verify before parsing body.

Current implementation:

- API signs in `apps/api/src/modules/worker/worker-client.ts`.
- Worker verifies in `apps/worker/src/security.ts`.
- Worker captures raw JSON with `express.raw`.
- Nonces are stored in-memory for the timestamp window.

Shortcoming:

- In-memory nonce replay protection resets on worker restart and does not protect multiple worker processes behind the same URL. v1.0 should use a shared cache if workers scale horizontally.

## 3. Direct Worker Routes

### `GET /health`

Auth:

- None.

Purpose:

- Basic worker health.

Response:

```json
{
  "success": true,
  "data": {
    "status": "ok"
  }
}
```

### `POST /jobs/run`

Auth:

- Signed command.

Current body:

```json
{
  "jobId": "deployment_123"
}
```

Purpose:

- Start a legacy deployment job.
- Worker responds `202` before running async job.
- Worker fetches manifest from API before execution.

Rules:

- Duplicate in-process job id is ignored.
- Worker must not accept arbitrary command payloads.

v1.0 target body:

```json
{
  "jobId": "service_release_123",
  "kind": "service_release"
}
```

or keep same shape and infer manifest kind from API.

### `POST /jobs/cleanup`

Auth:

- Signed command.

Body:

```json
{
  "projectId": "project_123"
}
```

Purpose:

- Remove project containers, volumes, and images by labels.

Rules:

- Cleanup should be idempotent.
- Cleanup should be carefully scoped to Glide labels.
- v1.0 should add release-group and service-release cleanup variants.

### `POST /caddy/domain`

Auth:

- Signed command.

Body:

```json
{
  "domain": "app.example.com"
}
```

Purpose:

- Write simple generated Caddy config for a domain.

### `POST /caddy/reverse-proxy`

Auth:

- Signed command.

Body:

```json
{
  "domain": "app.example.com",
  "upstream": "10.0.0.20:3002",
  "projectId": "project_123"
}
```

Purpose:

- Write generated Caddy reverse proxy config.
- Enable per-project access logging where supported.

### `POST /caddy/dashboard-domain`

Auth:

- Signed command.

Body:

```json
{
  "domain": "glide.example.com",
  "wildcardDomains": ["*.apps.example.com"],
  "apiUpstream": "api:3001",
  "dashboardUpstream": "web:80"
}
```

Purpose:

- Serve dashboard and API behind custom domain.

### `POST /caddy/remove-domain`

Auth:

- Signed command.

Body:

```json
{
  "domain": "app.example.com"
}
```

Purpose:

- Remove generated Caddy config and reload.

### `POST /network/public-ip`

Auth:

- Signed command.

Body:

```json
{}
```

Purpose:

- Resolve public IP from worker's network location.

## 4. Worker-To-API Callback Auth

Required headers:

```txt
Authorization: Bearer <worker-api-token>
X-Glide-Worker-Id: node_123
```

API validation:

1. Read worker id.
2. Load `ServerNode`.
3. Compare bearer token with `workerApiToken`.
4. Set `request.workerId`.
5. Route handler validates job assignment.

Current implementation:

- `apps/api/src/modules/worker/worker-auth.middleware.ts`.

## 5. Current Legacy Job Manifest

Git manifest:

```json
{
  "id": "deployment_123",
  "projectId": "project_123",
  "kind": "git",
  "phase": "build",
  "repositoryUrl": "https://github.com/acme/app",
  "gitRef": "main",
  "rootDirectory": ".",
  "buildCommand": "npm run build",
  "startCommand": "npm run start",
  "environmentVariables": "NODE_ENV=production",
  "port": 3000,
  "imageTag": "registry/glide-project:deployment",
  "registry": {
    "host": "registry.example.com",
    "username": "user",
    "password": "secret"
  },
  "cloneToken": "github-token",
  "cloneTokenExpiresAt": "2026-06-12T10:00:00.000Z"
}
```

Git phases:

- `build`: build image and push to registry, then API dispatches deploy worker.
- `deploy`: pull image and start runtime.
- `full`: build and deploy on same worker.

Compose manifest:

```json
{
  "id": "deployment_123",
  "projectId": "project_123",
  "kind": "compose",
  "phase": "deploy",
  "composeFile": "services: ...",
  "environmentVariables": "KEY=value",
  "ports": [
    {
      "name": "GLIDE_PORT",
      "container": 3000
    }
  ]
}
```

Manifest rules:

- API includes clone token only for build/full phases.
- Deploy phase must already have image tag.
- Cross-server deployments require registry settings.
- Compose deployment runs on deploy server.

## 6. Target v1.0 Service Release Manifest

Recommended shape:

```json
{
  "id": "sr_123",
  "releaseGroupId": "rg_123",
  "projectId": "project_123",
  "environmentId": "env_123",
  "projectServiceId": "svc_api",
  "kind": "service_release",
  "phase": "build",
  "buildStrategy": "auto",
  "repositoryUrl": "https://github.com/acme/api",
  "gitRef": "main",
  "rootDirectory": "apps/api",
  "dockerfilePath": null,
  "composeServiceName": null,
  "buildCommand": "npm run build",
  "startCommand": "npm run start",
  "environmentVariables": "NODE_ENV=production",
  "port": 3000,
  "healthCheckPath": "/health",
  "imageTag": "registry/glide-api:sr_123",
  "registry": {
    "host": "registry.example.com",
    "username": "user",
    "password": "secret"
  },
  "cloneToken": "github-token",
  "cloneTokenExpiresAt": "2026-06-12T10:00:00.000Z"
}
```

Rules:

- Manifest is the only worker source of truth.
- Worker does not infer service config from local state.
- Manifest should include only secrets needed for this phase.
- API must log when secrets are issued to workers.
- API must redact secrets from logs.

## 7. Worker Runtime Responsibilities

### Git Clone

Rules:

- Accept supported GitHub URL forms.
- Convert HTTPS GitHub URL to token-authenticated URL only inside clone command.
- Redact token from logs.
- Resolve commit SHA and report to API.

### Dependency Install

Current lockfile behavior:

| File | Command |
| --- | --- |
| `pnpm-lock.yaml` | `pnpm install --frozen-lockfile` |
| `yarn.lock` | `yarn install --frozen-lockfile` |
| `package-lock.json` | `npm ci` |
| none | `npm install` |

v1.0:

- Keep auto behavior.
- Allow service-level override later if needed.

### Build

Rules:

- Run build command in configured root directory.
- Fail service release with `build_failed` when build fails before runtime deploy.
- Keep logs.

### Image Packaging

Rules:

- Use deterministic image tags per release/service.
- Push to registry when build and deploy servers differ.
- Do not leave unbounded local images. Apply image retention later.

### Deploy

Rules:

- Pull image if needed.
- Start runtime container/service.
- Label Docker resources with project, release group, service release, and service ids.
- Report runtime host/port.

### Health Check

v1.0 target:

- If `healthCheckPath` exists, worker enters `health_checking`.
- Worker checks runtime host/port/path.
- Success becomes `healthy`.
- Failure becomes `failed`.

Current:

- Worker has health-check service tests, but legacy job flow reports running after container starts.

### Log Streaming

Rules:

- Stream build logs and runtime logs.
- Append failure message on error.
- Do not suppress logs for failed releases.
- v1.0 should stream by service release id.

## 8. Caddy Runtime Responsibilities

Current Caddy operations:

- Apply domain config.
- Apply reverse proxy config.
- Apply dashboard domain config.
- Remove domain config.
- Validate and reload Caddy.

Boundary:

- API decides desired route.
- Worker executes file write/reload on the node that owns Caddy.
- Worker should not decide which release is active.

v1.0 target:

- API derives Caddy config from `Route` records.
- Route sync can run against local or remote Caddy-capable node.
- Route sync is idempotent.
- Reconciliation job can rebuild generated configs from DB.

## 9. Worker Heartbeats

Current:

- Worker sends heartbeat every 30 seconds.
- Capabilities include `build`, `deploy`, `swarm`, `caddy`, `registry`.
- API updates server node state.

v1.0:

- Include optional capacity/concurrency.
- Include Docker availability.
- Include disk pressure.
- Include registry connectivity.
- Include Caddy status when capability includes `caddy`.

## 10. Failure Handling

### Worker Execution Failure

Current:

- Worker catches error.
- Appends `Deployment failed: <message>`.
- Posts `status='failed'`, `error`, `finished=true`.

v1.0:

- Build errors should report `build_failed`.
- Deploy/health errors should report `failed`.
- API recomputes release group status.
- Failed service release remains queryable.

### API Callback Failure

Current:

- Worker logs warning when log/status callback fails.

Needed:

- Retry with backoff for transient failures.
- Persist local buffered logs if API is temporarily unavailable.
- Expose callback failure in worker logs.

### Job Closed Or Canceled

Current:

- API returns `409` for closed job.
- Worker checks cancellation and reports stopped.

v1.0:

- Same pattern for service releases.
- Canceling release group should cancel all pending service releases.

## 11. Runtime Cleanup

Current cleanup:

- API and worker remove containers, volumes, and images by project labels.

v1.0 cleanup dimensions:

- Project cleanup.
- Environment cleanup.
- Release group cleanup.
- Service release cleanup.
- Image retention cleanup.
- Log retention cleanup.
- Resource backup retention cleanup.

Rules:

- Cleanup must be label-scoped.
- Cleanup must not remove active release resources.
- Failed service releases are kept until user discard or retention cleanup.
- Build temp resources can be cleaned after logs are captured.

Recommended Docker labels:

```txt
glide.project-id=<projectId>
glide.environment-id=<environmentId>
glide.release-group-id=<releaseGroupId>
glide.project-service-id=<projectServiceId>
glide.service-release-id=<serviceReleaseId>
```

Current swarm code already uses release group and service release labels.

## 12. Worker Shortcomings

Current shortcomings:

- Worker only runs legacy deployment manifests end to end.
- Service release manifest/callback routes are not implemented.
- Nonce replay storage is in-memory.
- No persistent job queue.
- No durable local log buffer if API is unavailable.
- Health check status is not first-class in legacy deployment flow.
- Cleanup is mostly project scoped, not release/service scoped.
- Worker can send heartbeat but there is no capacity/concurrency scheduling.
- Caddy route sync is command based, not reconciled from desired route DB state.
- Backup capability exists as a capability value but backup jobs are not implemented.

