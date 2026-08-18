# ADR 0001: Use Drizzle for PostgreSQL access

- Status: Accepted
- Date: 2026-08-19

## Context

Glide's control plane will use PostgreSQL for product state, durable work, task
leases, and reconciliation. These workflows need strongly typed ordinary CRUD
alongside explicit PostgreSQL queries for locking, concurrency, and operational
recovery.

Only the control plane may access the product database. Cross-process contracts
remain Zod schemas and must not expose database row types.

## Decision

Use Drizzle ORM with the `pg` driver. Keep schema definitions and committed SQL
migrations in `packages/database`. Use Drizzle's query API for ordinary access
and parameterized SQL for database-specific behavior that is clearer in SQL.

Apply committed migrations explicitly during deployment. Do not mutate schemas
with `drizzle-kit push` in production or during application startup.

## Consequences

- Database definitions and inferred query types remain TypeScript-native.
- Generated SQL migrations are reviewed and committed.
- PostgreSQL-specific operations can stay explicit without introducing a second
  database access library.
- The database package owns connection lifecycle and schema composition.
- Integration tests must apply real migrations to disposable PostgreSQL
  instances.
