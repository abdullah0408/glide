# Glide

Glide is a self-hosted deployment platform for shipping GitHub repositories into Docker containers with a small dashboard, an Express API, a signed deployment worker, PostgreSQL persistence, and Caddy-backed domain/SSL checks.

The project is designed for operators who want a lightweight deployment control plane they can run on their own machine or server. It currently focuses on Node-style applications, simple GitHub repository deployments, live deployment logs, custom project domains, and a security model where the API sends signed jobs to a worker instead of allowing arbitrary worker access.

## Highlights

- React and Vite dashboard for project creation, redeploys, deployment status, and logs.
- Express API with authentication, project, deployment, domain, user, health, and worker endpoints.
- One-time root setup flow with HttpOnly cookie sessions.
- Worker service that accepts HMAC-signed deployment jobs from the API.
- Docker-based clone, build, and runtime execution.
- PostgreSQL persistence for users, sessions, projects, deployments, and domains.
- Caddy gateway support for generated domain configs and SSL readiness checks.
- Per-project Caddy access analytics for host, path, status, latency, IP, user-agent, and timestamp.
- Private GitHub repository support through manual tokens or the standalone managed GitHub connector.
- Docker Compose marketplace templates through `packages/marketplace`.
- pnpm workspace with shared TypeScript types and shared TypeScript configuration.
- Docker Compose stack for local or server deployment.

## Repository Layout

```txt
apps/
  api/        Express API, auth, projects, domains, worker callbacks
  github-connector/
              Standalone Next.js GitHub App connector for managed private repo access
  web/        React/Vite dashboard
  worker/     Signed deployment worker

packages/
  marketplace/ Local Docker Compose marketplace template catalog
  shared/     Shared TypeScript types and logger
  config/     Shared TypeScript config

infra/
  docker/     Dockerfiles for API, web, worker, and JS runtime
  gateway/    Caddy config and generated site imports

prisma/       Prisma schema that mirrors the database model
scripts/      Linux setup helper
storage/      Runtime repos, builds, certs, logs, and app volumes
docs/         Deeper architecture and security documentation
```

## Tech Stack

- TypeScript
- React 19
- Vite
- Express
- PostgreSQL
- `pg`
- Prisma schema for database modeling
- Docker and Docker Compose
- Caddy
- pnpm workspaces

Runtime database access currently uses handwritten SQL through `pg`. The Prisma schema is kept as a clear database model, but Prisma Client is not the runtime data layer.

Layer boundaries are enforced with `pnpm check:layers`. See `docs/LAYER_BOUNDARIES.md` for the allowed dependencies between the web, API, worker, connector, shared, and marketplace layers.

## Prerequisites

For local development:

- Node.js 22 or newer
- pnpm 9.15.4 or compatible
- Docker with Docker Compose
- PostgreSQL, either local or via Docker Compose

For real deployments:

- A Linux server is recommended.
- Docker must be available to the API/worker deployment path.
- The Caddy container must be reachable by the API for config validation and reloads.
- Public domains must point their A record to the expected server IP.

## Quick Start With Docker Compose

The fastest way to run the full stack is Docker Compose.

```bash
cp .env.example .env
docker compose up --build
```

Default local URLs:

| Service             | URL                                                |
| ------------------- | -------------------------------------------------- |
| Web dashboard       | `http://localhost:5173`                            |
| API                 | `http://localhost:3001`                            |
| Worker              | `http://localhost:3002` inside the Compose network |
| Caddy HTTP gateway  | `http://localhost`                                 |
| Caddy HTTPS gateway | `https://localhost`                                |

When the dashboard opens for the first time, Glide asks you to create the root admin account. After setup, you can create a project from a GitHub repository URL and Glide will start an initial deployment.

Useful Compose commands:

```bash
docker compose ps
docker compose logs -f
docker compose logs -f api worker
docker compose down
```

To remove the database and Caddy volumes as well:

```bash
docker compose down -v
```

## Local Development

Install dependencies:

```bash
pnpm install
```

Create local environment values:

```bash
cp .env.example .env
```

Start all workspace development processes:

```bash
pnpm dev
```

Or start services individually:

```bash
pnpm dev:web
pnpm dev:api
pnpm dev:worker
```

Other root commands:

```bash
pnpm build
pnpm typecheck
pnpm lint
```

The `lint` scripts currently run TypeScript checking. There is no ESLint setup in this repository yet.

## Environment Variables

The API loads `.env` from `apps/api/.env` if it exists, otherwise from the repository root `.env`. The worker follows the same pattern with `apps/worker/.env` and then the root `.env`.

Important variables:

| Variable                      | Purpose                                                                                       |
| ----------------------------- | --------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                | PostgreSQL connection string for the API.                                                     |
| `API_HOST` / `API_PORT`       | API bind address and port.                                                                    |
| `WORKER_HOST` / `WORKER_PORT` | Worker bind address and port.                                                                 |
| `GLIDE_API_URL`               | API base URL used by the worker.                                                              |
| `GLIDE_WORKER_URL`            | Worker base URL used by the API.                                                              |
| `GLIDE_WORKER_ID`             | Worker identity included in signed requests.                                                  |
| `GLIDE_WORKER_VERSION`        | Optional version string shown in Settings -> Servers.                                         |
| `GLIDE_WORKER_SIGNING_SECRET` | HMAC secret used for API-to-worker job requests. Use a long random value outside development. |
| `GLIDE_WORKER_API_TOKEN`      | Bearer token used by the worker when calling API worker endpoints.                            |
| `CORS_ORIGINS`                | Optional comma-separated list of browser origins allowed for credentialed API requests.       |
| `AUTH_SESSION_DAYS`           | Number of days before auth sessions expire.                                                   |
| `DEPLOYMENT_NODE_IMAGE`       | Node image used to clone, build, and run project deployments.                                 |
| `DEPLOYMENT_HOST_PORT_START`  | First host port Glide tries for deployed applications.                                        |
| `DEPLOYMENT_BASE_DOMAIN`      | Base domain used when a project domain is omitted.                                            |
| `DEPLOYMENT_PUBLIC_PORT`      | Public gateway port used when building project URLs.                                          |
| `SERVER_PUBLIC_IP`            | Expected public IP for domain validation.                                                     |
| `PUBLIC_IP_LOOKUP_URL`        | Fallback URL used to discover the server public IP.                                           |
| `GITHUB_CONNECTOR_URL`        | Optional default URL for the managed Glide GitHub Connector.                                  |
| `GITHUB_CONNECTOR_STATE_SECRET` | HMAC secret used to sign managed connector return state.                                    |
| `GITHUB_API_TIMEOUT_MS`       | Timeout for GitHub and connector API calls.                                                   |
| `CADDY_SITES_DIR`             | Directory where generated Caddy site files are written.                                       |
| `CADDY_ACCESS_LOGS_DIR`       | Directory where Caddy writes per-project JSON access logs.                                    |
| `CADDY_CONTAINER_NAME`        | Caddy container name used for validation/reload commands.                                     |
| `CADDY_CONFIG_PATH`           | Caddy config path inside the Caddy container.                                                 |
| `CADDY_UPSTREAM_HOST`         | Hostname Caddy uses to reach published deployment ports. Defaults to `host.docker.internal`.  |
| `SSL_POLL_INTERVAL_MS`        | Delay between HTTPS readiness checks.                                                         |
| `SSL_MAX_ATTEMPTS`            | Maximum HTTPS checks before marking SSL failed.                                               |
| `DNS_TIMEOUT_MS`              | DNS lookup timeout for domain validation.                                                     |
| `VITE_API_URL`                | Optional API URL compiled into the web app.                                                   |
| `LOG_LEVEL`                   | Set to `debug` for debug logs.                                                                |
| `NODE_ENV`                    | Production mode switches logger output to JSON.                                               |

For Compose, several service-to-service values are injected directly by `docker-compose.yml`. For host-based development, make sure `DATABASE_URL`, `GLIDE_API_URL`, and `GLIDE_WORKER_URL` point to services reachable from your machine.

## GitHub Private Repositories

Glide supports public GitHub repositories without configuration. For private repositories, open **Settings -> GitHub** and choose one of two modes.

### Manual Token Mode

Manual mode keeps everything inside the self-hosted Glide instance. Paste a fine-grained GitHub personal access token with:

- Repository metadata: read-only.
- Repository contents: read-only.
- Access to the repositories you want Glide to deploy.

Glide stores the token in its local `AppSetting` JSON and never returns it through the API after saving. The dashboard only shows whether a token is set. During deployment, the API passes the token to the worker in the signed job manifest, and the worker uses it only to build an authenticated GitHub clone URL inside the clone command. The authenticated URL is not used in log titles.

### Managed Connector Mode

Managed mode uses a central Glide-owned GitHub App connector. This is the easiest flow for open-source users because each operator does not need to create and maintain their own GitHub App.

The self-hosted dashboard redirects to the connector at:

```txt
<connector-url>/connect?instanceUrl=...&returnUrl=...&state=...
```

The connector starts the GitHub App installation flow, receives GitHub's callback, links the installation to the originating self-hosted Glide instance, and redirects back with a one-time connection id and secret. Glide stores those credentials locally and uses them to ask the connector for repository lists and short-lived installation tokens.

The connector never exposes the GitHub App private key to self-hosted instances. Installation tokens come from GitHub, are short-lived, and are not stored in Glide's database.

The connector app lives in `apps/github-connector` and is intentionally standalone. It has its own Next.js package, Dockerfile, and Compose file so it can be deployed separately, for example on Vercel or a central server. Its GitHub App needs read-only repository metadata and contents permissions.

## How Glide Deploys a Project

Glide can deploy on the local server or on registered remote servers. In Settings -> Servers, generate an add-server command and run it on the new machine. The script installs Docker, starts the Glide worker plus Caddy, registers the node with one-time credentials, and begins sending heartbeats.

When a project is created or redeployed:

1. The API creates a deployment row with status `queued`.
2. The API resolves the build server and deploy server from the manual request, project defaults, or global defaults.
3. The API sends a signed `POST /jobs/run` request to the selected worker.
4. The worker verifies the request signature, timestamp, nonce, worker id, and body.
5. The worker fetches the deployment manifest from the API. The API only returns a manifest to a worker assigned to that phase.
6. If the repository needs private access, the API resolves a manual token or short-lived connector token and includes it in the build manifest.
7. A temporary container clones the GitHub repository.
8. Glide resolves the commit SHA and stores it with the deployment.
9. A temporary container installs dependencies and runs the build command.
10. For cross-server Git deploys, the build worker packages the result into a Docker image and pushes it to the configured registry.
11. The deploy worker pulls the image when needed, removes any existing runtime container for the project, and starts the new container.
12. The worker reports the host port. The API stores the runtime host from the deploy server and rewrites main Caddy to proxy the project domain to that server and port.
13. Logs are appended back to the deployment record.
14. The dashboard polls the API and shows the latest status and logs.

Supported repository URL formats:

```txt
https://github.com/owner/repo
https://github.com/owner/repo.git
git@github.com:owner/repo
git@github.com:owner/repo.git
```

Dependency installation is selected from the detected lockfile:

| File                  | Install command                  |
| --------------------- | -------------------------------- |
| `pnpm-lock.yaml`      | `pnpm install --frozen-lockfile` |
| `yarn.lock`           | `yarn install --frozen-lockfile` |
| `package-lock.json`   | `npm ci`                         |
| No supported lockfile | `npm install`                    |

The project form supports:

- Project name
- GitHub repository URL
- GitHub repository picker when a GitHub connection is configured
- Root directory
- Build command
- Start command
- Environment variables
- Container port

Environment variables are newline-separated `KEY=value` entries. Blank lines and comment lines beginning with `#` are ignored.

## Domains and SSL

Glide can create domain records through the API and monitor their DNS/SSL state.

The domain flow is:

1. Normalize and validate the hostname.
2. Resolve A and CNAME records.
3. Compare A records against `SERVER_PUBLIC_IP`, or the IP returned by `PUBLIC_IP_LOOKUP_URL`.
4. Write a generated Caddy site config.
5. Validate and reload Caddy.
6. Poll HTTPS until the domain is reachable or the retry limit is exhausted.

Current domain statuses:

- `pending`
- `validating_dns`
- `generating_ssl`
- `active`
- `failed`
- `domain_not_found`

The web dashboard can add, assign, detach, retry, and delete domains while showing DNS/SSL state.

## API Overview

Local API base URL:

```txt
http://localhost:3001/api
```

Main route groups:

| Route group       | Purpose                                                               |
| ----------------- | --------------------------------------------------------------------- |
| `GET /api`        | API health check.                                                     |
| `GET /api/health` | API health check.                                                     |
| `/api/auth/*`     | Setup, login, logout, password change, auth status.                   |
| `/api/users/*`    | Admin user reads. Public user creation is disabled.                   |
| `/api/projects/*` | Project creation, listing, deletion, redeploys, and deployment reads. |
| `/api/domains/*`  | Domain creation, listing, update, status, retry, and deletion.        |
| `/api/worker/*`   | Worker manifest, status, and log callback endpoints.                  |

Successful API responses use:

```json
{
  "success": true,
  "data": {}
}
```

Error responses use:

```json
{
  "error": "Message"
}
```

Read [docs/PROJECT.md](docs/PROJECT.md) for a detailed API reference with request and response examples.

## Authentication

Glide uses a one-time setup flow for the first admin user. Sessions are stored as opaque tokens in HttpOnly cookies:

- Raw session tokens are sent only to the browser.
- The database stores SHA-256 token hashes.
- Passwords are stored as versioned `scrypt` hashes.
- Password changes revoke existing sessions and issue a fresh session.
- Project and domain APIs require an authenticated session.
- Admin user read APIs require an authenticated admin session.

## Worker Security Model

The worker does not trust a request just because it can reach the worker.

Every API-to-worker deployment request includes:

- `X-Glide-Worker-Id`
- `X-Glide-Timestamp`
- `X-Glide-Nonce`
- `X-Glide-Signature`

The signature covers:

```txt
HTTP method
URL path
timestamp
nonce
raw request body
```

The worker rejects:

- Missing signature headers
- Unknown worker ids
- Invalid signatures
- Stale timestamps
- Replayed nonces
- Invalid request bodies
- Jobs the API does not still consider runnable

For multi-server installs, each registered node has its own signing secret and callback token. Worker callbacks include `X-Glide-Worker-Id`, and the API only returns manifests, accepts logs, or accepts status updates when that worker is assigned to the deployment phase.

Read [docs/WORKER_API_SECURITY.md](docs/WORKER_API_SECURITY.md) for the full signing model.

## Database Model

Core tables:

| Table        | Purpose                                                       |
| ------------ | ------------------------------------------------------------- |
| `User`       | Root/admin and future user accounts.                          |
| `Session`    | Hashed auth sessions.                                         |
| `AppSetting` | Dashboard, deployment, registry, and integration settings.     |
| `ServerNode` | Registered build/deploy workers and per-node credentials.      |
| `ServerRegistrationToken` | One-time tokens used by `addserver.sh`.             |
| `Project`    | Deployable GitHub repositories and deployment settings.       |
| `Deployment` | Deployment lifecycle, logs, container, port, and error state. |
| `Domain`     | Custom domain DNS and SSL state.                              |

The API creates and patches the required schema on startup through `apps/api/src/database/schema.ts`. The Prisma schema in `prisma/schema.prisma` mirrors the same model for documentation and future migration work.

## Linux Server Setup Helper

The repository includes a setup script for fresh Linux machines:

```bash
scripts/setup-linux.sh
```

Options:

```bash
scripts/setup-linux.sh --no-start
scripts/setup-linux.sh --no-docker-install
scripts/setup-linux.sh --help
```

The script installs common dependencies, installs Docker where possible, and can start the Compose stack.

## Security Notes

Glide runs untrusted repository code in Docker containers and mounts the Docker socket for deployment orchestration. Treat the host as sensitive infrastructure.

Recommended precautions:

- Use long random values for `GLIDE_WORKER_SIGNING_SECRET` and `GLIDE_WORKER_API_TOKEN`.
- Use a long random value for `GITHUB_CONNECTOR_STATE_SECRET` before enabling managed GitHub connector mode.
- Run Glide on infrastructure dedicated to deployments.
- Keep the worker private whenever possible by using a private network, VPN, or firewall rules.
- Use HTTPS between API, worker, dashboard, and public domains in production.
- Do not expose PostgreSQL, Docker, or internal worker endpoints to the public internet.
- Review project environment variables before deployment because they are passed to runtime containers.
- Treat GitHub personal access tokens, connector secrets, and email provider API keys as sensitive database contents.
- Keep Docker, Node images, and base system packages updated.

This project is still early-stage. Review the known limitations before using it for production workloads.

## Known Limitations

- Project deployment reverse proxying through Caddy exists as a helper but is not fully wired into the deployment flow.
- There is no deployment queue, concurrency limit, cancellation endpoint, or cleanup job for old Docker volumes.
- Deployments are optimized for Node-style projects.
- Private repository cloning requires HTTPS GitHub URLs; SSH URLs remain useful for public or separately authenticated environments.
- The managed connector is a central dependency by design. Manual token mode has no central dependency.
- Automated tests are not present yet.
- Database migrations are not wired in; startup currently creates or patches tables manually.
- Deployment logs are stored in the database and polled by the dashboard.

## Troubleshooting

If the dashboard cannot reach the API:

- Confirm the API is running on `http://localhost:3001`.
- Confirm `VITE_API_URL` is correct if you built the web app with a custom API URL.
- Check `CORS_ORIGINS` when using non-localhost browser origins.

If deployments fail while cloning or building:

- Confirm Docker is running.
- Confirm the API/worker can access the Docker socket.
- Confirm the repository URL is a supported GitHub URL.
- Confirm the project root directory exists inside the repository.
- Check deployment logs in the dashboard and service logs with `docker compose logs -f api worker`.

If deployed apps start but are unreachable:

- Check the deployment `hostPort`.
- Confirm the app listens on `0.0.0.0` and respects the `PORT` environment variable.
- Confirm no firewall is blocking the selected host port.

If domain validation fails:

- Confirm the domain A record points to `SERVER_PUBLIC_IP`.
- Confirm the public server accepts traffic on the configured Caddy ports.
- Check Caddy logs and generated files under `infra/gateway/generated`.

## Documentation

- [Project documentation](docs/PROJECT.md): architecture, API reference, database model, environment variables, deployment/domain flows, and coding conventions.
- [Worker API security guide](docs/WORKER_API_SECURITY.md): HMAC signing, timestamp checks, nonce replay protection, and worker trust boundaries.

## Contributing

The codebase is organized by feature and package. A good first pass before changing behavior is:

1. Read [docs/PROJECT.md](docs/PROJECT.md).
2. Find the owning app or package under `apps/` or `packages/`.
3. Follow the existing module pattern for routes, controllers, validation, services, repositories, and shared types.
4. Run `pnpm typecheck` before opening a change.

When adding a project field, update the database schema, startup SQL, API validation, repository queries, service mappers, shared types, and dashboard UI together.

When adding a deployment status, update shared types, database enums, backend status transitions, and frontend labels/styles together.

## License

Glide is released under the [Glide Personal Use License 1.0](LICENSE).

The software is free for personal, non-commercial use only. Corporate,
organizational, paid, revenue-generating, resale, SaaS, consulting, client, or
other monetary-benefit use requires a separate written commercial license.

Modified versions are covered by the same restrictions. Copies and modified
versions must keep the license, copyright notice, original origin attribution,
and a notice of meaningful changes.

This is a custom source-available license, not an open-source license.
