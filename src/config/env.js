/**
 * Environment variables loader and validator.
 * Validates configuration at startup.
 */

import dotenv from 'dotenv';
dotenv.config();

export function validateEnvValues(envVars = process.env) {
  const errors = [];

  const nodeEnv = envVars.NODE_ENV || 'development';
  if (!['development', 'test', 'production'].includes(nodeEnv)) {
    errors.push('NODE_ENV must be one of: development, test, production');
  }

  const accessSecret = envVars.JWT_ACCESS_SECRET || (nodeEnv === 'production' ? null : 'dev-access-secret-at-least-32-chars-long!!');
  const refreshSecret = envVars.JWT_REFRESH_SECRET || (nodeEnv === 'production' ? null : 'dev-refresh-secret-at-least-32-chars-long!');

  if (!accessSecret) {
    errors.push('JWT_ACCESS_SECRET is required');
  } else if (accessSecret.length < 32) {
    errors.push('JWT_ACCESS_SECRET must be at least 32 characters long');
  }

  if (!refreshSecret) {
    errors.push('JWT_REFRESH_SECRET is required');
  } else if (refreshSecret.length < 32) {
    errors.push('JWT_REFRESH_SECRET must be at least 32 characters long');
  }

  if (accessSecret && refreshSecret && accessSecret === refreshSecret) {
    errors.push('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different');
  }

  if (nodeEnv === 'production' && errors.length > 0) {
    console.error('Environment validation failed:');
    errors.forEach(err => console.error(` - ${err}`));
    throw new Error(`Environment validation failed:\n${errors.join('\n')}`);
  }

  return {
    port: parseInt(envVars.PORT, 10) || 3000,
    nodeEnv,
    appUrl: envVars.APP_URL || 'http://localhost:3000',
    mongodbUri: envVars.MONGODB_URI || 'mongodb://localhost:27017/multitenant',
    maxPoolSize: parseInt(envVars.MAX_POOL_SIZE, 10) || 10,
    redisUrl: envVars.REDIS_URL || 'redis://localhost:6379',
    jwt: {
      accessSecret,
      refreshSecret,
      accessExpiresIn: envVars.JWT_ACCESS_EXPIRES_IN || '15m',
      refreshExpiresIn: envVars.JWT_REFRESH_EXPIRES_IN || '7d',
    },
    stripe: {
      secretKey: envVars.STRIPE_SECRET_KEY,
      webhookSecret: envVars.STRIPE_WEBHOOK_SECRET,
      proPriceId: envVars.STRIPE_PRO_PRICE_ID,
    },
    logLevel: envVars.LOG_LEVEL || 'info',
    inviteExpiryDays: parseInt(envVars.INVITE_EXPIRY_DAYS, 10) || 7,
    passwordResetExpiryHours: parseInt(envVars.PASSWORD_RESET_EXPIRY_HOURS, 10) || 1,
    signupRateLimit: {
      windowMs: parseInt(envVars.SIGNUP_RATE_LIMIT_WINDOW_MS, 10) || 15 * 60 * 1000,
      max: parseInt(envVars.SIGNUP_RATE_LIMIT_MAX, 10) || 5,
    },
    loginRateLimit: {
      windowMs: parseInt(envVars.LOGIN_RATE_LIMIT_WINDOW_MS, 10) || 15 * 60 * 1000,
      max: parseInt(envVars.LOGIN_RATE_LIMIT_MAX, 10) || 10,
    },
    bodyLimit: envVars.BODY_LIMIT || '100kb',
    corsOrigins: envVars.CORS_ORIGINS ? envVars.CORS_ORIGINS.split(',').map(s => s.trim()) : [],
    trustProxy: parseInt(envVars.TRUST_PROXY, 10) || 0,
    revocationFailMode: (envVars.REVOCATION_FAIL_MODE || 'open').toLowerCase(),
    emailProvider: envVars.EMAIL_PROVIDER || 'log',
    resendApiKey: envVars.RESEND_API_KEY,
    smtpHost: envVars.SMTP_HOST,
    smtpPort: envVars.SMTP_PORT ? parseInt(envVars.SMTP_PORT, 10) : 587,
    smtpUser: envVars.SMTP_USER,
    smtpPass: envVars.SMTP_PASS,
    emailFrom: envVars.EMAIL_FROM,
    emailRateLimit: {
      max: parseInt(envVars.EMAIL_RATE_LIMIT_MAX, 10) || 100,
      windowMs: 60 * 60 * 1000,
    },
  };
}

const env = validateEnvValues(process.env);
export default env;
