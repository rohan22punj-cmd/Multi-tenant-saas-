# Multi-Tenant SaaS Interview Cheatsheet

## The 30-Second Pitch
"Multi-tenant SaaS backend where multiple companies share one database but their data is completely isolated. I built automatic tenant scoping at the data layer so controllers never have to manually filter by tenantId."

## The 2-Minute Pitch
"I built a Node.js/Express backend with MongoDB and Mongoose that handles multi-tenancy and RBAC. The key feature is a custom Mongoose plugin using `AsyncLocalStorage` to automatically scope every query to the current tenant. It includes JWT access tokens (15 min), refresh token rotation with reuse detection, hashed refresh tokens, atomic plan limits using MongoDB counters, and is deployed via Docker/GitHub Actions."

## 10 Common Interview Questions & Answers

| Question | Answer |
| :--- | :--- |
| **How do you prevent tenants from seeing each other's data?** | I use a Mongoose tenant plugin (`src/plugins/tenantPlugin.js`) that runs on every model. It reads `tenantId` from an `AsyncLocalStorage` context set during authentication and force-adds it to every query filter. If no context exists, it throws instead of leaking data. |
| **How does your auth system work?** | JWT access tokens (15 min) carry tenantId and permissions. Refresh tokens rotate with SHA-256 hashes stored in MongoDB. Reusing a stolen token kills all sessions for that user. |
| **How do you handle permissions?** | I use permission keys (`project:create`, `task:delete`) defined in code constants. Middleware checks if the user's role contains the key. Roles are in the DB but permissions are the stable API contract. |
| **What happens if two people try to create projects at the same time on a free plan?** | I use an atomic conditional update on the `Tenant.projectCount` counter. MongoDB processes updates one at a time, so the second request's `projectCount < 3` condition fails once the first increments it to 3. |
| **What happens if a query uses `$lookup` across collections?** | My tenant plugin injects a `$match` stage at the top of the pipeline. Stages like `$lookup` that join other collections are not automatically scoped by my plugin, which is why I block `$merge`/`$out` and require developers to audit aggregate pipelines. |
| **What's your biggest security concern?** | Default JWT secrets if env vars aren't set. My env validation now fails startup if secrets are too short or identical in production. |
| **What didn't you build yet?** | Real email delivery (stored in `log` provider), Stripe live billing, and per-account rate limiting (only IP-based exists). |
| **How do you deploy?** | Docker multi-stage builds to Render, with environment validation at startup. Health checks at `/health` and readiness at `/ready`. |
| **What is `TRUST_PROXY` and why does it matter?** | Render/Vercel act as proxies. Setting `TRUST_PROXY=1` tells Express to trust the `X-Forwarded-For` header so rate limiting uses the client IP, not the proxy IP. |
| **How do you run indexes in production?** | `autoIndex` is off in production. I run `scripts/sync-indexes.js` once per deploy using `Model.syncIndexes()` to avoid locking big collections. |

## Weak Spots & Honest Fixes
- **No email delivery**: Forgot-password generates tokens but doesn't send emails (uses `log` provider). Fix: Integrate Resend/SMTP.
- **No per-account rate limiting**: Only IP-based. An attacker could use multiple IPs. Fix: Add account-level rate limits using Redis.
- **Aggregate pipeline gap**: `$lookup` into other collections bypasses tenant scoping. Fix: Audit all aggregate pipelines or scope each sub-pipeline.
- **Role changes take 15 minutes**: Permissions are baked into JWTs. Fix: Check DB permissions on sensitive operations or shorten access token TTL.

## What I Did NOT Build
- Stripe live billing and webhooks (planned, not implemented).
- Real email delivery (uses `log` provider in dev).
- Frontend UI (React/Vite scaffolded, not built).
- Per-account rate limiting.
- Email verification during signup.
