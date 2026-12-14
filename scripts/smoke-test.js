/**
 * Smoke test for Multi-Tenant SaaS
 * Usage: node scripts/smoke-test.js <api-url>
 */

const [,, apiBase] = process.argv;
if (!apiBase) {
  console.error('Usage: node scripts/smoke-test.js <api-url>');
  process.exit(1);
}

const fetchWithToken = async (path, options = {}, token = null) => {
  const headers = { 'Content-Type': 'application/json', ...options.headers };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return fetch(`${apiBase}${path}`, { ...options, headers });
};

async function waitReady() {
  console.log(`Waiting for service at ${apiBase}...`);
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`${apiBase}/health`);
      const readyRes = await fetch(`${apiBase}/ready`);
      if (res.status === 200 && readyRes.status === 200) return true;
    } catch (e) {}
    await new Promise(r => setTimeout(r, 1000));
  }
  return false;
}

async function run() {
  if (!(await waitReady())) { console.log('FAIL: Health/Ready checks failed'); process.exit(1); }
  console.log('PASS: Health/Ready checks passed');

  const ts = Date.now();
  const companies = [
    { name: `smoke-a-${ts}`, email: `adminA@${ts}.com`, slug: `smoke-a-${ts}`, password: 'Password123!' },
    { name: `smoke-b-${ts}`, email: `adminB@${ts}.com`, slug: `smoke-b-${ts}`, password: 'Password123!' }
  ];

  const tokens = [];
  for (const c of companies) {
    const res = await fetch(`${apiBase}/api/auth/signup`, {
      method: 'POST',
      body: JSON.stringify({ companyName: c.name, adminName: 'Admin', email: c.email, password: c.password }),
      headers: { 'Content-Type': 'application/json' }
    });
    if (res.status !== 201) { console.log(`FAIL: Signup ${c.name}`); process.exit(1); }
    const data = await res.json();
    tokens.push(data.data.accessToken);
    console.log(`PASS: Signup ${c.name}`);
  }

  const proj = await fetchWithToken('/api/projects', { method: 'POST', body: JSON.stringify({ name: 'SmokeProj' }) }, tokens[0]);
  if (proj.status !== 201) { console.log('FAIL: Create project'); process.exit(1); }
  const projData = await proj.json();
  const projId = projData.data.project.id;
  console.log('PASS: Create project');

  const bRead = await fetchWithToken(`/api/projects/${projId}`, {}, tokens[1]);
  if (bRead.status !== 404) { console.log('FAIL: Isolation (B read A project)'); process.exit(1); }
  console.log('PASS: Isolation');

  const unauthorized = await fetch(`${apiBase}/api/projects`);
  if (unauthorized.status !== 401) { console.log('FAIL: No token access'); process.exit(1); }
  console.log('PASS: No token');

  for (let i = 0; i < 12; i++) {
    const res = await fetch(`${apiBase}/api/auth/login`, {
      method: 'POST',
      body: JSON.stringify({ companySlug: companies[0].slug, email: companies[0].email, password: 'WrongPassword' }),
      headers: { 'Content-Type': 'application/json' }
    });
    if (i >= 10 && res.status !== 429) { console.log('FAIL: Rate limit'); process.exit(1); }
  }
  console.log('PASS: Rate limit');

  const res = await fetch(`${apiBase}/health`);
  if (res.headers.has('x-powered-by')) { console.log('FAIL: X-Powered-By header'); process.exit(1); }
  console.log('PASS: Security headers');

  console.log('\nALL SMOKE TESTS PASSED!');
  console.log('NOTE: Test tenants are still in the database. Run scripts/cleanup-smoke.js --yes to delete them.');
}

run().catch(e => { console.error(e); process.exit(1); });
