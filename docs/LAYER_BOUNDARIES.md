# Layer Boundaries

Glide keeps each deployable layer independent. A change in one layer should not require another layer to import its internals or depend on implementation details.

## Layers

| Layer | Path | May Depend On |
| --- | --- | --- |
| Web dashboard | `apps/web` | `@glide/shared`, browser/runtime dependencies |
| API | `apps/api` | `@glide/shared`, `@glide/marketplace`, API-local modules |
| Worker | `apps/worker` | `@glide/shared`, worker-local modules |
| GitHub connector | `apps/github-connector` | Connector-local modules and external dependencies |
| Shared contracts | `packages/shared` | No other Glide workspace package |
| Marketplace catalog | `packages/marketplace` | `@glide/shared`, marketplace-local modules |

## Rules

- Share cross-layer types, enums, and small pure helpers through `packages/shared`.
- Share marketplace template logic through the public `@glide/marketplace` package export.
- Do not import from another app's `src` directory.
- Do not import package internals such as `@glide/shared/src/domain`.
- Keep API-specific repositories, controllers, services, and middleware inside `apps/api`.
- Keep UI state and rendering concerns inside `apps/web`.
- Keep deployment execution concerns inside `apps/worker`.

Run the boundary check with:

```bash
pnpm check:layers
```

`pnpm lint` also runs this check before TypeScript linting.
