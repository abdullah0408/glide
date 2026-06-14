# UI Product Boundaries

## 1. Purpose

This document defines what the web dashboard owns, what it must ask the API to decide, and how v1.0 release-group features should appear in the product.

## 2. Web App Route Map

Implemented browser routes live in `apps/web/src/app.tsx`.

| Browser route | Component | Current purpose |
| --- | --- | --- |
| `/` | redirect | Redirects to `/dashboard`. |
| `/login` | `LoginPage` | Login form. Guest only. |
| `/setup` | `SetupPage` | First admin setup. Guest only. |
| `/dashboard` | `DashboardPage` | Summary metrics, recent activity, issues. |
| `/projects` | `ProjectsPage` | Project list and create flow. |
| `/projects/:id` | `ProjectDetailPage` | Project detail, deployments, environments/services visibility, logs/status. |
| `/deployments` | `DeploymentsPage` | Deployment list view. |
| `/marketplace` | `MarketplacePage` | Template catalog and install. |
| `/domains` | `DomainsPage` | Domain list, DNS/SSL status, assignment. |
| `/logs` | `LogsPage` | Deployment logs and log filtering. |
| `/settings` | `SettingsPage` | GitHub, users, server nodes, dashboard domains, deployment settings, email. |
| `*` | `NotFoundPage` | Not found page inside protected layout. |

Route guards:

- `GuestOnlyRoute` redirects authenticated users away from login/setup.
- `ProtectedRoute` requires authenticated session.
- API remains the security boundary. Route guards are UX, not authorization.

## 3. Web Data Boundary

Current API client:

- `apps/web/src/lib/api.ts`
- Uses `credentials: "include"`.
- Normalizes `VITE_API_URL` and appends `/api`.
- Expects `{ success: true, data }`.
- Throws `ApiError` for non-OK responses.

Rules:

- Web should not construct worker URLs.
- Web should not call direct worker routes.
- Web should not store secrets in local storage.
- Web should not decide whether a release can promote. It asks API.
- Web can display optimistic loading state but final state comes from API.

## 4. Auth And Setup UX

### Setup

Current:

- `/setup` creates the first admin through `/api/auth/setup`.

Rules:

- Setup is shown only when `/api/auth/status` returns `needsSetup=true`.
- After first admin exists, setup route should be inaccessible.
- Setup should never ask for worker or registry secrets.

### Login

Current:

- `/login` posts email/password to `/api/auth/login`.
- Session is set by HttpOnly cookie.

Rules:

- Browser JS should never read the session token.
- Login errors should not reveal whether email exists.

### Sessions

Current:

- Auth routes support session list/revoke.

v1.0 UI expectation:

- Settings should show active sessions with device/browser/location metadata.
- Current session revocation should log user out.

## 5. Dashboard UX

Current dashboard signals:

- Project count.
- Running deployments.
- Failed deployments.
- Live deployments.
- Domain counts.
- Recent issue list.

v1.0 additions:

- Active release groups by environment.
- Partial release groups needing operator decision.
- Failed service releases.
- Retention cleanup warnings when logs are about to expire or have been pruned.
- Server node health/capability warnings.

Rules:

- Dashboard should link issues to the exact project/release/service.
- Failed service releases should stay visible until retention/release cleanup removes them.

## 6. Projects UX

Current:

- Create git projects.
- Select GitHub repository when connection exists.
- Create compose/marketplace projects through marketplace flow.
- View project list with latest deployment.

v1.0 project create:

- Project creation should create default production environment and at least one service.
- For git projects, default service can be `web`.
- For compose projects, app service can be `app`.
- Databases in compose should be suggested as marketplace resources, not project services.

Project detail should expose:

- Overview.
- Environments.
- Services.
- Release groups.
- Routes/domains.
- Marketplace resources.
- Logs.
- Settings.

## 7. Release Group UX

### Release Group List

Target location:

- Project detail page under environment tabs.

Show:

- Release group id/short id.
- Environment.
- Triggering user.
- Status.
- Created time.
- Activated time.
- Commit selection summary.
- Service release summary counts.
- Whether manual warning was accepted.

Statuses:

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

### Release Group Detail

Show:

- Service release rows.
- Service name and slug.
- Required for promotion flag.
- Status.
- Commit SHA.
- Image tag.
- Runtime host/port.
- Preview domain.
- Error summary.
- Logs.
- Finished time.

Actions:

- Promote.
- Promote with warning when partial.
- Discard.
- Cancel.
- Retry failed service release.
- Stop a service release, only when appropriate.

Rules:

- Promote action is disabled while required services are pending.
- Promote action shows warning flow when required services failed.
- Retry should not erase the old failed logs.

## 8. Partial Promotion Warning UX

Decision:

- User can manually promote a partial release group, with warning.

Required UI behavior:

1. User clicks promote on a partial/failed-required release group.
2. UI requests latest release group from API.
3. If API says warning is required, show a modal/dialog.
4. Dialog lists failed required services.
5. Dialog shows warning text.
6. User must explicitly confirm.
7. UI sends `acceptPartialPromotionWarning: true`.
8. API records `manualPromotionWarningAcceptedAt`.
9. UI shows promoted release as active and marks warning accepted.

Warning text:

```txt
This release has failed required services. Promoting it may break traffic.
```

Recommended dialog content:

- Release group id.
- Environment name.
- Failed required services.
- Last error for each failed service.
- Checkbox or explicit danger confirm button.

Rules:

- Do not auto-submit warning acceptance.
- Do not store acceptance in browser state only.
- Do not allow warning acceptance for a stale release state. API must re-evaluate.

## 9. Logs UX

Current:

- Logs page reads legacy deployments.
- WebSocket streams deployment log chunks by deployment id.

v1.0:

- Logs can be scoped by project, environment, release group, service release, stream, status, and time.
- WebSocket subscriptions should support `serviceReleaseId`.
- Logs should show retention state.

Retention UX:

- Environment settings show `logRetentionDays`.
- Logs page shows when logs are pruned.
- Failed service release page keeps metadata visible after logs are pruned.

Required messages:

- If logs exist: show logs normally.
- If logs are pruned: show "Logs were pruned by retention policy."
- If logs are still streaming: show live state.

## 10. Domain And Route UX

Current:

- Domains page can create, assign, detach, retry, and delete domains.
- Shows DNS and SSL status.

v1.0:

- Domains should be tied to routes.
- Route target should show service/environment/release target.
- Primary route should be managed through environment release promotion.
- Custom routes can target specific public services.

Rules:

- A domain can be DNS/SSL active but route target unavailable.
- UI should show DNS/SSL status separately from route target health.
- Route sync failures should be visible and retryable.

## 11. Marketplace UX

Current:

- Template list.
- Template detail.
- Install template as compose project.

v1.0:

- Marketplace should also install environment resources.
- Resources should show status, internal host/port, backup enabled, backup policies, and recent backup runs.
- Database-looking compose services should guide users to resource install.

Rules:

- Resource secrets should be write-only or masked.
- Backup policy retention should be visible near resource settings.

## 12. Settings UX

Current settings areas:

- GitHub connection.
- Users and permissions.
- Server nodes.
- Dashboard domains.
- Deployment defaults and registry.
- Email settings.

v1.0 settings additions:

- Default log retention if environment not configured.
- Cleanup schedule status.
- Worker capacity/concurrency when implemented.
- Backup targets.
- Audit/activity view for partial promotions.

Rules:

- Registry password, GitHub tokens, connector secrets, email secrets, worker secrets must be masked.
- Server node test results should show direct failure reason but not secrets.

## 13. Permission UX

Current:

- Admin bypass.
- Global permissions.
- Project permissions exist in contracts.

v1.0 UI:

- Hide or disable actions based on API/user permission data.
- Still handle `403` from API as final authority.
- Project detail should use project-scoped permissions once API exposes them.

Permission examples:

- `projects:deploy`: can deploy/promote/rollback/cancel.
- `logs:view`: can view deployment/service logs.
- `domains:edit`: can assign/detach domains.
- `marketplace:install`: can install resources/templates.
- `users:permissions:edit`: can grant permissions.

## 14. UI State Boundaries

Web can own:

- Form state.
- Filter state.
- Expanded/collapsed sections.
- Polling interval.
- WebSocket subscription list.
- Optimistic spinners.

API must own:

- Promotion eligibility.
- Permission decision.
- Server placement.
- Deployment/release status.
- Warning acceptance persistence.
- Retention cleanup.
- Caddy route sync.
- Secret masking.

Worker must own:

- Runtime execution details.
- Docker command execution.
- Local Caddy reload execution.
- Runtime log streaming.

## 15. UI Shortcomings

Current shortcomings for v1.0:

- No release group pages.
- No service release detail UI.
- No partial promotion warning flow.
- No environment update form for retention settings.
- Logs page is legacy deployment centric.
- WebSocket subscriptions are deployment centric.
- No resource/backup UI for v1.0 tables.
- Project-scoped permissions are not fully surfaced.
- Route model is not visible as a first-class UI object.
- Failure debugging is split between deployment logs and page-specific status cards rather than service release detail.

