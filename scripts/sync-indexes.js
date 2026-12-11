/**
 * Index synchronization script.
 * Runs Model.syncIndexes() for every model in the application.
 *
 * WHY autoIndex is risky in production:
 * In development, Mongoose automatically builds indexes in the background
 * every time a model is registered/loaded. On a massive production database
 * with millions of documents, background index builds can lock collections,
 * consume excessive memory/CPU, and degrade performance.
 *
 * In production, autoIndex should be set to false (`autoIndex: false`), and
 * index creation should be handled explicitly during deploys or via this
 * dedicated sync script where performance impact is controlled and monitored.
 */

import connectDB from '../src/config/db.js';
import User from '../src/models/User.js';
import Role from '../src/models/Role.js';
import Project from '../src/models/Project.js';
import Task from '../src/models/Task.js';
import ActivityLog from '../src/models/ActivityLog.js';
import Invite from '../src/models/Invite.js';
import PasswordReset from '../src/models/PasswordReset.js';
import Tenant from '../src/models/Tenant.js';
import StripeEvent from '../src/models/StripeEvent.js';
import mongoose from 'mongoose';

const models = [
  { name: 'Tenant', model: Tenant },
  { name: 'Role', model: Role },
  { name: 'User', model: User },
  { name: 'Project', model: Project },
  { name: 'Task', model: Task },
  { name: 'ActivityLog', model: ActivityLog },
  { name: 'Invite', model: Invite },
  { name: 'PasswordReset', model: PasswordReset },
  { name: 'StripeEvent', model: StripeEvent },
];

async function syncIndexes() {
  try {
    await connectDB();
    console.log('Connected to MongoDB. Synchronizing indexes...');

    for (const { name, model } of models) {
      try {
        const result = await model.syncIndexes();
        console.log(`✓ Synchronized indexes for ${name}:`, result);
      } catch (err) {
        console.error(`✗ Failed to synchronize indexes for ${name}:`, err.message);
      }
    }

    console.log('\nIndex synchronization complete.');
    await mongoose.connection.close();
    process.exit(0);
  } catch (err) {
    console.error('Index synchronization failed:', err);
    process.exit(1);
  }
}

syncIndexes();
