# Glide Project Documentation

Glide is a self-hosted deployment platform for deploying GitHub repositories into Docker containers. The current product is focused on a small deployment dashboard, an Express API, PostgreSQL persistence, Docker-based build/runtime execution, and Caddy-backed custom domain/SSL checks.

This document describes the project as it exists in the codebase today. It is intended to be the first place to look before opening source files.

## 1. High-Level Architecture

Glide is a pnpm workspace with these main parts:

| Path              | Purpose                                                                                                                                          |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/web`        | React/Vite dashboard for creating projects, triggering deployments, viewing deployment logs, and seeing domain SSL state.                        |
| `apps/api`        | Express API. Owns HTTP routes, validation, database access, signed deployment dispatch, DNS checks, and Caddy config updates.                    |
| `apps/worker`     | Express worker that accepts signed deployment jobs, verifies freshness/nonces, runs Docker deployments, and reports status/logs back to the API. |
| `apps/github-connector` | Standalone Next.js GitHub App connector intended for Vercel or a central server, separate from the self-hosted Compose stack.            |
| `packages/shared` | Shared TypeScript types and logger used by API, web, and worker.                                                                                 |
| `packages/marketplace` | Local Docker Compose marketplace template catalog.                                                                                        |
| `packages/config` | Shared TypeScript config files.                                                                                                                  |
| `prisma`          | Prisma schema that mirrors the database shape. Runtime database access currently uses `pg` and handwritten SQL, not Prisma Client.               |
| `infra/docker`    | Dockerfiles for API, web, worker, and JavaScript runtime images.                                                                                 |
| `infra/gateway`   | Caddy gateway config. Generated site configs are imported from `infra/gateway/generated`.                                                        |
| `storage`         | Runtime directories for repos, builds, logs, certs, and app volumes.                                                                             |
| `scripts`         | Linux bootstrap script for Docker and Compose setup.                                                                                             |

The local Docker Compose stack runs PostgreSQL, Caddy, API, worker, and web.

## 2. Runtime Services

### Web

Package: `@glide/web`

The dashboard is a single React app in `apps/web/src/app.tsx`. It talks to the API using:

```ts
const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3001";
```

It polls projects, domains, and deployment logs every second. The current UI supports:

- Creating a project from a GitHub repository URL.
- Connecting GitHub with manual PAT mode or managed connector mode.
- Choosing accessible GitHub repositories from the project create flow.
- Setting project name, primary domain, root directory, build command, start command, environment variables, and container port.
- Adding custom domains as standalone records or assigning them to a project.
- Assigning multiple custom domains to one project, detaching domains from projects, retrying domain provisioning, and deleting domains.
- Viewing counts for projects, running deployments, live deployments, failed deployments, domains, assigned domains, and active SSL domains.
- Viewing latest deployment status and logs.
- Viewing per-project Caddy access analytics.
- Triggering redeployments.
- Deleting projects.
- Viewing custom domain DNS and SSL check status.

### API

Package: `@glide/api`

The API is an Express server created in `apps/api/src/app.ts` and started from `apps/api/src/index.ts`.

Startup flow:

1. Load env from `apps/api/.env` if present, otherwise root `.env`.
2. Ensure required PostgreSQL enums/tables exist through `ensureDatabaseSchema()`.
3. Start Express on `API_HOST` and `API_PORT`.

Global middleware order:

1. CORS middleware.
2. `OPTIONS *` handler.
3. JSON body parser.
4. Request logger.
5. `/api` routes.
6. Not-found middleware.
7. Error middleware.

Successful responses use this shape:

```json
{
  "success": true,
  "data": {}
}
```

Errors use this shape:

```json
{
  "error": "Message"
}
```

### Worker

Package: `@glide/worker`

The worker exposes `POST /jobs/run` and only accepts signed requests from the API. Each request must include `X-Glide-Worker-Id`, `X-Glide-Timestamp`, `X-Glide-Nonce`, and `X-Glide-Signature`; the signature covers method, path, timestamp, nonce, and raw request body. The worker rejects stale timestamps, replayed nonces, unknown worker ids, invalid signatures, and bodies that are not shaped as `{ "jobId": "..." }`.

After accepting a job, the worker fetches the job manifest from `GET /api/worker/jobs/:jobId` using `GLIDE_WORKER_API_TOKEN`, verifies the API still considers the job runnable, runs the Docker deployment, and reports status/logs through `/api/worker/jobs/:jobId/status` and `/api/worker/jobs/:jobId/logs`.

Important current-state note: files named `domain-provisioning.worker.ts` and `ssl-monitor.worker.ts` still live inside the API module and have TODO comments saying they should move to the worker.

### GitHub Connector

Package: `@glide/github-connector`

`apps/github-connector` is a separate Next.js app for the managed GitHub connection path. It is designed to be deployed independently from a self-hosted Glide instance, for example on Vercel or a small central server. The connector owns the GitHub App private key, creates short-lived installation tokens, lists installation repositories, and authenticates Glide instances with a `connectionId` plus `connectionSecret`.

The connector exposes:

- `GET /` for a simple landing page.
- `GET /api/health`.
- `GET /connect` to create a connector session and redirect to GitHub App installation.
- `GET /api/github/callback` to consume the GitHub install callback and redirect back to the originating Glide dashboard.
- `POST /api/repos`, `POST /api/token`, and `POST /api/disconnect` for connected Glide instances.

The connector stores connection state in `CONNECTOR_DATABASE_URL`, intended for a Neon/PostgreSQL database. It does not store GitHub installation tokens.

### GitHub Private Repository Access

Self-hosted Glide supports two private repository modes:

| Mode      | Behavior                                                                                                                                   |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `manual`  | Operator stores a fine-grained GitHub PAT in Glide settings. The token is used for repo listing, detection, and clone credentials.         |
| `managed` | Operator connects through the central GitHub connector. Glide stores connector credentials and asks the connector for short-lived tokens. |
| `none`    | Public GitHub repositories continue to work without credentials.                                                                           |

Manual mode has no central dependency. Managed mode has the easiest UX because operators do not need to create their own GitHub App, but the self-hosted instance depends on the hosted connector.

Secrets are masked in API responses:

- Manual PATs are stored but never returned.
- Connector secrets are stored but never returned.
- GitHub installation tokens are temporary and are not stored in the database.

The deployment manifest may include `cloneToken` and `cloneTokenExpiresAt` for GitHub projects. The worker transforms HTTPS GitHub clone URLs into authenticated clone URLs only inside the clone command and redacts the token from streamed clone logs.

### Caddy

Caddy imports generated configs:

```caddyfile
{
	email {$ADMIN_EMAIL:admin@example.com}
}

import /etc/caddy/sites/*.caddy
```

The API writes generated site files via `caddyService`, validates the full Caddy config, and reloads Caddy using:

```txt
docker exec <CADDY_CONTAINER_NAME> caddy validate --config <CADDY_CONFIG_PATH>
docker exec <CADDY_CONTAINER_NAME> caddy reload --config <CADDY_CONFIG_PATH>
```

For domain SSL activation checks, the generated config responds with `"SSL Active"`. After a deployment reaches `running`, the worker callback path rewrites the project domain config to reverse proxy through Caddy to the selected runtime host port and enables per-project JSON access logs.

## 3. Database Model

The Prisma schema is in `prisma/schema.prisma`. The runtime tables are also created manually in `apps/api/src/database/schema.ts`.

### User

Fields:

- `id`: string primary key.
- `name`: required string.
- `email`: unique required string.
- `passwordHash`: required string, mapped to the existing `password` database column.
- `avatar`: optional string.
- `role`: string, defaults to `user`.
- `createdAt`, `updatedAt`: timestamps.

Behavior:

- The one-time root setup flow creates the first user with role `admin`.
- A partial unique index prevents more than one `admin` user.
- Passwords are stored as versioned `scrypt` hashes. Plain-text passwords are never returned.
- Returned user records omit the password.

### Session

Fields:

- `id`: string primary key.
- `userId`: foreign key to `User`, cascade delete.
- `tokenHash`: SHA-256 hash of an opaque session token, unique.
- `expiresAt`: session expiry timestamp.
- `createdAt`, `lastSeenAt`, `revokedAt`: timestamps.

Behavior:

- The API sends the opaque token only in an HttpOnly, SameSite=Lax cookie.
- The raw session token is not stored in the database.
- Login, logout, and password change endpoints use this table.
- Password changes revoke existing sessions and issue a fresh session.

### Domain

Fields:

- `id`: string primary key.
- `domain`: unique hostname.
- `projectId`: optional foreign key to `Project`. A project can have many custom domain records.
- `status`: `pending`, `validating_dns`, `generating_ssl`, `active`, `failed`, `domain_not_found`.
- `sslStatus`: `pending`, `requesting`, `active`, `failed`.
- `dnsResolved`: boolean.
- `httpsReachable`: boolean.
- `lastError`: optional string.
- `createdAt`, `updatedAt`: timestamps.

Domain provisioning status flow:

```txt
pending
  -> validating_dns
  -> domain_not_found

pending
  -> validating_dns
  -> generating_ssl
  -> active

pending
  -> validating_dns
  -> generating_ssl
  -> failed
```

### Project

Fields:

- `id`: string primary key.
- `name`: project display name.
- `repositoryUrl`: GitHub repository URL.
- `rootDirectory`: relative path inside repo, default `"."`.
- `buildCommand`: default `"npm run build"`.
- `startCommand`: default `"npm run start"`.
- `environmentVariables`: newline-separated `KEY=value` entries.
- `port`: container port, default `3000`.
- `domain`: unique domain. If omitted, generated from project name and `DEPLOYMENT_BASE_DOMAIN`.
- `deployments`: relation to deployments.
- `domains`: custom domain records assigned to the project.
- `createdAt`, `updatedAt`: timestamps.

### Deployment

Fields:

- `id`: string primary key.
- `projectId`: project foreign key, cascade delete.
- `status`: `queued`, `cloning`, `building`, `deploying`, `running`, `failed`, `stopped`.
- `commitSha`: resolved Git commit.
- `imageTag`: currently the runtime Node image, for example `node:22-alpine`.
- `containerName`: Docker container name.
- `hostPort`: selected localhost port.
- `logs`: accumulated deployment/runtime logs.
- `error`: optional failure message.
- `createdAt`, `updatedAt`, `finishedAt`: timestamps.

Deployment status flow:

```txt
queued -> cloning -> building -> deploying -> running
queued -> cloning/building/deploying -> failed
```

## 4. API Reference

Base URL locally:

```txt
http://localhost:3001/api
```

### Health

#### `GET /api`

Returns API health.

Response:

```json
{
  "success": true,
  "data": {
    "service": "api",
    "status": "ok"
  }
}
```

#### `GET /api/health`

Same health controller as `GET /api`.

### Auth

#### `GET /api/auth/status`

Returns whether root setup is still required and, if a valid session cookie is present, the current user.

Response:

```json
{
  "success": true,
  "data": {
    "needsSetup": false,
    "user": {
      "id": "cm...",
      "name": "Ada Lovelace",
      "email": "ada@example.com",
      "avatar": null,
      "role": "admin",
      "createdAt": "2026-05-23T10:00:00.000Z",
      "updatedAt": "2026-05-23T10:00:00.000Z"
    }
  }
}
```

#### `POST /api/auth/setup`

Creates the one-time root account. This endpoint only succeeds when there are no users.

Request body:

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
- `429`: too many setup attempts.

#### `POST /api/auth/login`

Verifies email/password, creates a session, and sends the session token in an HttpOnly cookie.

Request body:

```json
{
  "email": "ada@example.com",
  "password": "long-strong-password"
}
```

Responses:

- `200`: authenticated.
- `400`: validation error.
- `401`: invalid email or password.
- `429`: too many login attempts.

#### `POST /api/auth/logout`

Revokes the current session and clears the session cookie.

#### `POST /api/auth/password`

Changes the signed-in user's password. Requires the current password and a valid session cookie.

Request body:

```json
{
  "currentPassword": "old-long-strong-password",
  "newPassword": "new-long-strong-password"
}
```

Responses:

- `200`: password changed and session rotated.
- `400`: validation error.
- `401`: missing session or incorrect current password.
- `429`: too many password change attempts.

### Users

#### `POST /api/users`

Disabled for public use. Account creation is handled by `POST /api/auth/setup` until a full admin user-management flow exists.

Responses:

- `403`: user creation is handled by the root setup flow.

#### `GET /api/users`

Returns all users ordered newest first. Requires an authenticated `admin` session.

#### `GET /api/users/:id`

Returns one user by id. Requires an authenticated `admin` session.

Responses:

- `200`: user found.
- `400`: missing id.
- `401`: missing or non-admin session.
- `404`: user not found.

### Projects

All project endpoints require a valid authenticated session cookie. Unsafe methods also reject untrusted browser origins.

#### `POST /api/projects`

Creates a project and immediately starts an initial deployment.

Request body:

```json
{
  "name": "next-app",
  "repositoryUrl": "https://github.com/acme/next-app",
  "rootDirectory": ".",
  "buildCommand": "npm run build",
  "startCommand": "npm run start",
  "environmentVariables": "NEXT_PUBLIC_API_URL=https://example.com\nNODE_ENV=production",
  "port": 3000,
  "domain": "next-app.example.com"
}
```

Required:

- `name`
- `repositoryUrl`

Optional defaults:

- `rootDirectory`: `"."`
- `buildCommand`: `"npm run build"`
- `startCommand`: `"npm run start"`
- `environmentVariables`: `""`
- `port`: `3000`
- `domain`: generated as `<slugified-name>.<DEPLOYMENT_BASE_DOMAIN>`

Validation:

- `repositoryUrl` must be a GitHub HTTPS URL or GitHub SSH URL:
  - `https://github.com/owner/repo`
  - `https://github.com/owner/repo.git`
  - `git@github.com:owner/repo`
  - `git@github.com:owner/repo.git`
- `rootDirectory` must be a safe relative path. It cannot contain `..`, backslashes, or unsafe characters.
- `port` must be an integer from `1` to `65535`.
- `environmentVariables` must be newline-separated `KEY=value` lines. Blank lines and comments starting with `#` are ignored.
- Environment variable keys must match `[A-Za-z_][A-Za-z0-9_]*`.
- `domain` must be a hostname with no protocol, path, query string, or hash.

Responses:

- `201`: project created and deployment queued/started.
- `400`: validation error.
- `401`: missing or invalid session.
- `403`: untrusted request origin.
- `409`: project domain already exists.

Project response:

```json
{
  "success": true,
  "data": {
    "id": "project_...",
    "name": "next-app",
    "repositoryUrl": "https://github.com/acme/next-app",
    "rootDirectory": ".",
    "buildCommand": "npm run build",
    "startCommand": "npm run start",
    "environmentVariables": "",
    "port": 3000,
    "domain": "next-app.localhost",
    "url": "http://next-app.localhost",
    "latestDeployment": {
      "id": "deployment_...",
      "status": "queued",
      "commitSha": null,
      "imageTag": null,
      "containerName": null,
      "hostPort": null,
      "url": null,
      "error": null,
      "createdAt": "2026-05-23T10:00:00.000Z",
      "updatedAt": "2026-05-23T10:00:00.000Z",
      "finishedAt": null
    },
    "createdAt": "2026-05-23T10:00:00.000Z",
    "updatedAt": "2026-05-23T10:00:00.000Z"
  }
}
```

Important current behavior:

- Before a deployment has a host port, `url` points to the Caddy domain URL.
- After a deployment has a host port, `url` becomes `http://localhost:<hostPort>`.
- In that same case, the returned `domain` field is replaced with `localhost:<hostPort>` rather than the stored project domain.

#### `GET /api/projects`

Returns all projects ordered newest first. Each project includes its latest deployment summary.

#### `POST /api/projects/:id/deployments`

Creates a new deployment for the project and starts it asynchronously.

Responses:

- `201`: deployment created.
- `400`: missing project id.
- `404`: project not found.

#### `DELETE /api/projects/:id`

Deletes a project. Deployment rows are removed by the database cascade. Custom domain records assigned to the project are detached and become standalone domain records. The API also best-effort removes the runtime container and Docker volumes labeled for that project.

Responses:

- `200`: project deleted.
- `400`: missing project id.
- `404`: project not found.

#### `GET /api/projects/:id/deployments`

Returns all deployments for a project ordered newest first.

Current behavior:

- This endpoint does not check whether the project exists. If the id has no deployments, it returns an empty array.

#### `GET /api/projects/:id/analytics`

Returns recent Caddy access log entries for the project, newest first. The optional `limit` query parameter accepts `1` through `500` and defaults to `100`.

Each entry includes:

- `host`
- `path`
- `status`
- `latency`
- `ip`
- `userAgent`
- `timestamp`

#### `GET /api/projects/:id/deployments/:deploymentId`

Returns a deployment by deployment id.

Responses:

- `200`: deployment found.
- `400`: missing deployment id.
- `404`: deployment not found.

Current behavior:

- The lookup uses only `deploymentId`; it does not verify that the deployment belongs to `:id`.

Deployment response:

```json
{
  "success": true,
  "data": {
    "id": "deployment_...",
    "projectId": "project_...",
    "status": "running",
    "commitSha": "abc123",
    "imageTag": "node:22-alpine",
    "containerName": "glide-app-project_...",
    "hostPort": 3002,
    "url": "http://localhost:3002",
    "logs": "...",
    "error": null,
    "createdAt": "2026-05-23T10:00:00.000Z",
    "updatedAt": "2026-05-23T10:01:00.000Z",
    "finishedAt": "2026-05-23T10:01:00.000Z"
  }
}
```

### Domains

All domain endpoints require a valid authenticated session cookie. Unsafe methods also reject untrusted browser origins.

#### `POST /api/domains`

Creates a custom domain record and starts DNS/SSL provisioning.

Request body:

```json
{
  "domain": "app.example.com",
  "projectId": "project_..."
}
```

`projectId` is optional. When provided, the domain is assigned to that project. Multiple domain records can point to the same project.

Validation:

- Domain is required.
- Domain is lowercased and converted to ASCII using `domainToASCII`.
- Protocols such as `https://` are rejected.
- Paths, query strings, hashes, and backslashes are rejected.
- Trailing dot is removed.
- Final value must be a valid hostname.

Responses:

- `201`: domain created.
- `400`: validation error.
- `401`: missing or invalid session.
- `403`: untrusted request origin.
- `409`: domain already exists.
- `404`: project id was provided but no matching project exists.

#### `GET /api/domains`

Returns all domain records ordered newest first.

#### `GET /api/domains/:id/status`

Returns one domain status record.

Responses:

- `200`: domain found.
- `400`: missing id.
- `401`: missing or invalid session.
- `404`: domain not found.

#### `GET /api/domains/:id/dns-records`

Returns the DNS records the user should configure at their DNS provider.

Response shape:

```json
{
  "domain": "app.example.com",
  "expectedIp": "203.0.113.10",
  "records": [
    {
      "type": "A",
      "name": "app.example.com",
      "value": "203.0.113.10"
    }
  ],
  "verified": false
}
```

Responses:

- `200`: domain found.
- `400`: missing id.
- `401`: missing or invalid session.
- `404`: domain not found.

#### `PATCH /api/domains/:id`

Assigns a domain to a project or detaches it from any project.

Request body:

```json
{
  "projectId": "project_..."
}
```

Use `null` or an empty string to detach the domain.

Responses:

- `200`: domain updated.
- `400`: missing id or validation error.
- `404`: domain or project not found.

#### `POST /api/domains/:id/retry`

Resets a domain to pending state and starts provisioning again.

Reset behavior:

- `status`: `pending`
- `sslStatus`: `pending`
- `dnsResolved`: `false`
- `httpsReachable`: `false`
- `lastError`: `null`

Responses:

- `200`: reset and retry started.
- `400`: missing id.
- `404`: domain not found.

#### `DELETE /api/domains/:id`

Deletes a domain record. If a generated Caddy site config exists for the domain, the API removes it and reloads Caddy best-effort.

Responses:

- `200`: domain deleted.
- `400`: missing id.
- `404`: domain not found.

## 5. Deployment System

Deployment orchestration is in `apps/api/src/modules/project/project.service.ts` and `docker-deployment.service.ts`.

When a project is created or redeployed:

1. A `Deployment` row is created with status `queued`.
2. `startDeployment()` launches `runDeployment()` in the background using `void ...catch(...)`.
3. Status changes to `cloning`.
4. A clean Docker volume is created for the deployment.
5. A temporary Node container clones the GitHub repo into `/workspace/app`.
6. The commit SHA is written to `/workspace/commit-sha`.
7. Status changes to `building`.
8. A temporary Node container installs dependencies and runs the build command.
9. Status changes to `deploying`.
10. Any old runtime container for the project is removed.
11. Glide finds an available localhost port starting at `DEPLOYMENT_HOST_PORT_START`, but never below `3001`.
12. A runtime Node container starts with the project volume mounted.
13. Glide checks whether the container is still running after startup.
14. Status changes to `running`, `hostPort`, `containerName`, and `finishedAt` are saved.
15. Docker logs are followed and appended to the deployment row.

The deployment uses one configured Node image for clone, build, and run:

```txt
DEPLOYMENT_NODE_IMAGE default: node:22-alpine
```

Dependency installation logic:

- If the root directory has a lockfile/package file, install there.
- Otherwise, if repo root has a lockfile/package file, install at repo root.
- `pnpm-lock.yaml` -> `pnpm install --frozen-lockfile`
- `yarn.lock` -> `yarn install --frozen-lockfile`
- `package-lock.json` -> `npm ci`
- Otherwise -> `npm install`

Runtime environment passed to deployment containers:

- User-provided environment variables.
- `PORT=<project.port>`
- `HOSTNAME=0.0.0.0`
- `NEXT_TELEMETRY_DISABLED=1`
- `BUILD_COMMAND=<project.buildCommand>` during build.
- `START_COMMAND=<project.startCommand>` during runtime.

Docker naming:

- Deployment volume: `glide-repo-<projectId>-<deploymentId>`
- Runtime container: `glide-app-<projectId>`
- Builder container: `glide-builder-<deploymentId>`

Current limitations:

- Deployment containers are exposed by localhost host ports.
- Deployments run inside the API process, so API restarts interrupt background orchestration/log streaming.
- There is no queue, concurrency limit, cancellation endpoint, or cleanup job for old Docker volumes.

## 6. Domain and SSL System

Domain provisioning is in `apps/api/src/modules/domain`.

When a domain is created or retried:

1. The domain record is set to DNS validation state.
2. `dnsService.verifyDomain()` resolves A records and CNAME records.
3. The expected IP comes from `SERVER_PUBLIC_IP` if set; otherwise `PUBLIC_IP_LOOKUP_URL` is used.
4. The domain is verified only when its A records include the expected IP.
5. If DNS fails, status becomes `domain_not_found` and `lastError` says the A record must point to the expected IP.
6. If DNS passes, Caddy config is generated for the domain.
7. Caddy config is validated and reloaded.
8. `sslMonitorWorker.waitForSsl()` repeatedly requests `https://<domain>/`.
9. If HTTPS responds with a status below 500, the domain becomes `active`.
10. If the max attempts are exhausted, the domain becomes `failed`.

SSL check settings:

- `SSL_POLL_INTERVAL_MS`, default `5000`.
- `SSL_MAX_ATTEMPTS`, default `24`.
- `DNS_TIMEOUT_MS`, default `5000`.

Current domain generated config:

```caddyfile
example.com {
	respond "SSL Active"
}
```

Reverse proxy config helper:

```caddyfile
example.com {
	reverse_proxy <upstream>
}
```

## 7. Environment Variables

The API loads `.env` from `apps/api/.env` if present, otherwise from the root `.env`.

| Variable                              | Default                                                          | Used by                | Purpose                                                                                                                          |
| ------------------------------------- | ---------------------------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                        | none                                                             | API, Compose           | PostgreSQL connection string. Required for API database access.                                                                  |
| `API_HOST`                            | `0.0.0.0`                                                        | API                    | Express bind host.                                                                                                               |
| `API_PORT`                            | `3001`                                                           | API                    | Express port.                                                                                                                    |
| `CORS_ORIGINS`                        | empty                                                            | API                    | Optional comma-separated browser origins allowed to send credentialed API requests. Same-host origins are allowed automatically. |
| `AUTH_SESSION_DAYS`                   | `7`                                                              | API                    | Number of days before auth sessions expire.                                                                                      |
| `ADMIN_EMAIL`                         | `admin@example.com`                                              | Caddy                  | Email for Caddy ACME config.                                                                                                     |
| `CADDY_HTTP_PORT`                     | `80` in Compose                                                  | Compose                | Host HTTP port mapped to Caddy port 80.                                                                                          |
| `CADDY_HTTPS_PORT`                    | `443` in Compose                                                 | Compose                | Host HTTPS port mapped to Caddy port 443.                                                                                        |
| `SERVER_PUBLIC_IP`                    | empty                                                            | API domain checks      | Expected public IP. If empty, API fetches it.                                                                                    |
| `PUBLIC_IP_LOOKUP_URL`                | `https://api.ipify.org`                                          | API domain checks      | URL used to discover public IP.                                                                                                  |
| `GITHUB_CONNECTOR_URL`                | empty                                                            | API                    | Default managed GitHub Connector URL.                                                                                            |
| `GITHUB_CONNECTOR_STATE_SECRET`       | empty                                                            | API                    | Secret used to sign managed connector return state. Falls back to worker secrets if unset.                                        |
| `GITHUB_API_TIMEOUT_MS`               | `5000`                                                           | API                    | Timeout for GitHub and connector API calls.                                                                                      |
| `CADDY_SITES_DIR`                     | `infra/gateway/generated` locally, `/etc/caddy/sites` in Compose | API                    | Directory where generated `.caddy` files are written.                                                                            |
| `CADDY_ACCESS_LOGS_DIR`               | `CADDY_SITES_DIR/access-logs` locally, `/etc/caddy/sites/access-logs` in Compose | API, Caddy config      | Directory where Caddy writes per-project JSON access logs.                                                                       |
| `CADDY_CONTAINER_NAME`                | `glide-caddy`                                                    | API                    | Container name used for `docker exec` reloads.                                                                                   |
| `CADDY_CONFIG_PATH`                   | `/etc/caddy/Caddyfile`                                           | API                    | Caddy config path inside Caddy container.                                                                                        |
| `CADDY_UPSTREAM_HOST`                 | `host.docker.internal`                                           | API                    | Hostname used inside generated reverse proxy configs to reach published deployment ports.                                         |
| `DEPLOYMENT_REPOS_DIR`                | `storage/repos`                                                  | API                    | Configured but not central to current Docker volume deployment flow.                                                             |
| `DEPLOYMENT_DOCKER_NETWORK`           | `glide_default`                                                  | API                    | Configured but not currently used by deployment service.                                                                         |
| `DEPLOYMENT_NODE_IMAGE`               | `node:22-alpine`                                                 | Worker                 | Docker image used to clone, build, and run apps.                                                                                 |
| `DEPLOYMENT_HOST_PORT_START`          | `3001`                                                           | Worker                 | First host port to try for deployed apps.                                                                                        |
| `DEPLOYMENT_BASE_DOMAIN`              | `localhost`                                                      | API                    | Base domain used when project domain is omitted.                                                                                 |
| `DEPLOYMENT_PUBLIC_PORT`              | `80`                                                            | API                    | Port appended to Caddy project URLs when not 80.                                                                                 |
| `WORKER_HOST`                         | `0.0.0.0`                                                        | Worker                 | Worker bind host.                                                                                                                |
| `WORKER_PORT`                         | `3002`                                                           | Worker                 | Worker HTTP port for signed API run requests.                                                                                    |
| `GLIDE_API_URL`                       | `http://localhost:3001`                                          | Worker                 | API base URL used for manifest/status/log callbacks.                                                                             |
| `GLIDE_WORKER_URL`                    | `http://localhost:3002`                                          | API                    | Worker base URL used for signed run requests.                                                                                    |
| `GLIDE_WORKER_ID`                     | `worker_local`                                                   | API, worker            | Worker identity included in signed requests and callbacks.                                                                       |
| `GLIDE_WORKER_VERSION`                | `dev`                                                            | Worker                 | Optional version string reported in Settings -> Servers heartbeats.                                                              |
| `GLIDE_WORKER_SIGNING_SECRET`         | none                                                             | API, worker            | HMAC secret for signed API-to-worker requests. Use a long random value.                                                          |
| `GLIDE_WORKER_API_TOKEN`              | none                                                             | API, worker            | Bearer token used by the worker when calling API worker endpoints.                                                               |
| `GLIDE_WORKER_REQUEST_TIMEOUT_MS`     | `5000`                                                           | API                    | Timeout for API-to-worker run requests.                                                                                          |
| `GLIDE_WORKER_API_REQUEST_TIMEOUT_MS` | `5000`                                                           | Worker                 | Timeout for worker-to-API manifest/status/log requests.                                                                          |
| `SSL_POLL_INTERVAL_MS`                | `5000`                                                           | API                    | Delay between HTTPS checks.                                                                                                      |
| `SSL_MAX_ATTEMPTS`                    | `24`                                                             | API                    | Max HTTPS checks before SSL failure.                                                                                             |
| `DNS_TIMEOUT_MS`                      | `5000`                                                           | API                    | DNS lookup timeout.                                                                                                              |
| `VITE_API_URL`                        | empty                                                            | Web                    | Optional API URL compiled into the web app. When empty, the browser uses the current hostname on port `3001`.                    |
| `LOG_LEVEL`                           | `info`                                                           | Shared logger          | Use `debug` for debug logging.                                                                                                   |
| `NODE_ENV`                            | none                                                             | Shared logger, runtime | Production logger defaults to JSON.                                                                                              |

## 8. Commands

Root commands:

```bash
pnpm install
pnpm dev
pnpm build
pnpm typecheck
pnpm lint
```

App-specific commands:

```bash
pnpm --filter @glide/web dev
pnpm --filter @glide/api dev
pnpm --filter @glide/worker dev
pnpm --filter @glide/github-connector dev
pnpm --filter @glide/shared build
```

Docker Compose:

```bash
docker compose up --build
docker compose ps
docker compose logs -f
docker compose down
```

Linux setup:

```bash
scripts/setup-linux.sh
scripts/setup-linux.sh --no-start
scripts/setup-linux.sh --no-docker-install
```

## 9. Docker Compose Stack

Compose services:

- `postgres`: PostgreSQL 17 Alpine, database/user/password all `glide`.
- `caddy`: Caddy 2.8 Alpine, container name `glide-caddy`, imports generated site configs.
- `api`: builds from `infra/docker/api.Dockerfile`, mounts Docker socket and storage dirs, depends on PostgreSQL, Caddy, and worker.
- `worker`: builds from `infra/docker/worker.Dockerfile`, listens on port `3002`, and mounts the Docker socket for deployment execution.
- `web`: builds static Vite output and serves it with Nginx on host port `5173`.

Default local URLs:

- Web: `http://localhost:5173`
- API: `http://localhost:3001`
- Caddy HTTP: `http://localhost`
- Caddy HTTPS: `https://localhost`

## 10. Coding System and Conventions

These are the conventions used by the current code.

### Language and Module Style

- TypeScript everywhere.
- ESM modules: package files use `"type": "module"`.
- Runtime imports include `.js` extensions in TypeScript source, for example `import { routes } from "./routes/index.js";`.
- Shared package exports types and helpers from `packages/shared/src/index.ts`.
- Prefer explicit type aliases near the feature that owns them.

### API Module Pattern

Each API feature is organized as a module:

```txt
module/
  module.routes.ts
  module.controller.ts
  module.service.ts
  module.repository.ts
  module.validation.ts
  module.types.ts
```

Responsibilities:

- `routes`: Express route declarations only.
- `controller`: HTTP parameter/body handling, response status codes, and calling validation/service functions.
- `validation`: normalize and validate unknown request input.
- `service`: business logic, orchestration, async work, and response mapping.
- `repository`: direct SQL and database row operations.
- `types`: module-specific record/input/patch types.

### Response Mapping

Database records store `Date` objects. API responses convert dates to ISO strings in service-layer mapper functions.

Examples:

- `toDomainResponse()`
- `toProjectResponse()`
- `toDeploymentResponse()`
- `toDeploymentSummary()`

### Database Access

- The API uses `pg.Pool` directly.
- `query<T>()` wraps `pool.query<T>()` and returns rows only.
- Repositories use parameterized SQL with `$1`, `$2`, etc.
- SQL identifiers match Prisma table names with quoted PascalCase tables: `"User"`, `"Domain"`, `"Project"`, `"Deployment"`.
- Startup schema creation is idempotent through `CREATE TYPE ... EXCEPTION WHEN duplicate_object` and `CREATE TABLE IF NOT EXISTS`.

### Validation Style

Validation functions accept `unknown` and return discriminated results:

```ts
type ValidationResult =
  | { success: true; data: Input }
  | { success: false; error: string };
```

Controllers send `400` responses for validation failures and return early.

### Error Handling

- Controllers use `try/catch` and call `next(error)`.
- The global error middleware logs the error and returns `500`.
- Expected business errors are returned directly from controllers:
  - `400` for missing/invalid input.
  - `404` for missing records.
  - `409` for uniqueness conflicts.
- Background deployment/domain failures are stored in the relevant database row and logged.

### Logging

The shared logger supports `debug`, `info`, `warn`, and `error`.

Default behavior:

- `LOG_LEVEL=debug` enables debug logs; otherwise minimum level is info.
- `NODE_ENV=production` logs JSON.
- Non-production logs pretty console output.
- `Error` objects are normalized with name, message, and stack.

### Frontend Style

- React state lives inside `App`.
- Data loading is done with `fetch`.
- API payloads are typed locally as `ApiSuccess<T>` and `ApiError`.
- The app polls every second instead of using WebSockets or server-sent events.
- CSS is plain CSS in `apps/web/src/styles.css`.
- Shared API-facing types come from `@glide/shared`.

### Formatting and Build

- TypeScript config is shared from `packages/config`.
- There is no ESLint setup in the current repo. `lint` scripts currently run `tsc --noEmit`.
- Root `build`, `typecheck`, and `lint` run recursively across workspaces.

## 11. Important Current Gaps

These are not criticisms; they are useful facts for future work.

- Auth protects root setup, login, logout, user reads, password changes, project APIs, and domain APIs.
- Worker app is not yet connected to deployment/domain queues.
- Project deployments do not update Caddy reverse proxy configs.
- `DEPLOYMENT_DOCKER_NETWORK` and `DEPLOYMENT_REPOS_DIR` are configured but mostly unused by the current deployment path.
- No automated tests are present.
- No migration workflow is wired into runtime; startup creates/patches tables manually.
- Deployment log polling is database-backed and happens every second from the web app.
- Deployment lookup by `deploymentId` does not verify ownership by `projectId`.

## 12. Where to Change Things

Use this map when adding features:

| Task                       | Start here                                                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Add an API endpoint        | Add route/controller/service/repository code inside the owning module in `apps/api/src/modules`.                                           |
| Add a project field        | Update Prisma schema, startup schema SQL, project types, validation, repository SQL, service mappers, shared types, and web UI if visible. |
| Add a deployment status    | Update `packages/shared`, Prisma enum, startup SQL enum, backend flow, and frontend labels/styles.                                         |
| Change deployment behavior | `apps/api/src/modules/project/docker-deployment.service.ts` and `project.service.ts`.                                                      |
| Change domain provisioning | `apps/api/src/modules/domain/domain-provisioning.worker.ts`, `dns.service.ts`, `ssl-monitor.worker.ts`, and `caddy.service.ts`.            |
| Change dashboard behavior  | `apps/web/src/app.tsx` and `apps/web/src/styles.css`.                                                                                      |
| Change logging             | `packages/shared/src/logger.ts` and API logger config.                                                                                     |
| Change container setup     | `docker-compose.yml` and files in `infra/docker`.                                                                                          |
