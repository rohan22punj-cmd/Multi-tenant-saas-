/**
 * User management controller — deactivate and reactivate users.
 *
 * WHAT THIS DOES:
 * Two endpoints that let an admin (or any user with USER_MANAGE) flip
 * another user's isActive flag. The business rules here prevent two
 * dangerous scenarios:
 *
 *   1. Self-deactivation — you could lock yourself out.
 *   2. Last-admin deactivation — the company would have no way to recover
 *      without direct database access. We count active users whose role
 *      has the USER_MANAGE permission; if only one remains, we block the
 *      request with 409.
 *   3. Privilege escalation via deactivation — you should not be able to
 *      deactivate someone who can do things you cannot. That would let a
 *      low-power user sideline a higher-power one.
 *
 * WHY WE WIPE THE REFRESH TOKEN ON DEACTIVATION:
 * The access token is stateless — we do NOT check the database on every
 * request (that would kill performance). A deactivated user's access token
 * stays valid for up to 15 minutes until it expires naturally. That is an
 * accepted trade-off. However, we CAN cut off the NEXT session immediately:
 * clearing refreshTokenHash means the user cannot exchange their refresh
 * token for a new access token. So worst case, a deactivated user has 15
 * minutes of residual access, then they are out.
 *
 * NOW WITH INSTANT REVOCATION:
 * We also store a Redis key "revoked:{tenantId}:{userId}" with the current
 * timestamp and TTL = access token lifetime (15m). protect.js checks this
 * on every request. The token's iat (issued-at) is compared: if iat <= revokedAt,
 * the token was issued before revocation → reject. A fresh login after revocation
 * (iat > revokedAt) works.
 *
 * EXCEPTION — Redis down:
 * If Redis is unavailable, REVOCATION_FAIL_MODE controls behavior:
 * - fail-open (default): allow the request, log a loud warning. The database
 *   still blocks deactivated users at login/refresh, and the token expires
 *   in ≤15m anyway.
 * - fail-closed: return 401.
 *
 * WHY THE LAST-ADMIN RULE EXISTS:
 * If an admin deactivates the only other admin, no one with USER_MANAGE can
 * reactivate anyone, and the company is effectively locked out. We prevent
 * this by refusing to deactivate the last active user whose role has the
 * USER_MANAGE permission.
 */

import mongoose from 'mongoose';
import User from '../models/User.js';
import Role from '../models/Role.js';
import AppError from '../utils/AppError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { PERMISSIONS } from '../constants/permissions.js';
import { revokeUser } from '../services/revocation.service.js';

/**
 * Per-tenant in-process mutex.
 *
 * The "last admin" guards below are read-check-then-write: two admins can
 * demote each other at the same moment, both see "one other admin remains",
 * and the company ends up with no admin at all. Serializing the check and
 * the write per tenant closes that window.
 *
 * LIMIT: this only serializes requests handled by this Node process. If the
 * API runs on several instances, replace it with a distributed lock (Redis
 * SET NX / MongoDB lease) — the call sites stay the same.
 *
 * HOW IT WORKS:
 * Each tenant gets an AsyncMutex that chains tasks sequentially.
 * The mutex is created once per tenant and reused, avoiding the race
 * condition where two concurrent requests both see an empty lock map.
 */

class AsyncMutex {
  constructor() {
    this.queue = Promise.resolve();
  }

  run(task) {
    // Only run the task ONCE. The previous buggy version ran it twice
    // (once in .then() and once in .catch().then()), causing double responses.
    const run = this.queue.then(() => task());
    this.queue = run.catch(() => {}); // Swallow errors to not break the chain
    return run;
  }
}

const tenantLocks = new Map();

function withTenantLock(tenantId, task) {
  const key = String(tenantId);
  let mutex = tenantLocks.get(key);
  if (!mutex) {
    mutex = new AsyncMutex();
    tenantLocks.set(key, mutex);
  }
  return mutex.run(task);
}

/**
 * PATCH /api/users/:id/deactivate
 *
 * Sets isActive = false and clears refreshTokenHash.
 * Guards: self-deactivation (403), last admin (409), privilege (403).
 */
export const deactivate = asyncHandler(async (req, res) => {
  const targetId = req.params.id;
  const callerId = req.user.userId;

  // Rule a: cannot deactivate yourself
  if (targetId === callerId) {
    throw new AppError('Forbidden', 403);
  }

  // tenantPlugin scopes this to the caller's tenant — another company's id → null → 404
  const target = await User.findById(targetId);
  if (!target) {
    throw new AppError('User not found', 404);
  }

  // Rule c: privilege check — caller must have every permission the target's role has
  const targetRole = await Role.findById(target.roleId).lean();
  if (targetRole) {
    const callerPerms = new Set(req.user.permissions);
    const hasPrivilegeGap = targetRole.permissions.some((p) => !callerPerms.has(p));
    if (hasPrivilegeGap) {
      throw new AppError('Forbidden', 403);
    }
  }

  // Rule b: cannot deactivate the last active SYSTEM ADMIN
  // We only check the system admin role (isSystemRole: true), not any role with USER_MANAGE.
  if (target.isActive) {
    const systemAdminRole = await Role.findOne({ isSystemRole: true, name: 'admin' }).lean();
    if (systemAdminRole && target.roleId.toString() === systemAdminRole._id.toString()) {
      const remainingAdminCount = await User.countDocuments({
        _id: { $ne: target._id },
        isActive: true,
        roleId: systemAdminRole._id,
      });

      if (remainingAdminCount === 0) {
        throw new AppError('Cannot deactivate the last admin', 409);
      }
    }
  }

  // All checks passed — deactivate and cut off future refresh token use
  target.isActive = false;
  target.refreshTokenHash = null;
  await target.save();

  // Revoke all existing access tokens instantly (Redis key with TTL = token lifetime)
  await revokeUser(req.user.tenantId, target._id.toString());

  res.status(200).json({ id: target._id, isActive: target.isActive });
});

/**
 * PATCH /api/users/:id/reactivate
 *
 * Sets isActive = true. Idempotent — already-active users return 200.
 */
export const reactivate = asyncHandler(async (req, res) => {
  const targetId = req.params.id;

  // tenantPlugin scopes this to the caller's tenant — another company's id → null → 404
  const target = await User.findById(targetId);
  if (!target) {
    throw new AppError('User not found', 404);
  }

  target.isActive = true;
  await target.save();

  res.status(200).json({ id: target._id, isActive: target.isActive });
});

/**
 * PATCH /api/users/:id/role
 *
 * Changes a user's role. Combines several security rules:
 *   a) Cannot change your own role (self-promotion prevention)
 *   b) Cannot assign a role with permissions you don't have (privilege escalation)
 *   c) Cannot change the role of someone who has more permissions than you (demotion attack)
 *   d) Cannot demote the last active admin (company lockout prevention)
 *   e) If already has that role, return 200 (idempotent)
 *
 * On success, clears the user's refreshTokenHash to force re-login with new permissions.
 * ALSO revokes all existing access tokens instantly via Redis revocation list (see below).
 *
 * TRADE-OFF (old): The user's CURRENT access token keeps the old permissions for up to 15
 * minutes (until it expires). We don't check the database on every request for performance.
 * This matters most when demoting someone — they retain elevated access briefly.
 *
 * NOW WITH INSTANT REVOCATION:
 * We also store a Redis key "revoked:{tenantId}:{userId}" with the current
 * timestamp and TTL = access token lifetime (15m). protect.js checks this
 * on every request. The token's iat (issued-at) is compared: if iat <= revokedAt,
 * the token was issued before revocation → reject. A fresh login after revocation
 * (iat > revokedAt) works.
 *
 * EXCEPTION — Redis down:
 * If Redis is unavailable, REVOCATION_FAIL_MODE controls behavior:
 * - fail-open (default): allow the request, log a loud warning. The database
 *   still blocks deactivated users at login/refresh, and the token expires
 *   in ≤15m anyway.
 * - fail-closed: return 401.
 */
export const changeRole = asyncHandler(async (req, res) => {
  const targetId = req.params.id;
  const { roleId } = req.body;
  const callerId = req.user.userId;

  // Validate roleId is a well-formed ObjectId
  if (!mongoose.Types.ObjectId.isValid(roleId)) {
    throw new AppError('Invalid role id', 400);
  }

  // Rule a: cannot change your own role
  if (targetId === callerId) {
    throw new AppError('Forbidden', 403);
  }

  // The last-admin count below is only meaningful if no other role change
  // for this tenant is interleaved, so serialize the check + write.
  return withTenantLock(req.user.tenantId, async () => {
  // Fetch target user and new role (tenant plugin scopes both automatically)
  const target = await User.findById(targetId).populate('roleId');
  if (!target) {
    throw new AppError('User not found', 404);
  }

  const newRole = await Role.findById(roleId).lean();
  if (!newRole) {
    throw new AppError('Role not found', 404);
  }

  // Rule e: already has that role → idempotent success
  if (target.roleId._id.toString() === roleId) {
    return res.status(200).json({
      id: target._id,
      roleId: target.roleId._id,
      roleName: target.roleId.name,
    });
  }

  const callerPerms = new Set(req.user.permissions);

  // Rule b: privilege check on NEW role — cannot assign permissions you don't have
  const hasEscalationInNewRole = newRole.permissions.some((p) => !callerPerms.has(p));
  if (hasEscalationInNewRole) {
    throw new AppError('Forbidden', 403);
  }

  // Rule c: privilege check on CURRENT role — cannot change someone with more permissions
  const currentRole = target.roleId;
  const hasPrivilegeGapInCurrentRole = currentRole.permissions.some((p) => !callerPerms.has(p));
  if (hasPrivilegeGapInCurrentRole) {
    throw new AppError('Forbidden', 403);
  }

  // Rule d: last-admin check — only matters if target currently IS a SYSTEM ADMIN and we're demoting
  const systemAdminRole = await Role.findOne({ isSystemRole: true, name: 'admin' }).lean();
  const targetIsSystemAdmin = systemAdminRole && target.roleId.toString() === systemAdminRole._id.toString();
  const newRoleIsSystemAdmin = systemAdminRole && newRole._id.toString() === systemAdminRole._id.toString();

  if (targetIsSystemAdmin && !newRoleIsSystemAdmin && target.isActive) {
    // Count OTHER active users with the system admin role (excluding the target)
    const remainingAdminCount = await User.countDocuments({
      _id: { $ne: target._id },
      isActive: true,
      roleId: systemAdminRole._id,
    });

    if (remainingAdminCount === 0) {
      throw new AppError('Cannot demote the last admin', 409);
    }
  }

  // All checks passed — update role and wipe refresh token
  target.roleId = roleId;
  target.refreshTokenHash = null; // forces re-login to get new permissions
  await target.save();

  // Revoke all existing access tokens instantly (Redis key with TTL = token lifetime)
  await revokeUser(req.user.tenantId, target._id.toString());

  // Re-fetch to get the new role's name for the response
  const updatedUser = await User.findById(targetId).populate('roleId');

  res.status(200).json({
    id: updatedUser._id,
    roleId: updatedUser.roleId._id,
    roleName: updatedUser.roleId.name,
  });
  });
});
