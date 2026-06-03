# Auth Module Security Notes

Scope: `apps/api/src/modules/auth` (plus the directly related `middlewares/cors.middleware.ts`,
`utils/password.ts`, `session-cookie.ts`, and `app.ts` wiring).

This document records the security review of the authentication module: what is solid, what is
open, and what was deliberately accepted or mitigated. Each item lists where it lives, a concrete
example, the risk, and the current status.

Status legend:

- **Mitigated** — a valid fix/deployment control removes the practical risk.
- **Accepted** — known trade-off, acceptable for now, candidate for future work.
- **Open** — should be addressed.
- **Informational** — true but negligible or forward-looking; documented so it is not forgotten.

## Summary

| ID    | Finding                                                       | Severity | Status                        |
| ----- | ------------------------------------------------------------- | -------- | ----------------------------- |
| A1    | Rate-limit bypass via `trust proxy` / spoofable client IP     | High     | Mitigated (localhost + Caddy) |
| A2    | Public first-run `/auth/setup` (super-admin takeover window)  | Medium   | Accepted (future work)        |
| A3    | No account lockout / brute-force escalation                   | Medium   | Open                          |
| A4    | Login rate limit keyed by IP+email (no global per-IP cap)     | Medium   | Open                          |
| A5    | Session cookie `Secure` depends on `X-Forwarded-Proto`        | Medium   | Open (satisfied behind Caddy) |
| A6    | `deleteExpiredSessions` unbounded full-table delete on login  | Medium   | Open                          |
| L1    | CSRF origin check treats a missing `Origin` as trusted        | Low      | Open                          |
| L2    | `SameSite=Lax` cookie sent on cross-origin GET                | Low      | Informational                 |
| L3    | `/password` route has no `requireAuth` middleware             | Low      | Open                          |
| L4    | Session ID carries a predictable timestamp prefix             | Low      | Informational                 |
| L5    | Role/permission correctness depends on DB write paths         | Low      | Informational                 |

> **Out of scope:** worker API token / signing secret are stored as plaintext columns
> (`ServerNode.workerApiToken`, `workerSigningSecret`) and compared in
> `modules/worker/worker-auth.middleware.ts`. That belongs to the **worker** module, not auth, and
> is tracked there.

---

## A1 — Rate-limit bypass via `trust proxy` / spoofable client IP — Mitigated

**Where:** `app.ts` (`app.set("trust proxy", 1)`), `config/env.ts` (`API_HOST`),
`auth.controller.ts` (`requestIp`, `rateLimitKey`, `sessionMetadata`).

**What:** The auth rate limiter buckets on `request.ip`:

```ts
function requestIp(request: Request): string {
  return request.ip || request.socket.remoteAddress || "unknown";
}
```

With `trust proxy = 1`, Express derives `request.ip` from the client-supplied `X-Forwarded-For`
header. If the API were reachable directly, a client could rotate that header and land in a fresh
bucket on every request:

```bash
# Each request looks like a different client -> limiter never trips
curl -H 'X-Forwarded-For: 10.0.0.1' ...
curl -H 'X-Forwarded-For: 10.0.0.2' ...
```

The same header also feeds the session audit trail (`sessionMetadata` stores the leftmost
`X-Forwarded-For` as `ipAddress`), so the "logged in from" list would be attacker-controllable too.

**Status — Mitigated:** `API_HOST` is set to `localhost` and all traffic is routed through Caddy.
The API is no longer directly reachable, so clients cannot inject their own `X-Forwarded-For`; only
Caddy can, and `trust proxy = 1` correctly trusts exactly that one hop.

**Residual caveat:** `trust proxy` must equal the real number of proxies in front of the API. If
another proxy is ever added (e.g. Cloudflare → Caddy → API), `trust proxy = 1` becomes wrong and the
spoofing risk returns. Keep the trust-proxy count aligned with the deployment topology.

---

## A2 — Public first-run `/auth/setup` — Accepted (future work)

**Where:** `auth.routes.ts` (`authRoutes.post("/setup", ...)`), `auth.service.ts` (`setupRoot`),
`user.repository.ts` (`createRootIfNoUsers`).

**What:** `POST /api/auth/setup` is intentionally public and creates the first `super_admin` from the
request body. The database guard prevents a *second* root, but not *who* claims the first:

```sql
INSERT INTO "User" (...)
SELECT $1, $2, $3, $4, $5, 'super_admin', NOW(), NOW()
WHERE NOT EXISTS (SELECT 1 FROM "User")
```

If the API is reachable before the operator finishes setup, the first caller wins and becomes root.

**Status — Accepted:** This is a common first-run pattern and the deployment is now fronted by Caddy
rather than exposed on `0.0.0.0`, which shrinks the window. Documented as a known trade-off.

**Future improvement options:** gate setup behind a one-time bootstrap token printed to server logs,
or restrict `/auth/setup` to loopback/an allowlist until the first account exists.

---

## A3 — No account lockout / brute-force escalation — Open

**Where:** `auth-rate-limit.ts`, `auth.controller.ts` (`login`).

**What:** The only brute-force barrier is the in-memory limiter (8 attempts / 15 min). There is no
account lockout, exponential backoff, or escalation, and the limiter itself is fragile:

```ts
const buckets = new Map<string, Bucket>();
```

- Per-process only — not shared across instances.
- Resets on every server restart.
- No eviction of stale buckets (slow memory growth under a spray).

A patient or distributed attacker can keep guessing indefinitely.

**Recommendation:** add account lockout (or exponential backoff) after repeated failures, and move
rate-limit state to a shared store (Redis or a DB table) so it survives restarts and works across
instances.

---

## A4 — Login rate limit keyed by IP + email (no global per-IP cap) — Open

**Where:** `auth.controller.ts` (`login`).

**What:** The login limiter key includes the email:

```ts
const limitKey = rateLimitKey(request, "login", validation.data.email);
// -> "login:{ip}:{email}"
```

Because the bucket is per `IP + email`, a single IP gets a fresh 8-attempt budget for every distinct
email. There is no global per-IP cap, so credential-stuffing / spraying across many accounts from one
source is not constrained.

> Note: keying on IP *does* prevent a third party from locking out a victim who logs in from a
> different IP — that earlier "targeted lockout" concern does not apply here.

**Recommendation:** add a second, coarser counter keyed on IP only (independent of email) to cap
total login attempts per source.

---

## A5 — Session cookie `Secure` depends on `X-Forwarded-Proto` — Open (satisfied behind Caddy)

**Where:** `session-cookie.ts` (`isHttpsRequest`, `setSessionCookie`).

**What:** The `Secure` cookie attribute is decided from the forwarded protocol:

```ts
function isHttpsRequest(request: Request): boolean {
  const forwardedProto = request.headers["x-forwarded-proto"];
  if (typeof forwardedProto === "string") {
    return forwardedProto.split(",")[0]?.trim() === "https";
  }
  // ...
  return request.secure;
}
```

If a TLS-terminating proxy does not set `X-Forwarded-Proto: https`, the session cookie is issued
without `Secure` and can be sent over plain HTTP, where it can be intercepted.

**Status:** Satisfied in the current deployment because Caddy terminates TLS and sets
`X-Forwarded-Proto` on upstream requests. This is a deployment dependency, not a code guarantee — if
the proxy is swapped or misconfigured to drop that header, the protection is lost.

**Recommendation:** keep relying on Caddy to set `X-Forwarded-Proto`, and consider forcing `Secure`
unconditionally when `NODE_ENV=production`.

---

## A6 — `deleteExpiredSessions` unbounded full-table delete on login — Open (important)

**Where:** `auth.service.ts` (`createAuthenticatedResult`), `auth.repository.ts`
(`deleteExpiredSessions`).

**What:** Every successful login / password change fires a full-table cleanup, fire-and-forget:

```ts
void authRepository.deleteExpiredSessions().catch(() => undefined);
```

```sql
DELETE FROM "Session"
WHERE "expiresAt" <= NOW()
   OR "revokedAt" IS NOT NULL
```

There is no `LIMIT`. Under high auth volume, many concurrent full-table deletes can cause lock
contention on `Session`. (The `Session_expiresAt_idx` index reduces scan cost but does not bound the
number of rows deleted per call.)

**Recommendation:** move cleanup to a periodic background job (e.g. interval timer) instead of the
login path, and/or batch deletes with a `LIMIT`.

---

## L1 — CSRF origin check treats a missing `Origin` as trusted — Open

**Where:** `auth.middleware.ts` (`requireAuth`, `hasTrustedOrigin`), `auth.controller.ts`
(`rejectUntrustedOrigin`).

**What:** Both gates treat an absent `Origin` header as allowed:

```ts
function rejectUntrustedOrigin(request: Request, response: Response): boolean {
  const origin = request.headers.origin;
  if (!origin || isAllowedCorsOrigin(origin, request.headers.host)) {
    return false; // allowed
  }
  // ...
}
```

`SameSite=Lax` covers realistic browser CSRF, so impact is limited, but the "absent = trusted" branch
is a weak spot for state-changing routes (non-browser clients can simply omit `Origin`).

**Recommendation:** for unsafe methods, prefer rejecting when `Origin` is missing, or add a CSRF token
as a fallback.

---

## L2 — `SameSite=Lax` cookie sent on cross-origin GET — Informational

**Where:** `session-cookie.ts` (`serializeCookie` → `SameSite=Lax`).

**What:** With `SameSite=Lax`, the `glide_session` cookie is attached to top-level cross-origin GET
navigations. No auth GET route currently has side effects, so this is not exploitable today — but a
future state-changing GET endpoint would be CSRF-exposed.

**Recommendation:** keep state changes on POST/PUT/PATCH/DELETE; never add side effects to GET.

---

## L3 — `/password` route has no `requireAuth` middleware — Open

**Where:** `auth.routes.ts`, `auth.controller.ts` (`changePassword`).

**What:** The route relies on a manual session check inside the controller rather than the shared
middleware:

```ts
authRoutes.post("/password", authController.changePassword); // no requireAuth
```

This is functionally correct today, but inconsistent with the other protected routes. A future
handler added to this route expecting `request.auth` to be populated would silently run unauthenticated.

**Recommendation:** mount `requireAuth` on the route for consistency and defense-in-depth.

---

## L4 — Session ID carries a predictable timestamp prefix — Informational

**Where:** `auth.repository.ts` (`createSessionId`).

**What:**

```ts
function createSessionId(): string {
  return `session_${Date.now().toString(36)}${randomBytes(8).toString("hex")}`;
}
```

The ID embeds creation time. This is negligible: the session **secret** is the token (256-bit,
SHA-256 hashed at rest), not the ID, and the ID is only visible to the session owner. It leaks at most
the creation time.

**Recommendation:** none required; documented for awareness.

---

## L5 — Role/permission correctness depends on DB write paths — Informational

**Where:** `permissions.ts` (`hasPermission`), `auth.repository.ts` / `user.repository.ts`
(`normalizePermissions`).

**What:** Authorization trusts `user.permissions`. For `sub_admin`, permissions are taken from
`UserPermission` rows **unfiltered**:

```ts
const allowed = role === "user" ? new Set(USER_ASSIGNABLE_PERMISSIONS) : null;
return (permissions ?? []).filter(
  (p): p is Permission => isPermission(p) && (!allowed || allowed.has(p)),
);
```

This is safe only as long as the **user-management** module strictly controls who can write
`UserPermission` and `role`. The escalation surface lives there, not in auth.

**Recommendation:** review `users:permissions:edit` and role-change flows for self-escalation as a
separate follow-up.

---

## What's solid (validated)

- **Password hashing:** `scrypt` (N=32768, r=8, p=1, 64-byte key) with per-hash salt and
  `timingSafeEqual` comparison (`utils/password.ts`).
- **Session tokens:** 32 random bytes (256-bit); only the SHA-256 hash is stored
  (`auth.service.ts`). Raw token never persisted.
- **Enumeration resistance:** login runs a dummy `hashPassword` when the email is unknown to equalize
  timing.
- **Session invalidation:** password change revokes all existing sessions and issues a fresh one.
- **Permissions are re-read from the DB on every request** — no stale authorization cache.
- **SQL injection:** all queries are parameterized (`$1, $2, ...`).
- **Scoped revocation:** `revokeSession` is constrained to the caller's own `userId`.
- **Cookies:** `HttpOnly` + `SameSite=Lax` (+ `Secure`, see A5 for the proxy dependency).

## Discarded findings (did not hold up)

- **"Targeted account lockout via IP+email key."** The key includes the *requester's* IP, so an
  attacker can only exhaust their own IP+email bucket; a victim on a different IP is unaffected. See
  A4.
- **"Empty `CORS_ORIGINS` enables Host-header bypass."** The empty default with hostname/localhost
  fallback is intentional. A browser cannot forge `Host` for a cross-site request, and a non-browser
  client that sets both `Host` and `Origin` still has no victim cookie — no access is granted.
- **"`/auth/setup` 409 information disclosure."** `GET /api/auth/status` already exposes `needsSetup`
  publicly by design, so the 409 reveals nothing new.
