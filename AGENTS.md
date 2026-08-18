# Glide Engineering Guide

This file applies to the entire repository. A nested `AGENTS.md` may add stricter
rules for its directory, but it must not weaken these rules.

## Project intent

Glide is a self-hosted deployment platform. This branch is a production-grade
rewrite, not a line-for-line port of the legacy implementation.

Optimize for:

1. Correctness and recoverability.
2. Simple, explicit architecture.
3. Strong type safety at every process boundary.
4. Operational visibility.
5. Focused tests that protect meaningful behavior.

Use the legacy project only to discover required product behavior. Do not copy
its architecture blindly. In particular, do not recreate overlapping deployment
models or in-memory, fire-and-forget deployment workflows.

## Working principles

- Prefer the smallest design that preserves the system's invariants.
- Keep related behavior together in vertical feature modules.
- Do not introduce a service, package, abstraction, or dependency for a
  hypothetical future requirement.
- Make invalid states difficult to represent with types, schemas, constraints,
  and explicit state transitions.
- Treat questions as read-only requests. Do not change files unless the user asks
  for a change.
- Before editing, inspect the affected module, its callers, its tests, and any
  closer `AGENTS.md`.
- Preserve unrelated user changes. Do not commit, push, force-push, or perform a
  destructive Git operation unless explicitly requested.
- If an ambiguity changes a public contract, data model, security boundary, or
  irreversible migration, ask before choosing. Otherwise, make the narrowest
  reasonable assumption and state it.

## Target architecture

Use a pnpm workspace with these boundaries:

```text
apps/
  web/                 React control-panel application
  control-plane/       Fastify API and background-job entrypoints
  agent/               Node daemon that executes work on deployment hosts
  github-app/          Optional independently deployed GitHub integration

packages/
  contracts/           Cross-process schemas and inferred DTO types
  database/            Drizzle schema, migrations, client, and DB primitives
  config/              Typed environment configuration
  observability/       Logging, tracing, and metrics bootstrap
  testkit/             Shared test factories and infrastructure helpers

tests/
  e2e/                 Production-stack Playwright scenarios
  smoke/               Small post-deployment checks
  fixtures/            Example applications and build fixtures

infra/
  compose/             Local and test orchestration
  docker/              Production image definitions
  caddy/               Gateway configuration and support files
  monitoring/          Dashboards and collector configuration

docs/
  architecture/        Current architecture documentation
  adr/                 Architecture decision records
  runbooks/             Operational and recovery procedures
  threat-model/         Trust boundaries and abuse cases
```

Do not create generic `utils`, `helpers`, `common`, or repository-wide `types`
dumping grounds. Put code in the feature that owns it. Promote code to a shared
package only after at least two real consumers need the same behavior and sharing
does not couple their internals.

### Process boundaries

- `apps/control-plane` is a modular monolith with two entrypoints:
  - `api.ts` serves HTTP and realtime connections.
  - `jobs.ts` performs durable background work and reconciliation.
- The API and job processes share feature modules, but they can be deployed and
  scaled independently.
- Only the control plane may access PostgreSQL.
- The agent never imports Drizzle, reads the control-plane database, or owns
  product truth. It executes leased tasks and reports observations.
- The web app and GitHub integration communicate through documented contracts.
- An app may depend on a package. An app must never import another app's source.

Allowed shared-package dependencies should remain acyclic:

```text
contracts       -> no application or database dependencies
database        -> config and observability only when necessary
config          -> schema/runtime libraries only
observability   -> config and telemetry libraries only
testkit         -> production packages as required by tests
```

`contracts` must never expose database row types. Wire contracts are Zod
schemas with types inferred from those schemas; do not maintain parallel manual
interfaces.

## Technology baseline

- An active Node.js LTS release, pinned for local development and CI.
- pnpm workspaces; Turborepo may orchestrate and cache workspace tasks.
- Strict TypeScript with no `any`.
- Fastify for the control-plane HTTP server.
- PostgreSQL and Drizzle for persistence and committed migrations.
- Graphile Worker for durable PostgreSQL-backed jobs.
- React, Vite, Tailwind CSS, and TanStack Query for the web app.
- Zustand only for genuine client-side state, not server-cache duplication.
- Zod for runtime validation and inferred contracts.
- Vitest, React Testing Library, Testcontainers, and Playwright for testing.
- Pino-compatible structured logs and OpenTelemetry instrumentation.
- Docker BuildKit for image builds and Caddy's Admin API for route
  reconciliation.

Do not add Redis, Kafka, Kubernetes, Temporal, or another stateful platform
dependency until a measured requirement justifies its operational cost.

## TypeScript rules

- Enable the strictest practical compiler options, including unchecked-index and
  exact-optional-property checks.
- Never use `any`. Use `unknown` at untrusted boundaries and narrow it through a
  schema or type guard.
- Prefer inferred types. Export a named type when it communicates a domain concept
  or forms part of a public boundary.
- Avoid casting. A cast must be local, justified by an invariant TypeScript cannot
  express, and preferably covered by a test.
- Do not use non-null assertions to hide missing-state bugs.
- Model closed state sets with discriminated unions or database-backed enums.
- Prefer exhaustive switches for workflow states.
- Use `satisfies` when checking a value without widening its inferred type.
- Do not write one-line wrapper functions whose only purpose is a cast.
- Generated files are never edited manually.

Use `kebab-case` filenames. React components and exported classes use
`PascalCase`; functions and variables use `camelCase`; constants use `UPPER_CASE`
only when they are true process-wide constants.

## Control-plane modules

Organize backend behavior by domain, not technical layer:

```text
apps/control-plane/src/modules/releases/
  release.model.ts
  release.policy.ts
  release.repository.ts
  release.service.ts
  release.routes.ts
  release.jobs.ts
  release.events.ts
  release.unit.test.ts
  release.integration.test.ts
```

Keep a module flat until its size makes subdirectories clearer. Do not create
`domain/application/infrastructure` nesting preemptively.

- Route handlers authenticate, authorize, validate, call a use case, and map the
  result. They contain no business rules.
- Services own use cases and transaction boundaries.
- Repositories and queries are owned by their module. Do not create a generic base
  repository or one interface per table.
- Database row types must not escape into HTTP, agent, or event contracts.
- Cross-module behavior goes through the owning module's public service or a
  documented event, never a deep import into its internals.
- Use an intentional module entrypoint for cross-module imports. Within a module,
  prefer direct imports so dependency cycles stay visible.
- Domain errors are typed and mapped to transport responses in one place.

## Canonical deployment language

Use one deployment model throughout the database, API, jobs, agent, UI, logs, and
documentation:

- `Project`: product/application owned by a user or workspace.
- `Environment`: an independently promotable target such as production or preview.
- `Service`: one deployable component of a project.
- `Release`: one requested deployment of an environment.
- `ServiceRelease`: build and deployment state for one service in a release.
- `RuntimeRevision`: an immutable running revision on a node.
- `Route`: desired hostname/path routing to a logical service.
- `ReleaseEvent`: append-only release timeline entry.
- `AgentTask`: durable, leased instruction for a node.

Do not introduce a second `Deployment` aggregate. Do not maintain parallel
`Domain` and `Route` sources of truth.

Promotion atomically changes the environment's active release. A reconciler then
derives and applies routing from database state. Individual request handlers must
not mutate Caddy configuration directly.

Workflow transitions must be explicit and validated. At minimum, design for:

- retry and duplicate delivery;
- cancellation;
- process and node restarts;
- stale callbacks;
- partial service failure;
- rollback;
- concurrent promotion attempts.

## Database and migrations

- The database is the source of truth for desired and observed control-plane
  state.
- Every schema change is represented by a committed Drizzle migration.
- Production and CI apply migrations with `pnpm db:migrate:deploy`.
- Never use `drizzle-kit push` or application-startup schema patches outside an
  explicitly disposable development database.
- Never edit a migration after it has been merged or deployed; add a corrective
  migration.
- Use foreign keys, unique constraints, checks, and indexes to enforce invariants
  that PostgreSQL can enforce reliably.
- Use `timestamptz` for instants and JSONB only for genuinely flexible data.
- Store money, sizes, counters, and timestamps in lossless types. Do not depend on
  JavaScript floating-point values for exact quantities.
- Name indexes and constraints when their purpose is not obvious.
- Keep state mutation and durable work publication atomic. Enqueue the job in the
  same database transaction or use a transactional outbox; never dual-write and
  hope both operations succeed.
- Use explicit SQL when leases, locks, or reconciliation queries need semantics
  Drizzle's query API cannot express clearly. Keep that SQL local, parameterized,
  and tested.

Every migration must be tested from an empty database. Risky migrations also need
an upgrade test from the latest released schema with representative data.

## Jobs, events, and reconciliation

- No detached promises or in-memory queues for work that must survive a restart.
- Job handlers are idempotent and safe under at-least-once delivery.
- Give externally triggered operations an idempotency key.
- Persist important workflow events before broadcasting them to clients.
- Retries use bounded exponential backoff and distinguish retryable from terminal
  failures.
- Reconcilers compare desired state with observed state and converge safely. They
  must tolerate being interrupted at any line.
- Cleanup is conservative: identify owned resources through stable Glide labels,
  and never delete an unowned Docker resource.
- Recurring work must be registered centrally and observable by name.

## Agent protocol and execution safety

The agent initiates outbound communication with the control plane. A task includes
an ID, idempotency key, attempt, lease owner, lease expiry, desired-state version,
and typed payload.

The agent must:

- authenticate with a scoped, rotatable node credential;
- heartbeat and report capabilities;
- claim and renew task leases;
- emit ordered progress and log events;
- honor cancellation;
- report completion idempotently;
- allow safe recovery when a lease expires.

Never interpolate user-controlled values into shell command strings. Prefer
`spawn`/`execFile` with an explicit argument array. Validate repository URLs,
paths, image references, hostnames, ports, and Docker identifiers before use.

All created images, containers, networks, and volumes must carry stable ownership
labels including relevant project, environment, service, release, runtime, and
node identifiers. Secret values must use build/runtime secret mechanisms and must
not be written into images, build arguments, logs, or task payloads unless the
protocol explicitly encrypts them.

## Web application

Organize UI code by feature. A feature may contain its route, components, query
definitions, mutations, and tests. Move a component to `components/` only when it
is genuinely shared.

- Server state belongs in TanStack Query.
- Zustand is limited to local cross-component UI state.
- Components do not call `fetch` directly. Use the typed API client.
- Validate untrusted server data at the client boundary when it can arrive from a
  version-skewed or external source.
- Make loading, empty, error, retry, cancellation, and stale-data states explicit.
- Preserve URL-addressable navigation for selected projects, environments,
  releases, and filters.
- Meet basic accessibility requirements: semantic controls, labels, focus
  handling, keyboard operation, and useful error messages.
- Tests should interact with the UI as a user would, not assert component
  implementation details.

## API and compatibility

- Validate every request boundary: parameters, query, headers, body, webhooks, and
  agent messages.
- Define response schemas as well as request schemas.
- Authentication is not authorization. Check resource-level permission in the
  owning use case.
- Use stable error codes for programmatic clients and safe messages for users.
- Paginate unbounded collections.
- Do not silently change an existing public contract. Update the schema, client,
  tests, and documentation together.
- Webhook endpoints verify signatures, enforce replay protection where supported,
  and handle duplicate delivery idempotently.
- Realtime messages carry typed envelopes and sequence information where ordering
  matters. Realtime delivery is an optimization, not the sole record of state.

## Security and secrets

- Never commit or log credentials, session tokens, webhook secrets, private keys,
  database URLs, or decrypted secret values.
- Keep `.env.example` limited to documented placeholders.
- Parse and validate environment variables once during process startup; feature
  code receives typed configuration.
- Encrypt stored secrets with versioned key metadata so rotation is possible.
- Store credential hashes rather than plaintext whenever verification does not
  require recovery of the original value.
- Use least-privilege credentials for users, agents, GitHub integrations, the
  database, and Docker access.
- Treat repository contents, Dockerfiles, build output, archives, callback URLs,
  and remote-agent messages as untrusted input.
- Protect against path traversal, archive traversal, SSRF, command injection,
  malicious redirects, and unbounded log or payload sizes.
- Security-sensitive mutations must create an audit record.

## Observability

- Emit structured logs. Do not build primary log messages through string
  concatenation.
- Include correlation IDs and relevant project, environment, release, service,
  task, and node IDs when available.
- Record state transitions and external-operation duration without recording
  secrets.
- Expose health separately from readiness.
- Readiness must reflect whether the process can serve its role, including required
  database or queue connectivity.
- Instrument API latency, job latency and retries, queue depth, deployments,
  builds, agent heartbeats, routing reconciliation, and failure counts.
- User-visible failures need a stable error/event identifier that can be correlated
  with logs.

## Testing strategy

Tests should protect behavior and failure recovery, not implementation details.

### Unit tests

Co-locate `*.unit.test.ts` or `*.unit.test.tsx` with production code. Focus on:

- state machines and policies;
- authorization;
- parsers and validation;
- route derivation;
- retry and idempotency decisions;
- secret redaction and security-critical helpers.

### Integration tests

Use `*.integration.test.ts` with real PostgreSQL through Testcontainers and real
migrations. Prefer real module composition over mocking internal layers. Cover:

- transactions and constraints;
- API behavior through Fastify injection;
- job enqueueing and execution;
- leases and concurrency;
- migrations and representative queries.

Agent integration tests may use Docker for a small set of purposeful fixtures:
successful build, failed build, cancellation, restart/retry, health failure, and
cleanup. Do not create a slow Docker test for every branch of ordinary logic.

### End-to-end tests

Keep Playwright tests in `tests/e2e`. Run against production builds and a disposable
stack. Maintain a small set of golden workflows:

1. Set up/authenticate.
2. Create a project, environment, and service.
3. Deploy and observe progress.
4. Promote and verify routed traffic.
5. Deploy a second release and roll back.
6. Recover from an interrupted job or lost agent.
7. Back up and restore once those features exist.

Do not pursue 100% global coverage. Require strong coverage for release
transitions, authorization, task leasing, promotion, reconciliation, and secret
handling. Add a regression test when it protects a stable contract or meaningful
failure mode, not merely to increase the test count.

## Required workspace commands

Once the workspace is scaffolded, the root `package.json` must provide these
stable commands so local development and CI use the same entrypoints:

```text
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test:unit
pnpm test:integration
pnpm test:e2e
pnpm build
pnpm check
```

`pnpm check` should run all fast, non-environmental merge checks. Docker-heavy and
browser-heavy suites may remain separate CI stages.

For a change, run the narrowest relevant test during development, then run all
affected package checks before handoff. Run repository-wide checks when changing
shared contracts, database schema, build tooling, or cross-cutting configuration.
If a required check cannot run, report exactly what was skipped and why.

## Documentation and decisions

- Keep comments focused on intent, invariants, and non-obvious operational
  constraints. Do not narrate obvious code.
- Update comments when behavior changes.
- Add an ADR for a durable architectural decision: new process boundary, stateful
  dependency, public protocol, persistence strategy, or security model.
- Add or update a runbook when introducing an operation that an administrator may
  need to diagnose, recover, rotate, restore, or roll back.
- Update architecture diagrams and contracts in the same change that invalidates
  them.

## Definition of done

A change is complete when:

- behavior and ownership live in the correct module;
- inputs and outputs are typed and runtime-validated at trust boundaries;
- database invariants and migrations are explicit;
- durable work is retryable, idempotent, and restart-safe;
- authorization, secret handling, and audit impact were considered;
- focused tests cover the important success and failure paths;
- affected lint, typecheck, test, and build commands pass;
- operational signals and user-facing errors are sufficient to diagnose failure;
- relevant documentation, examples, and comments are current;
- no unrelated files or dependencies were changed.
