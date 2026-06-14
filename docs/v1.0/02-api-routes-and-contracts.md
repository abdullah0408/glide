# API Routes And Contracts

## 1. API Contract Rules

Base path:

```txt
/api
```

Success shape:

```json
{
  "success": true,
  "data": {}
}
```

Error shape:

```json
{
  "error": "Message"
}
```

Global API middleware order:

1. Security headers.
2. CORS.
3. `OPTIONS *`.
4. Trusted-origin guard.
5. JSON body parser with 256 KB limit.
6. Request logger.
7. `/api` routes.
8. Not found middleware.
9. Error middleware.

Authentication:

- Browser auth uses HttpOnly cookie sessions.
- Worker auth uses bearer token plus `X-Glide-Worker-Id`.
- Worker command auth uses HMAC signed direct worker routes.

Permissions:

- Admin users bypass normal permission checks.
- Non-admin users need explicit global permissions.
- Project-scoped permissions exist in shared contracts but are not fully wired into every project route.

## 2. Route Index

Implemented API route groups:

| Route group | Module | Current purpose |
| --- | --- | --- |
| `GET /api` | health | API health. |
| `/api/auth` | auth | Setup, login, logout, password, sessions. |
| `/api/health` | health | API health. |
| `/api/users` | user | User management and permissions. |
| `/api/domains` | domain | Custom domain records and provisioning. |
| `/api/github` | github | Manual PAT and managed connector settings. |
| `/api/marketplace` | marketplace | Template listing and install. |
| `/api/projects` | project | Project CRUD, legacy deployments, environments/services read endpoints. |
| `/api/server-nodes` | server-node | Worker/server registration and management. |
| `/api/settings` | settings | Dashboard domain and deployment settings. |
| `/api/settings/email` | email | Email provider settings and test send. |
| `/api/worker` | worker | Worker callback API. |

Non-API route:

| Route | Owner | Purpose |
| --- | --- | --- |
| `/ws` | websocket | Authenticated deployment log stream. |

Direct worker routes:

| Route | Owner | Purpose |
| --- | --- | --- |
| `GET /health` | worker | Worker health. |
| `POST /jobs/run` | worker | Start a signed job. |
| `POST /jobs/cleanup` | worker | Cleanup project runtime resources. |
| `POST /caddy/domain` | worker | Apply simple Caddy domain config. |
| `POST /caddy/reverse-proxy` | worker | Apply Caddy reverse proxy config. |
| `POST /caddy/dashboard-domain` | worker | Apply dashboard Caddy config. |
| `POST /caddy/remove-domain` | worker | Remove generated Caddy domain config. |
| `POST /network/public-ip` | worker | Resolve public IP from worker node. |

## 3. Health Routes

### `GET /api`

Current.

Auth: none.

Returns:

```json
{
  "success": true,
  "data": {
    "service": "api",
    "status": "ok"
  }
}
```

### `GET /api/health`

Current.

Auth: none.

Same controller as `GET /api`.

## 4. Auth Routes

Route file: `apps/api/src/modules/auth/auth.routes.ts`

### `GET /api/auth/status`

Current.

Auth: optional session cookie.

Returns setup requirement and current user when the session is valid.

Response data:

- `needsSetup`: boolean.
- `user`: current user or null.

Boundary:

- Reads session token from cookie.
- Does not expose session token or token hash.

### `POST /api/auth/setup`

Current.

Auth: none.

Purpose:

- Create the first admin user.
- Succeeds only when no users exist.

Body:

```json
{
  "name": "Ada Lovelace",
  "email": "ada@example.com",
  "password": "long-strong-password"
}
```

Responses:

- `201`: root account created.
- `400`: validation error.
- `409`: root account already exists.
- `429`: setup rate limit exceeded.

Boundary:

- Creates user with role `admin`.
- Does not create more than one admin because of the database partial unique index.

### `POST /api/auth/login`

Current.

Auth: none.

Purpose:

- Verify email/password.
- Create session.
- Set session cookie.

Body:

```json
{
  "email": "ada@example.com",
  "password": "long-strong-password"
}
```

Responses:

- `200`: authenticated.
- `400`: validation error.
- `401`: invalid credentials.
- `429`: login rate limit exceeded.

Boundary:

- Session metadata captures IP, user agent, browser, OS, device, and location when headers exist.
- Raw session token is sent only as cookie.
- DB stores SHA-256 token hash.

### `POST /api/auth/logout`

Current.

Auth: optional session cookie.

Purpose:

- Revoke current session if present.
- Clear session cookie.

### `POST /api/auth/password`

Current.

Auth: valid session cookie.

Body:

```json
{
  "currentPassword": "old-password",
  "newPassword": "new-password"
}
```

Responses:

- `200`: password changed and session rotated.
- `400`: validation error.
- `401`: missing session or incorrect current password.
- `429`: password rate limit exceeded.

Boundary:

- New password cannot match current password.
- Existing sessions are revoked.
- A fresh session is issued.

### `GET /api/auth/sessions`

Current.

Auth: valid session cookie.

Purpose:

- List current user's sessions.

Response data:

- Session id.
- Current-session marker.
- Created, last seen, expiry, revoked state.
- IP/user-agent/browser/OS/device/location metadata.

### `POST /api/auth/sessions/:sessionId/revoke`

Current.

Auth: valid session cookie.

Purpose:

- Revoke a session owned by the current user.
- If the revoked session is the current one, clear cookie.

Responses:

- `200`: revoked.
- `400`: missing session id.
- `401`: missing/invalid session.
- `404`: session not found.

## 5. User Routes

Route file: `apps/api/src/modules/user/user.routes.ts`

All current user routes require auth. Service-level permission checks live in `user.service.ts`, not route middleware.

### `POST /api/users`

Current.

Auth: valid session.

Required permission:

- `users:create`.
- If assigning permissions: `users:permissions:edit`.
- Non-admin actor cannot assign permissions they do not already hold.

Body:

```json
{
  "name": "Grace Hopper",
  "email": "grace@example.com",
  "password": "long-strong-password",
  "avatar": null,
  "permissions": ["projects:view", "logs:view"]
}
```

Responses:

- `201`: user created.
- `400`: validation error.
- `401`: auth required.
- `403`: forbidden, escalation, or protected operation.
- `409`: user already exists.

### `GET /api/users`

Current.

Auth: valid session.

Behavior:

- Admin or `users:view`: returns all users.
- Other signed-in users: returns only the actor.

### `GET /api/users/:id`

Current.

Auth: valid session.

Behavior:

- Admin, `users:view`, or self can read.
- Otherwise returns `404` through service result.

### `PATCH /api/users/:id`

Current.

Auth: valid session.

Required permission:

- `users:edit` for identity changes.
- `users:permissions:edit` for permission changes.

Rules:

- Admin account is protected.
- User cannot change their own permissions.
- Non-admin cannot assign permissions they do not hold.

### `DELETE /api/users/:id`

Current.

Auth: valid session.

Required permission:

- `users:delete`.

Rules:

- Admin account is protected.
- User cannot delete self.

## 6. Project Routes

Route file: `apps/api/src/modules/project/project.routes.ts`

### `POST /api/projects/:id/webhooks/github`

Current.

Auth: GitHub webhook signature or fallback secret, not session auth.

Purpose:

- Trigger deployment from GitHub branch event.

Headers:

- Preferred: `X-Hub-Signature-256`.
- Fallback: `X-Glide-Webhook-Secret` or `?secret=...`.

Rules:

- If project has a configured branch and webhook branch differs, request is accepted but ignored.
- Uses legacy deployment model.

Shortcoming:

- Fallback secret is convenient but weaker than signed GitHub payload verification. v1.0 should prefer signed payloads and document fallback as development/manual integration only.

### `POST /api/projects/detect-framework`

Current.

Auth: valid session.

Permission: `projects:create`.

Purpose:

- Inspect a GitHub repository and return framework/build defaults.

Body:

```json
{
  "repositoryUrl": "https://github.com/acme/app"
}
```

### `POST /api/projects`

Current.

Auth: valid session.

Permission: `projects:create`.

Purpose:

- Create a git or compose project.
- Create default production environment.
- Create default project service.
- Start initial legacy deployment.

Git project body:

```json
{
  "kind": "git",
  "name": "app",
  "repositoryUrl": "https://github.com/acme/app",
  "branch": "main",
  "rootDirectory": ".",
  "buildCommand": "npm run build",
  "startCommand": "npm run start",
  "environmentVariables": "NODE_ENV=production",
  "port": 3000,
  "domain": "app.example.com",
  "defaultBuildServerId": "node_123",
  "defaultDeployServerId": "node_456"
}
```

Compose project body:

```json
{
  "kind": "compose",
  "name": "wordpress",
  "domain": "wp.example.com",
  "environmentVariables": "WORDPRESS_DB_PASSWORD=secret",
  "composeFile": "services:\n  app:\n    image: wordpress",
  "templateSlug": "wordpress",
  "port": 80,
  "defaultDeployServerId": "node_123"
}
```

Responses:

- `201`: project created.
- `400`: validation or server placement error.
- `401`: auth required.
- `403`: permission denied.
- `409`: domain conflict.

Boundary:

- API owns server placement.
- API creates project architecture seed rows.
- API dispatches worker job.

### `GET /api/projects`

Current.

Auth: valid session.

Permission: `projects:view`.

Returns:

- Projects ordered newest first.
- Latest legacy deployment summary per project.

### `GET /api/projects/:id`

Current.

Auth: valid session.

Permission: `projects:view`.

Returns one project with latest legacy deployment summary.

### `PATCH /api/projects/:id`

Current.

Auth: valid session.

Permission: `projects:edit`.

Purpose:

- Update project metadata, commands, env vars, domain, compose file, and default server placement.

Rules:

- Domain conflicts return `409`.
- Server defaults must reference existing nodes with required capabilities.

### `DELETE /api/projects/:id`

Current.

Auth: valid session.

Permission: `projects:delete`.

Purpose:

- Stop legacy deployments.
- Cleanup runtime resources locally and remotely.
- Remove primary Caddy domain config.
- Delete project row.

Boundary:

- Database cascade deletes project-owned rows.
- Custom domains with `ON DELETE SET NULL` become detached where configured.

### `POST /api/projects/:id/domains`

Current.

Auth: valid session.

Permissions:

- `projects:edit`
- `domains:create`
- `domains:edit`

Purpose:

- Add or assign a domain to a project.

### `GET /api/projects/:id/analytics`

Current.

Auth: valid session.

Permission: `logs:view`.

Query:

- `limit`: integer 1 through 500, default 100.

Purpose:

- Return recent Caddy JSON access log entries.

Shortcoming:

- Access logs are file based and do not yet have explicit retention cleanup.

### `GET /api/projects/:id/environments`

Current read-only.

Auth: valid session.

Permission: `projects:view`.

Purpose:

- Return project environments.

Shortcoming:

- No create/update/delete routes for environments yet.
- No route to update `logRetentionDays`.

### `GET /api/projects/:id/services`

Current read-only.

Auth: valid session.

Permission: `projects:view`.

Purpose:

- Return project services.

Shortcoming:

- No create/update/delete routes for services yet.

### `POST /api/projects/:id/deployments`

Current legacy.

Auth: valid session.

Permission: `projects:deploy`.

Purpose:

- Create and dispatch a legacy deployment.

Body:

```json
{
  "branch": "main",
  "buildServerId": "node_build",
  "deployServerId": "node_deploy"
}
```

### `POST /api/projects/:id/deployments/rollback`

Current legacy.

Auth: valid session.

Permission: `projects:deploy`.

Purpose:

- Create a legacy deployment using a previous running deployment's commit SHA.

Body:

```json
{
  "deploymentId": "deployment_123"
}
```

Rules:

- Git projects only.
- Source must be running and have a commit.

### `GET /api/projects/:id/deployments`

Current legacy.

Auth: valid session.

Permission: `logs:view`.

Purpose:

- Return legacy deployments for a project.

### `GET /api/projects/:id/deployments/:deploymentId`

Current legacy.

Auth: valid session.

Permission: `logs:view`.

Purpose:

- Return a single legacy deployment by project and deployment id.

### `POST /api/projects/:id/deployments/:deploymentId/cancel`

Current legacy.

Auth: valid session.

Permission: `projects:deploy`.

Purpose:

- Request cancellation.

Rules:

- Cannot cancel `running`, `failed`, or `stopped`.
- Queued deployments are stopped immediately.
- Active worker jobs poll cancellation through `/api/worker/jobs/:jobId/cancellation`.

## 7. v1.0 Target Project Routes

These routes are required for the release-group architecture but are not currently implemented.

### Environment Routes

Target route group:

```txt
/api/projects/:projectId/environments
```

Routes:

| Method | Path | Permission | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/projects/:projectId/environments` | `projects:view` | Already implemented read route. |
| `POST` | `/api/projects/:projectId/environments` | `projects:edit` | Create environment. |
| `GET` | `/api/projects/:projectId/environments/:environmentId` | `projects:view` | Read one environment. |
| `PATCH` | `/api/projects/:projectId/environments/:environmentId` | `projects:edit` | Update name, env vars, retention. |
| `DELETE` | `/api/projects/:projectId/environments/:environmentId` | `projects:edit` | Delete non-production environment. |

Environment update body:

```json
{
  "name": "Production",
  "environmentVariables": "NODE_ENV=production",
  "releaseRetentionCount": 3,
  "imageRetentionCount": 5,
  "logRetentionDays": 30
}
```

Rules:

- `production` default environment cannot be deleted.
- `slug` is immutable after creation.
- `logRetentionDays` must be explicit and bounded. Suggested bounds: 1 to 3650 days.
- Retention change should schedule cleanup, not delete inline in the request.

### Service Routes

Target route group:

```txt
/api/projects/:projectId/services
```

Routes:

| Method | Path | Permission | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/projects/:projectId/services` | `projects:view` | Already implemented read route. |
| `POST` | `/api/projects/:projectId/services` | `projects:edit` | Create service. |
| `GET` | `/api/projects/:projectId/services/:serviceId` | `projects:view` | Read one service. |
| `PATCH` | `/api/projects/:projectId/services/:serviceId` | `projects:edit` | Update service config. |
| `DELETE` | `/api/projects/:projectId/services/:serviceId` | `projects:edit` | Delete service after safety checks. |

Service body:

```json
{
  "name": "API",
  "slug": "api",
  "repositoryUrl": "https://github.com/acme/api",
  "gitRef": "main",
  "rootDirectory": "apps/api",
  "buildStrategy": "auto",
  "dockerfilePath": null,
  "composeServiceName": null,
  "port": 3000,
  "healthCheckPath": "/health",
  "requiredForPromotion": true,
  "isPublic": true
}
```

Rules:

- `slug` is unique per project.
- Stateful services such as Postgres/Redis should become marketplace resources, not project services.
- `requiredForPromotion` controls automatic promotion.

### Release Group Routes

Target route group:

```txt
/api/projects/:projectId/environments/:environmentId/release-groups
```

Routes:

| Method | Path | Permission | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/projects/:projectId/environments/:environmentId/release-groups` | `projects:view` or `logs:view` | List release groups. |
| `POST` | `/api/projects/:projectId/environments/:environmentId/release-groups` | `projects:deploy` | Create and dispatch release group. |
| `GET` | `/api/projects/:projectId/environments/:environmentId/release-groups/:releaseGroupId` | `projects:view` or `logs:view` | Read release group with service releases. |
| `POST` | `/api/projects/:projectId/environments/:environmentId/release-groups/:releaseGroupId/promote` | `projects:deploy` | Promote healthy or manually accepted partial release. |
| `POST` | `/api/projects/:projectId/environments/:environmentId/release-groups/:releaseGroupId/discard` | `projects:deploy` | Discard candidate release group. |
| `POST` | `/api/projects/:projectId/environments/:environmentId/release-groups/:releaseGroupId/cancel` | `projects:deploy` | Cancel queued/active service releases. |

Create body:

```json
{
  "commitSelection": {
    "web": "main",
    "api": "f00ba4"
  },
  "serviceIds": ["svc_web", "svc_api"],
  "buildServerId": "node_build",
  "deployServerId": "node_deploy"
}
```

Promote body:

```json
{
  "acceptPartialPromotionWarning": true
}
```

Promotion rules:

- If all required services are healthy, promotion can proceed without warning acceptance.
- If required services are pending, promotion is rejected.
- If required services failed, promotion is rejected unless `acceptPartialPromotionWarning` is true.
- On accepted partial promotion, API writes `manualPromotionWarningAcceptedAt`.
- API must never infer acceptance from a previous UI state. The promotion request must explicitly carry acceptance.

### Service Release Routes

Target route group:

```txt
/api/projects/:projectId/environments/:environmentId/release-groups/:releaseGroupId/service-releases
```

Routes:

| Method | Path | Permission | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/.../service-releases` | `logs:view` | List service releases. |
| `GET` | `/api/.../service-releases/:serviceReleaseId` | `logs:view` | Read one service release. |
| `GET` | `/api/.../service-releases/:serviceReleaseId/logs` | `logs:view` | Read logs. |
| `POST` | `/api/.../service-releases/:serviceReleaseId/retry` | `projects:deploy` | Retry one failed service release. |
| `POST` | `/api/.../service-releases/:serviceReleaseId/stop` | `projects:deploy` | Stop an actively running service release by user action. |

Failure rule:

- A failed service release is kept. Retry creates a new service release attempt or updates a retry attempt according to the chosen implementation, but the original failure logs remain available until retention cleanup.

### Route Routes

Target route group:

```txt
/api/projects/:projectId/environments/:environmentId/routes
```

Routes:

| Method | Path | Permission | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/projects/:projectId/environments/:environmentId/routes` | `projects:view` | List routes. |
| `POST` | `/api/projects/:projectId/environments/:environmentId/routes` | `domains:create` and `projects:edit` | Create route/hostname. |
| `PATCH` | `/api/projects/:projectId/environments/:environmentId/routes/:routeId` | `domains:edit` and `projects:edit` | Update route target. |
| `DELETE` | `/api/projects/:projectId/environments/:environmentId/routes/:routeId` | `domains:delete` and `projects:edit` | Delete route. |

Rules:

- `hostname` is globally unique.
- `targetType` is `service_release` or `static_response`.
- Promotion should update route targets as part of release activation.

## 8. Domain Routes

Route file: `apps/api/src/modules/domain/domain.routes.ts`

All current domain routes require auth.

### `POST /api/domains`

Current.

Permission: `domains:create`.

Body:

```json
{
  "domain": "app.example.com",
  "projectId": "project_123"
}
```

Current behavior note:

- Controller validates `projectId`, but `domainService.createDomain` currently creates the domain as unassigned. Project assignment is handled by project domain route or update route. v1.0 should either wire `projectId` here or reject it for clarity.

### `GET /api/domains`

Current.

Permission: `domains:view`.

Purpose:

- List domains.

### `GET /api/domains/:id/dns-records`

Current.

Permission: `domains:view`.

Purpose:

- Return expected A record and whether DNS was verified.

### `GET /api/domains/:id/status`

Current.

Permission: `domains:view`.

Purpose:

- Return domain status.

### `POST /api/domains/:id/retry`

Current.

Permission: `domains:retry`.

Purpose:

- Reset provisioning status and restart DNS/SSL checks.

### `PATCH /api/domains/:id`

Current.

Permission: `domains:edit`.

Purpose:

- Assign or detach domain from project.

Body:

```json
{
  "projectId": "project_123"
}
```

Rules:

- Syncs Caddy route when active deployment exists.
- Returns `502` when route sync fails.

### `DELETE /api/domains/:id`

Current.

Permission: `domains:delete`.

Purpose:

- Delete domain record and Caddy route.

Rules:

- If Caddy route removal fails, domain is not deleted and API returns `502`.

## 9. GitHub Routes

Route file: `apps/api/src/modules/github/github.routes.ts`

All current GitHub routes require auth.

### `GET /api/github/settings`

Current.

Permission: `github:view`.

Purpose:

- Return configured GitHub integration mode and masked secret state.

### `PUT /api/github/settings`

Current.

Permission: `github:edit`.

Purpose:

- Update manual token or managed connector mode settings.

Rules:

- Manual PAT and connector secret are not returned after save.

### `POST /api/github/test`

Current.

Permission: `github:view`.

Purpose:

- Test current GitHub configuration.

### `GET /api/github/repos`

Current.

Permission: `github:view`.

Purpose:

- List accessible repositories using manual token or managed connector.

### `GET /api/github/connect-url`

Current.

Permission: `github:connect`.

Purpose:

- Build redirect URL for managed connector setup.

### `PUT /api/github/connection`

Current.

Permission: `github:connect`.

Purpose:

- Save connector `connectionId` and `connectionSecret` after managed connection callback.

### `DELETE /api/github/connection`

Current.

Permission: `github:connect`.

Purpose:

- Disconnect managed connector.

## 10. Marketplace Routes

Route file: `apps/api/src/modules/marketplace/marketplace.routes.ts`

All current marketplace routes require auth.

### `GET /api/marketplace/templates`

Current.

Permission: `marketplace:view`.

Purpose:

- List template summaries.

### `GET /api/marketplace/templates/:slug`

Current.

Permission: `marketplace:view`.

Purpose:

- Return full template including compose file.

### `POST /api/marketplace/install`

Current.

Permission: `marketplace:install`.

Purpose:

- Install a marketplace template as a compose project and trigger initial deployment.

Body:

```json
{
  "templateSlug": "wordpress",
  "name": "wordpress",
  "domain": "wp.example.com",
  "environmentVariables": "KEY=value",
  "composeFile": "services: ...",
  "defaultDeployServerId": "node_123"
}
```

Shortcoming:

- v1.0 data model has `MarketplaceResource`, `BackupTarget`, `BackupPolicy`, and `BackupRun`, but public resource/backup routes are not implemented.

## 11. v1.0 Target Marketplace Resource Routes

Target route group:

```txt
/api/projects/:projectId/environments/:environmentId/resources
```

Routes:

| Method | Path | Permission | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/projects/:projectId/environments/:environmentId/resources` | `marketplace:view` | List environment resources. |
| `POST` | `/api/projects/:projectId/environments/:environmentId/resources` | `marketplace:install` | Create resource from template. |
| `GET` | `/api/projects/:projectId/environments/:environmentId/resources/:resourceId` | `marketplace:view` | Read resource. |
| `PATCH` | `/api/projects/:projectId/environments/:environmentId/resources/:resourceId` | `marketplace:install` | Update config/backup flag. |
| `DELETE` | `/api/projects/:projectId/environments/:environmentId/resources/:resourceId` | `marketplace:install` | Delete resource after confirmation. |

Backup target routes:

| Method | Path | Permission | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/backup-targets` | admin | List backup targets. |
| `POST` | `/api/backup-targets` | admin | Create backup target. |
| `PATCH` | `/api/backup-targets/:id` | admin | Update target. |
| `DELETE` | `/api/backup-targets/:id` | admin | Disable/delete target. |

Backup policy routes:

| Method | Path | Permission | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/projects/:projectId/environments/:environmentId/resources/:resourceId/backup-policies` | `marketplace:view` | List policies. |
| `POST` | `/api/projects/:projectId/environments/:environmentId/resources/:resourceId/backup-policies` | `marketplace:install` | Create policy. |
| `PATCH` | `/api/.../backup-policies/:policyId` | `marketplace:install` | Update schedule/retention. |
| `POST` | `/api/.../backup-policies/:policyId/run` | `marketplace:install` | Trigger manual backup. |
| `GET` | `/api/.../backup-policies/:policyId/runs` | `marketplace:view` | List runs. |

## 12. Server Node Routes

Route file: `apps/api/src/modules/server-node/server-node.routes.ts`

### `GET /api/server-nodes/addserver.sh`

Current.

Auth: none.

Purpose:

- Return server registration shell script.

Boundary:

- Script alone is not enough to register. It needs a one-time registration token.

### `POST /api/server-nodes/register`

Current.

Auth: one-time registration token in body.

Purpose:

- Register a worker/server node.

Body:

```json
{
  "token": "one-time-token",
  "name": "server-1",
  "workerUrl": "https://worker.example.com",
  "routingHost": "10.0.0.20",
  "capabilities": ["build", "deploy", "caddy"],
  "allowInsecureWorkerHttp": false,
  "version": "1.0.0"
}
```

Response includes secrets once:

- `workerId`
- `workerSigningSecret`
- `workerApiToken`

### `GET /api/server-nodes`

Current.

Auth: valid session.

Purpose:

- List server nodes with secrets masked.

### `POST /api/server-nodes/registration-tokens`

Current.

Auth: admin.

Purpose:

- Create a one-time registration token and add-server command.

### `PATCH /api/server-nodes/:id`

Current.

Auth: admin.

Purpose:

- Update name, worker URL, routing host, capabilities, insecure HTTP flag, version.

### `DELETE /api/server-nodes/:id`

Current.

Auth: admin.

Purpose:

- Remove server node and clear deployment defaults if needed.

### `POST /api/server-nodes/:id/test`

Current.

Auth: admin.

Purpose:

- Test worker connection.

## 13. Settings Routes

Route file: `apps/api/src/modules/settings/settings.routes.ts`

All settings routes require authenticated admin.

### `GET /api/settings/dashboard-domains`

Current.

Purpose:

- Read dashboard domain and wildcard domain settings with wildcard DNS checks.

### `PUT /api/settings/dashboard-domains`

Current.

Purpose:

- Apply dashboard Caddy domain config and persist settings.

### `GET /api/settings/deployment`

Current.

Purpose:

- Read default build/deploy server, registry settings, worker image.
- Registry password is masked as `registryPasswordSet`.

### `PUT /api/settings/deployment`

Current.

Purpose:

- Update default build/deploy server placement, registry credentials, and worker image.

Rules:

- Referenced server nodes must exist.
- Registry password remains unchanged when omitted.

## 14. Email Routes

Mounted at `/api/settings/email`.

All email routes require authenticated admin.

### `GET /api/settings/email`

Current.

Purpose:

- Return email settings with provider secrets masked.

### `PUT /api/settings/email`

Current.

Purpose:

- Update provider, sender, enabled flag, and provider config.

### `POST /api/settings/email/test`

Current.

Purpose:

- Send a test email.

## 15. Worker Callback Routes

Route file: `apps/api/src/modules/worker/worker.routes.ts`

All worker callback routes require:

- `Authorization: Bearer <workerApiToken>`
- `X-Glide-Worker-Id: <serverNodeId>`

### `POST /api/worker/heartbeat`

Current.

Purpose:

- Update server node heartbeat, version, and capabilities.

Body:

```json
{
  "version": "1.0.0",
  "capabilities": ["build", "deploy", "swarm", "caddy", "registry"]
}
```

### `GET /api/worker/jobs/:jobId`

Current legacy.

Purpose:

- Return a legacy deployment manifest to the assigned worker.

Rules:

- Worker must be assigned to build, deploy, or full phase.
- Job must be in the correct status for the requested phase.
- Git clone credentials may be included only for build/full phases.

### `GET /api/worker/jobs/:jobId/cancellation`

Current legacy.

Purpose:

- Tell worker whether cancellation was requested.

### `POST /api/worker/jobs/:jobId/status`

Current legacy.

Purpose:

- Accept worker status patch.

Body:

```json
{
  "status": "running",
  "commitSha": "abc123",
  "imageTag": "registry/glide-app:deployment",
  "containerName": "glide-app-project",
  "hostPort": 3002,
  "hostPorts": [3002],
  "runtimeHost": "10.0.0.20",
  "runtimePort": 3002,
  "resolvedCompose": "",
  "error": null,
  "finished": true
}
```

Rules:

- API rejects callbacks from unassigned workers.
- API ignores closed jobs by returning `409`.
- Running status wires Caddy reverse proxy and sends success email.
- Failed status sends failure email.

### `POST /api/worker/jobs/:jobId/logs`

Current legacy.

Purpose:

- Append legacy deployment log chunk and publish WebSocket event.

Body:

```json
{
  "chunk": "Installing dependencies..."
}
```

## 16. v1.0 Target Worker Callback Routes

Target route group:

```txt
/api/worker/service-releases
```

Routes:

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/worker/service-releases/:serviceReleaseId` | Return service release manifest. |
| `GET` | `/api/worker/service-releases/:serviceReleaseId/cancellation` | Return cancellation state. |
| `POST` | `/api/worker/service-releases/:serviceReleaseId/status` | Patch service release status. |
| `POST` | `/api/worker/service-releases/:serviceReleaseId/logs` | Append service release logs. |
| `POST` | `/api/worker/service-releases/:serviceReleaseId/health` | Report health-check result. |

Rules:

- Worker must be assigned to the service release.
- API updates release group status after each service release update.
- Failed service releases stay readable.
- Logs are retained according to environment retention.

## 17. WebSocket Route

### `/ws`

Current.

Auth: session cookie.

Client messages:

```json
{
  "type": "subscribe",
  "deploymentId": "deployment_123"
}
```

```json
{
  "type": "unsubscribe",
  "deploymentId": "deployment_123"
}
```

Server messages:

```json
{
  "type": "log",
  "deploymentId": "deployment_123",
  "chunk": "log text"
}
```

v1.0 target:

- Support `serviceReleaseId` subscriptions.
- Continue supporting legacy deployment subscriptions during migration.
- Use authorization checks before subscribing to a project-scoped stream.

## 18. Direct Worker Routes

These routes are served by `apps/worker`. They are not under `/api`.

All signed POST routes require:

- Raw JSON body.
- `X-Glide-Worker-Id`.
- `X-Glide-Timestamp`.
- `X-Glide-Nonce`.
- `X-Glide-Signature`.

### `GET /health`

Current.

Auth: none.

Returns worker health.

### `POST /jobs/run`

Current legacy.

Body:

```json
{
  "jobId": "deployment_123"
}
```

Purpose:

- Accept signed instruction to start a job.
- Worker fetches manifest from API before doing work.

### `POST /jobs/cleanup`

Current.

Body:

```json
{
  "projectId": "project_123"
}
```

Purpose:

- Cleanup Docker containers, volumes, and images labeled for a project.

### `POST /caddy/domain`

Current.

Body:

```json
{
  "domain": "app.example.com"
}
```

### `POST /caddy/reverse-proxy`

Current.

Body:

```json
{
  "domain": "app.example.com",
  "upstream": "10.0.0.20:3002",
  "projectId": "project_123"
}
```

### `POST /caddy/dashboard-domain`

Current.

Body:

```json
{
  "domain": "glide.example.com",
  "wildcardDomains": ["*.apps.example.com"],
  "apiUpstream": "api:3001",
  "dashboardUpstream": "web:80"
}
```

### `POST /caddy/remove-domain`

Current.

Body:

```json
{
  "domain": "app.example.com"
}
```

### `POST /network/public-ip`

Current.

Body:

```json
{}
```

Purpose:

- Resolve public IP from the worker node.

## 19. Route Shortcomings Summary

Current route gaps for v1.0:

- No release group public API routes.
- No service release public API routes.
- No v1.0 worker callback routes for service releases.
- Environment routes are read-only.
- Service routes are read-only.
- Route model has no public API.
- Marketplace resources and backup models have no public API.
- Log retention settings exist but have no mutation route and no cleanup route/job.
- WebSocket log streaming supports legacy deployment ids only.
- Project-scoped permissions exist but are not applied consistently to project routes.
- `POST /api/domains` accepts validation for project id but service currently creates standalone domains.

