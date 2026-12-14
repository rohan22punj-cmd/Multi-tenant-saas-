/**
 * Cleanup script for smoke test tenants.
 * Usage: node scripts/cleanup-smoke.js --yes
 */

import connectDB from '../src/config/db.js';
import Tenant from '../src/models/Tenant.js';
import User from '../src/models/User.js';
import { runUnscoped } from '../src/utils/tenantContext.js';
import mongoose from 'mongoose';

async function cleanup() {
  if (process.argv[2] !== '--yes') {
    console.log('Usage: node scripts/cleanup-smoke.js --yes');
    process.exit(1);
  }

  await connectDB();
  const tenants = await Tenant.find({ slug: /^smoke-/ });

  for (const t of tenants) {
    console.log(`Deleting tenant: ${t.slug} (${t._id})`);
    await runUnscoped('cleanup: delete smoke tenant', async () => {
      await User.deleteMany({ tenantId: t._id });
      await t.deleteOne();
    });
  }

  console.log('Cleanup complete.');
  await mongoose.connection.close();
}

cleanup().catch(console.error);
