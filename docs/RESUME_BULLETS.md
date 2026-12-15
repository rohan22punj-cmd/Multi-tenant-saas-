# Resume Bullets & Technical Summary

### Project Title
**Multi-Tenant SaaS Backend with Role-Based Access Control & Automated Data Isolation**

### Tech Stack
Node.js, Express, MongoDB, Mongoose, Redis, JWT, Docker, Jest, Supertest, GitHub Actions.

### Full Resume Bullets (4-5 bullets, max 25 words each)
1. Architected a multi-tenant backend enforcing absolute data isolation via custom Mongoose middleware using Node.js `AsyncLocalStorage`.
2. Implemented stateless JWT access tokens and stateful refresh token rotation with cryptographic reuse detection.
3. Designed an RBAC system verifying permission keys in middleware to secure project and task operations.
4. Prevented race conditions on plan limits using atomic MongoDB conditional updates on tenant document counters.
5. Automated continuous integration and deployment pipelines using GitHub Actions, Docker, and Jest test suites.

### One-Page Resume (3-bullet version)
1. Architected a secure multi-tenant backend using Node.js and Mongoose with automated data-layer tenant isolation.
2. Implemented stateless JWT authentication and robust RBAC permission key verification.
3. Automated testing and deployment with Jest, Docker, and GitHub Actions CI pipelines.

---

### Evidence List (For reference only — do not include on resume)
- Bullet 1: `src/plugins/tenantPlugin.js`, `src/utils/tenantContext.js`
- Bullet 2: `src/services/authService.js`, `src/utils/tokens.js`
- Bullet 3: `src/middleware/requirePermission.js`, `src/constants/permissions.js`
- Bullet 4: `src/services/planService.js`, `src/models/Tenant.js`
- Bullet 5: `.github/workflows/ci.yml`, `Dockerfile`
EOF
