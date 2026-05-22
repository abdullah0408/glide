# Glide

Glide is a self-hosted deployment platform focused on simple, fast deployments from GitHub repositories.

## Documentation

Read the detailed project guide at [docs/PROJECT.md](docs/PROJECT.md). It covers architecture, APIs, database models, deployment/domain flows, environment variables, Docker setup, and the coding conventions used by the current code.

## Workspace

```txt
apps/web       React dashboard
apps/api       Node.js API
apps/worker    Background deployment worker
packages/shared Shared TypeScript types and helpers
packages/config Shared TypeScript configuration
infra/         Container and gateway configuration
storage/       Runtime storage for repos, builds, certificates, logs, and app volumes
```

## Commands

```bash
pnpm install
pnpm dev
pnpm build
pnpm typecheck
```
