# Security Audit Report — Multi-Tenant API

## Summary
- CRITICAL: 1
- HIGH: 3
- MEDIUM: 4
- LOW: 4

## CRITICAL
1. **Plaintext default JWT secrets** (`src/config/env.js:18-19`) — `JWT_ACCESS_SECRET`/`JWT_REFRESH_SECRET` fall back to known strings `'dev-access-secret'`/`'dev-refresh-secret'`. If deployed without env vars, anyone can forge tokens. Fix: fail startup when secrets missing in production; require min length.

## HIGH
1. **Revocation fail-open by default** (`src/config/env.js:48`) — `REVOCATION_FAIL_MODE` defaults to `'open'`, so Redis outage disables token revocation. Fix: default `'closed'` or fail-safe deny.
2. **Refresh-token reuse detection writes inside tenant context but no atomic claim** (`src/services/authService.js:326-336`) — `user.save()` after hash comparison; concurrent refresh can race. Fix: atomic `findOneAndUpdate` with refreshTokenHash match.
3. **No `algorithms` pinning in `jwt.verify`** (`src/utils/tokens.js:50-58`) — accepts any algorithm the token header claims. Fix: pass `{ algorithms: ['HS256'] }`.

## MEDIUM
1. **`$rename`/`$set` on tenantId not blocked for `$rename`** (`src/plugins/tenantPlugin.js:94-115`) — `assertNoTenantIdChange` checks `$set`/`$unset` and direct replacement, but not `$rename` (e.g. `$rename: { foo: 'tenantId' }`). Fix: reject `$rename` containing tenantId as target.
2. **`$lookup`/`$unionWith`/`$facet`/`$merge`/`$out` in aggregates** (`src/plugins/tenantPlugin.js:206-213`) — only injects a top-level `$match`; `$lookup` into another collection bypasses tenant scoping on the joined collection; `$merge`/`$out` can write cross-tenant. Fix: disallow these stages in scoped aggregates or scope each sub-pipeline.
3. **`estimatedDocumentCount` throws but `countDocuments` fine; `distinct` not scoped on the foreign field** — minor.
4. **Mass assignment**: controllers must whitelist fields; verify `roleId`, `tenantId`, `isActive`, `plan`, `createdBy` not accepted from body. (Search shows no direct req.body.tenantId reads — good.)

## LOW
1. CORS dev mode allows all origins when unconfigured (`src/app.js:102`).
2. Swagger enabled in production if `ENABLE_API_DOCS=true`.
3. `trustProxy` defaults 0.
4. ActivityLog append-only bypass via `runUnscoped`.

## Tenant plugin behavior summary
- `find/findOne/...`: force-overwrites tenantId filter (mismatched → `_id: { $in: [] }`).
- `aggregate`: injects `$match` first unless `$geoNear` first (throws).
- `create/save`: stamps tenantId; rejects mismatched.
- `insertMany`: comment says requires explicit tenantId; plugin does NOT auto-stamp (relies on caller) — risk.
- `bulkWrite`: throws unless unscoped.
- No tenant context: `getTenantId()` throws → query aborts (safe, loud).
- `estimatedDocumentCount`: throws unless unscoped.

## Route table
See controllers/routes. Public on purpose: signup, login, refresh, logout, accept-invite, forgot/reset password, health, Stripe webhook. All have appropriate handling except `/api/webhooks/stripe` has no signature verification check listed (verify in webhookController).

## Race conditions
- Plan limit: atomic conditional update on Tenant.projectCount — atomic. OK.
- Last-admin: check controllers/userController — need verification.
- Invite accept: atomic findOneAndUpdate with acceptedAt=null — atomic. OK.
EOF