import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import connectDB from '../src/config/db.js';
import Tenant from '../src/models/Tenant.js';
import Role from '../src/models/Role.js';
import User from '../src/models/User.js';
import Project from '../src/models/Project.js';
import Task from '../src/models/Task.js';
import ActivityLog from '../src/models/ActivityLog.js';
import Invite from '../src/models/Invite.js';
import { runUnscoped, runWithTenant } from '../src/utils/tenantContext.js';
import { DEFAULT_ROLES } from '../src/constants/permissions.js';

async function seedDemo() {
  if (process.env.NODE_ENV === 'production') {
    console.error('REFUSING TO SEED IN PRODUCTION!');
    process.exit(1);
  }

  await connectDB();
  console.log('Clearing database...');
  await runUnscoped('seed: drop existing data', async () => {
    await Promise.all([
      Tenant.deleteMany({}),
      Role.deleteMany({}),
      User.deleteMany({}),
      Project.deleteMany({}),
      Task.deleteMany({}),
      ActivityLog.deleteMany({}),
      Invite.deleteMany({}),
    ]);
  });

  const passwordHash = await bcrypt.hash('Password123!', 12);

  // 1. Create Tenant Acme
  const acmeTenant = await runUnscoped('seed: create Acme', () =>
    Tenant.create({ name: 'Acme', slug: 'acme', plan: 'free', projectCount: 1 })
  );

  await runWithTenant({ tenantId: acmeTenant._id }, async () => {
    const adminRole = await Role.create({
      name: 'admin',
      permissions: DEFAULT_ROLES.admin,
      isSystemRole: true,
      tenantId: acmeTenant._id,
    });
    const memberRole = await Role.create({
      name: 'member',
      permissions: DEFAULT_ROLES.member,
      isSystemRole: true,
      tenantId: acmeTenant._id,
    });
    const viewerRole = await Role.create({
      name: 'viewer',
      permissions: ['project:read', 'task:read'],
      isSystemRole: false,
      tenantId: acmeTenant._id,
    });

    const acmeAdmin = await User.create({
      name: 'Acme Admin',
      email: 'admin@acme.com',
      passwordHash,
      roleId: adminRole._id,
    });

    const acmeMember = await User.create({
      name: 'Acme Member',
      email: 'member@acme.com',
      passwordHash,
      roleId: memberRole._id,
    });

    await User.create({
      name: 'Acme Viewer',
      email: 'viewer@acme.com',
      passwordHash,
      roleId: viewerRole._id,
    });

    const acmeProj = await Project.create({
      name: 'Website Redesign',
      description: 'Redesigning the main homepage',
      createdBy: acmeAdmin._id,
    });

    await Task.create({
      projectId: acmeProj._id,
      title: 'Design Mockups',
      description: 'Create Figma designs',
      status: 'done',
      createdBy: acmeAdmin._id,
      assigneeId: acmeMember._id,
    });

    await Task.create({
      projectId: acmeProj._id,
      title: 'Frontend Implementation',
      description: 'Build React components',
      status: 'in-progress',
      createdBy: acmeAdmin._id,
      assigneeId: acmeMember._id,
    });

    await Task.create({
      projectId: acmeProj._id,
      title: 'QA Testing',
      description: 'Test all forms and pages',
      status: 'todo',
      createdBy: acmeAdmin._id,
    });
  });

  // 2. Create Tenant Globex
  const globexTenant = await runUnscoped('seed: create Globex', () =>
    Tenant.create({ name: 'Globex', slug: 'globex', plan: 'pro', projectCount: 1 })
  );

  await runWithTenant({ tenantId: globexTenant._id }, async () => {
    const adminRole = await Role.create({
      name: 'admin',
      permissions: DEFAULT_ROLES.admin,
      isSystemRole: true,
      tenantId: globexTenant._id,
    });

    const globexAdmin = await User.create({
      name: 'Globex Admin',
      email: 'admin@globex.com',
      passwordHash,
      roleId: adminRole._id,
    });

    const globexProj = await Project.create({
      name: 'Website Redesign',
      description: 'Globex global rebrand',
      createdBy: globexAdmin._id,
    });

    await Task.create({
      projectId: globexProj._id,
      title: 'Setup Infrastructure',
      description: 'Deploy AWS environment',
      status: 'todo',
      createdBy: globexAdmin._id,
    });
  });

  console.log('\n--- SEED COMPLETE ---');
  console.log('Tenant: Acme (Slug: acme)');
  console.log('  Admin:  admin@acme.com / Password123!');
  console.log('  Member: member@acme.com / Password123!');
  console.log('  Viewer: viewer@acme.com / Password123!');
  console.log('\nTenant: Globex (Slug: globex)');
  console.log('  Admin:  admin@globex.com / Password123!');
  console.log('----------------------\n');

  process.exit(0);
}

seedDemo().catch((err) => {
  console.error(err);
  process.exit(1);
});
EOF
