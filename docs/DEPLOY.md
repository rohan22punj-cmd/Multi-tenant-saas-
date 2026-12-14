# Deployment Guide

## 1. MongoDB Atlas
1. Create a free M0 cluster.
2. Create a Database User (keep credentials safe).
3. Network Access: Add IP access list entry `0.0.0.0/0` (required for Render's dynamic outbound IPs). 
4. Copy the "Connection String" (Standard connection string, not SRV if possible or ensure drivers support it).

## 2. Upstash Redis
1. Create a database.
2. Copy the "TLS URL" (starts with `rediss://`).
3. Set the `REDIS_URL` env var. The `ioredis` driver automatically uses TLS for `rediss://` URLs.

## 3. Render
1. Create a "Web Service".
2. Link your GitHub repo.
3. Use the `render.yaml` Blueprint.
4. Set required secrets in the dashboard (MongoDB URI, Redis URL, JWT Secrets, Stripe keys).
5. Set `TRUST_PROXY=1` (Render acts as the proxy).
6. Set `CORS_ORIGINS` to your final Vercel frontend URL.
7. Set `APP_URL` to your final Vercel frontend URL.

## 4. Database Initialization
Run the sync script from your local machine (with production MongoDB URI set):
```bash
MONGODB_URI=<prod-uri> node scripts/sync-indexes.js
```

## 5. Vercel (Frontend)
1. Import the repository.
2. Root Directory: `frontend`
3. Set `VITE_API_URL` to the Render service URL.
4. Deploy.

## 6. Smoke Testing
**Local**: `npm run dev` (backend), then `node scripts/smoke-test.js http://localhost:3000`
**Production**: `node scripts/smoke-test.js https://your-render-url.onrender.com`

---
*Live URL: [Placeholder]*
*Demo Video: [Placeholder]*
EOF
