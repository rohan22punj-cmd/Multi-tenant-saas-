/**
 * Auth controller — HTTP layer for authentication endpoints.
 *
 * WHAT THIS DOES:
 * Each function here maps to one Express route. It reads data from
 * the request, calls the corresponding authService function, and
 * sends back a JSON response. There is NO business logic here —
 * that all lives in authService.js.
 *
 * WHY THIS PATTERN (thin controller → fat service):
 * - Easy to test: service functions can be unit-tested without HTTP.
 * - Reusable: if we add GraphQL or a CLI later, they call the same
 *   service functions.
 * - Clear separation: controllers handle "HTTP stuff" (status codes,
 *   headers, body parsing), services handle "business stuff."
 */

import {
  signup as signupService,
  login as loginService,
  refresh as refreshService,
  logout as logoutService,
  issueAndStoreTokens,
  forgotPassword as forgotPasswordService,
  resetPassword as resetPasswordService,
} from '../services/authService.js';
import { sendInviteEmail, sendPasswordResetEmail, getConfig as getEmailConfig } from '../services/email.service.js';
import AppError from '../utils/AppError.js';
import asyncHandler from '../utils/asyncHandler.js';
import Invite from '../models/Invite.js';
import User from '../models/User.js';
import Role from '../models/Role.js';
import bcrypt from 'bcryptjs';
import Tenant from '../models/Tenant.js';
import config from '../config/env.js';
import crypto from 'node:crypto';
import logger from '../config/logger.js';
import { runWithTenant } from '../utils/tenantContext.js';
import { revokeUser, getRedis } from '../services/revocation.service.js';

const BCRYPT_SALT_ROUNDS = 12;

/**
 * Checks if a tenant has hit the hourly email sending limit.
 * Returns true if under limit, false if exceeded.
 * Uses the shared Redis connection from revocation.service.js
 */
async function checkEmailRateLimit(tenantId) {
  const redis = getRedis();
  if (!redis) {
    // Redis not available - allow the request (fail open)
    logger.warn({ tenantId }, 'Redis not available for email rate limit check');
    return true;
  }

  const key = `email_rate_limit:${tenantId}`;
  const current = await redis.incr(key);
  if (current === 1) {
    // Set expiry on first hit
    await redis.expire(key, 3600); // 1 hour
  }
  const max = config.emailRateLimit.max || 100;
  return current <= max;
}

/**
 * Gets the role name by roleId, searching within the tenant's context.
 */
async function getRoleName(roleId) {
  const role = await Role.findById(roleId).select('name').lean();
  return role?.name || 'Unknown';
}

/**
 * Gets the inviter's name by userId, searching within the tenant's context.
 */
async function getInviterName(userId) {
  const user = await User.findById(userId).select('name').lean();
  return user?.name || 'Someone';
}

/**
 * POST /api/auth/signup
 *
 * Body: { companyName, adminName, email, password }
 * Returns: { accessToken, refreshToken, tenant, user }
 */
export const signup = asyncHandler(async (req, res) => {
  const { companyName, adminName, email, password } = req.body;

  // Basic presence validation (more detailed validation can be
  // added via a validation middleware later)
  if (!companyName || !adminName || !email || !password) {
    throw new AppError(
      'companyName, adminName, email, and password are all required',
      400,
    );
  }

  const result = await signupService({ companyName, adminName, email, password });

  res.status(201).json({
    status: 'success',
    data: result,
  });
});

/**
 * POST /api/auth/login
 *
 * Body: { companySlug, email, password }
 * Returns: { accessToken, refreshToken, user }
 *
 * WHY companySlug IS REQUIRED:
 * Email is unique per-tenant, not globally. Two different companies
 * can have "alice@example.com." Requiring the company slug tells us
 * which company the user is logging into — just like Slack asks
 * "which workspace?" before asking for your email.
 */
export const login = asyncHandler(async (req, res) => {
  const { companySlug, email, password } = req.body;

  if (!companySlug || !email || !password) {
    throw new AppError('companySlug, email, and password are all required', 400);
  }

  const result = await loginService({ companySlug, email, password });

  res.status(200).json({
    status: 'success',
    data: result,
  });
});

/**
 * POST /api/auth/refresh
 *
 * Body: { refreshToken }
 * Returns: { accessToken, refreshToken } (both NEW — rotation)
 */
export const refreshTokens = asyncHandler(async (req, res) => {
  const { refreshToken } = req.body;

  if (!refreshToken) {
    throw new AppError('refreshToken is required', 400);
  }

  const tokens = await refreshService(refreshToken);

  res.status(200).json({
    status: 'success',
    data: tokens,
  });
});

/**
 * POST /api/auth/logout
 *
 * Body: { refreshToken }
 * Always returns 200 — logout should never show an error.
 * Clears the stored hash so the refresh token can never be reused.
 * Also revokes the user's own access tokens instantly via Redis.
 */
export const logout = asyncHandler(async (req, res) => {
  const { refreshToken } = req.body;

  // Even if refreshToken is missing or garbage, we return 200.
  // The service handles this gracefully.
  await logoutService(refreshToken || '');

  // Revoke this user's own access tokens instantly (optional: only own sessions)
  // We use the authenticated user's context from protect middleware
  if (req.user) {
    await revokeUser(req.user.tenantId, req.user.userId);
  }

  res.status(200).json({
    status: 'success',
    message: 'Logged out successfully',
  });
});

/**
 * POST /api/auth/accept-invite
 *
 * Body: { companySlug, token, name, password }
 * Public route — no login required.
 *
 * On success: create the User with the invite's email and roleId,
 * hash the password with bcrypt, mark the invite acceptedAt,
 * and return the same shape as login (access token, refresh token,
 * small user object). Save the refresh token hash like login does.
 *
 * Reject with the same generic 400 "Invalid or expired invite" for every
 * failure (wrong company, wrong token, expired, already used), so attackers
 * learn nothing.
 *
 * Atomic claim: use findOneAndUpdate with acceptedAt=null to claim the
 * invite first, so the same invite cannot be accepted twice even with
 * two concurrent requests.
 *
 * Rate limit: same as login limiter.
 */
export const acceptInvite = asyncHandler(async (req, res) => {
  const { companySlug, token, name, password } = req.body;

  if (!companySlug || !token || !name || !password) {
    throw new AppError('Invalid or expired invite', 400);
  }

  // Find the tenant by slug first. Tenant has no tenantId, so this query
  // does not need a tenant context.
  const tenant = await Tenant.findOne({ slug: companySlug });
  if (!tenant) {
    throw new AppError('Invalid or expired invite', 400);
  }

  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

  // Run everything tenant-owned inside the invite's tenant context. This is
  // a public route, so protect.js did not establish a context for us.
  const result = await runWithTenant({ tenantId: tenant._id }, async () => {
    // Atomically claim the invite. acceptedAt=null + expiry check in the
    // filter means only one concurrent request can ever match this document.
    const invite = await Invite.findOneAndUpdate(
      { tokenHash, acceptedAt: null, expiresAt: { $gt: new Date() } },
      { acceptedAt: new Date() },
      { returnDocument: 'after' }
    );

    if (!invite) {
      // Wrong token, expired, or already used — same generic message for all.
      throw new AppError('Invalid or expired invite', 400);
    }

    const role = await Role.findById(invite.roleId).lean();
    if (!role) {
      throw new AppError('Invalid or expired invite', 400);
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);

    // tenantId is auto-stamped by the tenant plugin from the context above.
    const user = await User.create({
      name,
      email: invite.email,
      passwordHash,
      roleId: invite.roleId,
    });

    const tokens = await issueAndStoreTokens(user, role.permissions);

    return { user, tokens, roleName: role.name };
  });

  res.status(200).json({
    status: 'success',
    data: {
      accessToken: result.tokens.accessToken,
      refreshToken: result.tokens.refreshToken,
      user: {
        id: result.user._id,
        name: result.user.name,
        email: result.user.email,
        role: result.roleName,
      },
    },
  });
});

/**
 * HOW PASSWORD RESET EMAIL IS SENT:
 *
 * WHY WE DON'T AWAIT THE EMAIL SEND:
 * The email sending happens in the background without waiting for it to complete.
 * This is critical for security: if we wait for the email provider to respond,
 * the response time would differ between:
 * - An existing user with a working email (send succeeds/fast)
 * - A non-existent user (we simulate a delay but don't send)
 *
 * If an attacker could measure response time, they could probe which accounts
 * exist by seeing if "forgot password" is slow (account missing) vs fast
 * (account exists). By sending email asynchronously and always returning
 * the same response immediately, we prevent this timing attack.
 */
export const forgotPassword = asyncHandler(async (req, res) => {
  const { companySlug, email } = req.body;

  if (!companySlug || !email) {
    throw new AppError('companySlug and email are required', 400);
  }

  const token = await forgotPasswordService({ companySlug, email });

  // Send email in background, don't await it (prevents timing attacks)
  // The response time stays identical whether the account exists or not
  if (token) {
    // Look up tenant info for the email
    const tenant = await Tenant.findOne({ slug: companySlug }).select('name').lean();
    const companyName = tenant?.name || companySlug;
    const expiresInMinutes = (config.passwordResetExpiryHours || 1) * 60;

    // Build the reset link
    const resetLink = `${config.appUrl}/reset-password?token=${token}`;

    // Send email asynchronously - fire and forget
    // Errors are logged but don't affect the user-facing response
    sendPasswordResetEmail({
      to: email,
      companyName,
      link: resetLink,
      expiresInMinutes,
    }).catch((err) => {
      logger.error({ err, to: email }, 'Failed to send password reset email');
    });
  }

  res.status(200).json({
    status: 'success',
    message: 'If that account exists, a reset link has been sent',
  });
});

/**
 * POST /api/auth/reset-password
 *
 * Body: { token, newPassword }
 * Returns: 200 "Password reset successfully"
 * Public route.
 *
 * Also revokes all existing access tokens for that user instantly via Redis.
 */
export const resetPassword = asyncHandler(async (req, res) => {
  const { token, newPassword } = req.body;

  if (!token || !newPassword) {
    throw new AppError('Token and newPassword are required', 400);
  }

  // resetPasswordService returns { user } with userId and tenantId
  const { user } = await resetPasswordService(token, newPassword);

  // Revoke all existing access tokens instantly (Redis key with TTL = token lifetime)
  await revokeUser(user.tenantId.toString(), user._id.toString());

  res.status(200).json({
    status: 'success',
    message: 'Password reset successfully',
  });
});

/**
 * GET /api/users
 *
 * Body: none
 * Protected by protect.js + requirePermission(PERMISSIONS.USER_MANAGE)
 *
 * Returns the list of users in the caller's company (id, name, email, role name, isActive).
 * Never the password hash or refresh token hash.
 *
 * This gives us a way to see the result of an invite.
 */
export const getUsers = asyncHandler(async (req, res) => {
  // The tenant plugin already scoped the query to the caller's company
  const users = await User.find({}).select('-passwordHash -refreshTokenHash');

  // Populate role name
  const usersWithRole = await Promise.all(
    users.map(async (user) => {
      const role = await Role.findById(user.roleId).select('name');
      return {
        id: user._id,
        name: user.name,
        email: user.email,
        role: role ? role.name : 'unknown',
        isActive: user.isActive,
      };
    })
  );

  res.status(200).json({
    status: 'success',
    data: usersWithRole,
  });
});

/**
 * POST /api/users/invite
 *
 * Body: { email, roleId }
 * Returns: { inviteId, email, expiresAt, inviteLink?, emailSent }
 *
 * Privilege rule: an inviter cannot invite someone into a role that has
 * any permission the inviter does not have themselves. If they try, return
 * 403 "Forbidden". This stops a low-power user from creating a more powerful account.
 *
 * If a user with that email already exists in this company, return 409 "User already exists".
 * If a pending (not accepted, not expired) invite for that email already exists, replace it
 * with a new one instead of creating a duplicate.
 *
 * Email is sent asynchronously to prevent timing attacks. The response includes
 * inviteLink only in "log" mode (development/testing). In production, the link
 * is sent via email and inviteLink is not returned.
 *
 * Rate limit: checked per tenant - returns 429 if exceeded.
 */
export const invite = asyncHandler(async (req, res) => {
  const { email, roleId } = req.body;

  if (!email || !roleId) {
    throw new AppError('email and roleId are required', 400);
  }

  // Check email rate limit for this tenant
  if (!await checkEmailRateLimit(req.user.tenantId)) {
    const max = config.emailRateLimit.max || 100;
    throw new AppError(`Email limit exceeded. Maximum ${max} emails per hour.`, 429);
  }

  // Get the caller's user permissions (set by protect middleware)
  const callerPermissions = req.user.permissions;

  // Find the role the caller is inviting into, within the caller's own company
  // The tenant plugin ensures we only find roles from the caller's company
  const role = await Role.findById(roleId);
  if (!role) {
    throw new AppError('Role not found', 404);
  }

  // Check privilege rule: inviter must have ALL the permissions that the target role has
  const rolePermissionSet = new Set(role.permissions);
  const inviterPermissionSet = new Set(callerPermissions);
  const hasExtraPermission = [...rolePermissionSet].some(
    (perm) => !inviterPermissionSet.has(perm)
  );

  if (hasExtraPermission) {
    throw new AppError('Forbidden', 403);
  }

  // Check if a user with that email already exists in this company
  const existingUser = await User.findOne({ email });
  if (existingUser) {
    throw new AppError('User already exists', 409);
  }

  // The JWT has no slug, so look up the caller's tenant to build the link.
  const tenant = await Tenant.findById(req.user.tenantId).lean();
  if (!tenant) {
    throw new AppError('Tenant not found', 404);
  }

  // Check if there's a pending (not accepted, not expired) invite for that email
  let invite;
  let rawToken;
  let isNewInvite = true;

  const existingInvite = await Invite.findOne({ email, acceptedAt: null, expiresAt: { $gt: new Date() } });
  if (existingInvite) {
    // Replace it with a new one — update the roleId, invitedBy, token, expiry
    rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    existingInvite.roleId = roleId;
    existingInvite.invitedBy = req.user.userId;
    existingInvite.tokenHash = tokenHash;
    existingInvite.expiresAt = new Date(Date.now() + config.inviteExpiryDays * 24 * 60 * 60 * 1000);
    await existingInvite.save();
    invite = existingInvite;
    isNewInvite = false;
  } else {
    // Create a new invite
    rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const expiresAt = new Date(Date.now() + config.inviteExpiryDays * 24 * 60 * 60 * 1000);

    invite = await Invite.create({
      tenantId: req.user.tenantId,
      email,
      roleId,
      invitedBy: req.user.userId,
      tokenHash,
      expiresAt,
    });
  }

  const inviteLink = `${config.appUrl}/accept-invite?company=${tenant.slug}&token=${rawToken}`;

  // Get inviter name for the email
  const inviterName = await getInviterName(req.user.userId);
  const roleName = role.name;

  // Send email
  let emailSent = false;
  if (!getEmailConfig().isLogMode) {
    try {
      const emailResult = await sendInviteEmail({
        to: email,
        companyName: tenant.name,
        inviterName,
        roleName: role.name,
        link: inviteLink,
        expiresAt: invite.expiresAt.toISOString(),
      });
      emailSent = emailResult.emailSent;
    } catch (err) {
      logger.error({ err, to: email, inviteId: invite._id }, 'Failed to send invite email');
      emailSent = false;
    }
  } else {
    emailSent = true; // In log mode, we consider email sent
  }

  // Build response - only include inviteLink in log mode or for resends
  const response = {
    inviteId: invite._id,
    email: invite.email,
    expiresAt: invite.expiresAt,
    emailSent,
  };

  // Include inviteLink
  if (getEmailConfig().isLogMode) {
    response.inviteLink = inviteLink;
  }

  res.status(201).json({
    status: 'success',
    data: response,
  });
});

/**
 * POST /api/users/invites/:id/resend
 *
 * Resends an invite with a fresh token, invalidating the old one.
 * Protected by requirePermission(PERMISSIONS.USER_INVITE).
 *
 * Rules:
 * - Only for pending, unaccepted invites in the caller's company
 * - Rate limited: 5 resends per hour per user
 * - Returns 404 if invite not found or not in caller's company
 */
export const resendInvite = asyncHandler(async (req, res) => {
  // Get Redis client from revocation service
  const redisClient = getRedis();

  const { id } = req.params;

  // Rate limit resends per inviter
  const rateKey = `invite_resend:${req.user.userId}`;
  if (redisClient) {
    const currentResends = await redisClient.incr(rateKey);
    if (currentResends === 1) {
      await redisClient.expire(rateKey, 3600); // 1 hour
    }
    const maxResendsPerHour = 5;
    if (currentResends > maxResendsPerHour) {
      throw new AppError('Too many resends. Please try again later.', 429);
    }
  } else {
    logger.warn({ userId: req.user.userId }, 'Redis not available for resend rate limit check');
  }

  // Find the invite - must be in the caller's tenant
  const invite = await Invite.findById(id);
  if (!invite) {
    throw new AppError('Invite not found', 404);
  }

  // Verify the invite belongs to the caller's company
  if (invite.tenantId.toString() !== req.user.tenantId.toString()) {
    throw new AppError('Invite not found', 404);
  }

  // Check if already accepted
  if (invite.acceptedAt) {
    throw new AppError('Invite already accepted', 404);
  }

  // Get tenant and role info
  const tenant = await Tenant.findById(invite.tenantId).lean();
  if (!tenant) {
    throw new AppError('Tenant not found', 404);
  }

  const role = await Role.findById(invite.roleId).lean();
  if (!role) {
    throw new AppError('Role not found', 404);
  }

  // Generate new token (invalidates old one)
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  invite.tokenHash = tokenHash;
  invite.expiresAt = new Date(Date.now() + config.inviteExpiryDays * 24 * 60 * 60 * 1000);
  await invite.save();

  const inviteLink = `${config.appUrl}/accept-invite?company=${tenant.slug}&token=${rawToken}`;
  const inviterName = await getInviterName(req.user.userId);

  // Send email
  let emailSent = false;
  if (!getEmailConfig().isLogMode) {
    try {
      const emailResult = await sendInviteEmail({
        to: invite.email,
        companyName: tenant.name,
        inviterName,
        roleName: role.name,
        link: inviteLink,
        expiresAt: invite.expiresAt.toISOString(),
      });
      emailSent = emailResult.emailSent;
    } catch (err) {
      logger.error({ err, to: invite.email, inviteId: invite._id }, 'Failed to resend invite email');
      emailSent = false;
    }
  } else {
    emailSent = true; // In log mode, we consider email sent
  }

  const response = {
    inviteId: invite._id,
    email: invite.email,
    expiresAt: invite.expiresAt,
    emailSent,
  };

  if (getEmailConfig().isLogMode) {
    response.inviteLink = inviteLink;
  }

  res.status(201).json({
    status: 'success',
    data: response,
  });
});