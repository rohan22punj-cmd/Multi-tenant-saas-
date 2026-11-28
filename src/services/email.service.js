/**
 * Email service — sending emails via configurable providers.
 *
 * WHAT THIS DOES:
 * Provides functions to send various types of emails (invite, password reset).
 * Supports multiple providers: "resend", "smtp", or "log" (development/test).
 *
 * PROVIDER SELECTION:
 * EMAIL_PROVIDER env var determines which provider to use:
 * - "resend": Uses the official Resend package (fast, reliable, good deliverability)
 * - "smtp": Uses Nodemailer (works with any SMTP server)
 * - "log" (default in development/test): Logs emails at DEBUG level, does not send
 *
 * WHY MULTIPLE PROVIDERS:
 * Different environments have different needs:
 * - Development: We want to see what would be sent without actually sending
 * - Production: We want reliable, fast delivery with good deliverability
 * - Some customers: They may have their own SMTP server they must use
 *
 * SECURITY:
 * - Never logs the link, token, or API key at info level or above
 * - These are added to the pino redaction list
 * - All values inserted into email templates are escaped to prevent HTML injection
 *
 * EMAIL TEMPLATES:
 * Located in src/emails/ with .html and .text versions for each email type.
 * No external images, all CSS inline, mobile-friendly, and works in dark mode.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { escapeHtml } from '../utils/escapeHtml.js';
import logger from '../config/logger.js';
import env from '../config/env.js';

// Import providers lazily (only when needed)
let resendClient = null;
let nodemailerTransporter = null;

/**
 * Returns true if the email provider should actually send emails.
 * "log" mode is for development/testing only.
 */
function isLogMode() {
  return env.emailProvider === 'log';
}

/**
 * Detects the Node environment for validation messages.
 */
function getNodeEnv() {
  return env.nodeEnv || 'development';
}

/**
 * Validates that required configuration is present for the selected provider.
 * Called at startup in production, warns in development if missing.
 */
export function validateEmailConfig() {
  const provider = env.emailProvider;

  if (isLogMode()) {
    return;
  }

  const missingKeys = [];

  if (provider === 'resend') {
    if (!env.resendApiKey) {
      missingKeys.push('RESEND_API_KEY');
    }
  } else if (provider === 'smtp') {
    if (!env.smtpHost) missingKeys.push('SMTP_HOST');
    if (!env.smtpPort) missingKeys.push('SMTP_PORT');
    if (!env.smtpUser) missingKeys.push('SMTP_USER');
    if (!env.smtpPass) missingKeys.push('SMTP_PASS');
  } else if (provider) {
    logger.warn(`Unknown EMAIL_PROVIDER "${provider}". Falling back to "log" mode.`);
  }

  if (missingKeys.length > 0) {
    const message = `Missing required email configuration: ${missingKeys.join(', ')}`;
    if (getNodeEnv() === 'production') {
      logger.error({ env: 'email-config' }, message);
      throw new Error(message);
    }
    logger.warn({ env: 'email-config' }, `${message} ${getNodeEnv() !== 'production' ? '(will use log mode)' : ''}`);
  }
}

/**
 * Loads an email template file (HTML or text).
 * Returns the raw content string.
 */
function loadTemplate(templateName, type) {
  const templateDir = path.join(import.meta.dirname, '..', 'emails');
  const htmlPath = path.join(templateDir, `${templateName}.html`);
  const textPath = path.join(templateDir, `${templateName}.text`);

  if (type === 'html') {
    try {
      return fs.readFileSync(htmlPath, 'utf8');
    } catch (err) {
      logger.error({ err }, `Failed to load HTML template: ${templateName}`);
      throw err;
    }
  }

  return fs.readFileSync(textPath, 'utf8');
}

/**
 * Applies simple template substitution.
 * Replaces {{key}} placeholders with values from the context object.
 */
function applyTemplate(template, context) {
  let result = template;
  for (const [key, value] of Object.entries(context)) {
    const placeholder = new RegExp(`{{${key}}}`, 'g');
    result = result.replace(placeholder, value);
  }
  return result;
}

/**
 * Builds the complete email content (HTML and plain text) with escaped values.
 */
async function buildEmail(templateName, context) {
  const htmlTemplate = loadTemplate(templateName, 'html');
  const textTemplate = loadTemplate(templateName, 'text');

  return {
    html: applyTemplate(htmlTemplate, context),
    text: applyTemplate(textTemplate, context),
  };
}

/**
 * Gets or lazily initializes the email provider client.
 */
async function getResendClient() {
  if (!resendClient) {
    const { Resend } = await import('resend');
    resendClient = Resend(env.resendApiKey);
  }
  return resendClient;
}

/**
 * Gets or lazily initializes the Nodemailer transporter.
 */
async function getNodemailerTransporter() {
  if (!nodemailerTransporter) {
    const nodemailer = await import('nodemailer');
    nodemailerTransporter = nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpPort === 465,
      auth: {
        user: env.smtpUser,
        pass: env.smtpPass,
      },
    });
  }
  return nodemailerTransporter;
}

/**
 * Sends an email using the configured provider.
 * In "log" mode, logs at DEBUG level without sending.
 */
async function sendEmail({ to, subject, html, text }) {
  if (isLogMode()) {
    logger.debug({ to, subject }, 'Email would be sent (log mode)');
    return { success: true };
  }

  const from = env.emailFrom || 'noreply@company.com';

  try {
    const provider = env.emailProvider;

    if (provider === 'resend') {
      const resend = await getResendClient();
      const result = await resend.emails.send({
        from,
        to,
        subject,
        html,
        text,
      });

      if (result.error) {
        logger.error({ error: result.error, to }, 'Resend email failed');
        return { success: false, error: result.error };
      }

      logger.info({ messageId: result.data?.id, to }, 'Email sent via Resend');
      return { success: true, messageId: result.data?.id };
    }

    if (provider === 'smtp') {
      const transporter = await getNodemailerTransporter();
      const info = await transporter.sendMail({
        from,
        to,
        subject,
        html,
        text,
      });

      logger.info({ messageId: info.messageId, to }, 'Email sent via SMTP');
      return { success: true, messageId: info.messageId };
    }

    // Unknown provider or missing configuration
    logger.warn({ provider }, 'Unknown email provider, not sending');
    return { success: false };
  } catch (err) {
    logger.error({ err, to }, 'Email send failed');
    return { success: false, error: err };
  }
}

/**
 * Sends an account invite email.
 *
 * @param {Object} options
 * @param {string} options.to - Recipient email address
 * @param {string} options.companyName - Company/organization name
 * @param {string} options.inviterName - Name of the person who sent the invite
 * @param {string} options.roleName - Role the recipient will have
 * @param {string} options.link - Full URL to accept the invite
 * @param {string} options.expiresAt - ISO date string when invite expires
 * @returns {Promise<{ success: boolean, emailSent: boolean }>}
 */
export async function sendInviteEmail({ to, companyName, inviterName, roleName, link, expiresAt }) {
  // Escape all user-controlled values to prevent HTML injection
  const context = {
    companyName: escapeHtml(companyName),
    inviterName: escapeHtml(inviterName),
    roleName: escapeHtml(roleName),
    link: escapeHtml(link),
    expiresAt: escapeHtml(expiresAt),
  };

  // Escape the company name for the subject (never put unescaped user input in subject)
  const subject = `Invitation to join ${escapeHtml(companyName)}`;

  const { html, text } = await buildEmail('invite', context);

  const result = await sendEmail({ to, subject, html, text });
  return {
    success: true,
    emailSent: result.success,
  };
}

/**
 * Sends a password reset email.
 *
 * @param {Object} options
 * @param {string} options.to - Recipient email address
 * @param {string} options.companyName - Company/organization name
 * @param {string} options.link - Full URL to reset the password
 * @param {number} options.expiresInMinutes - Minutes until the link expires
 * @returns {Promise<{ success: boolean, emailSent: boolean }>}
 */
export async function sendPasswordResetEmail({ to, companyName, link, expiresInMinutes }) {
  // Escape all user-controlled values
  const context = {
    companyName: escapeHtml(companyName),
    link: escapeHtml(link),
    expiresInMinutes: escapeHtml(String(expiresInMinutes)),
  };

  // Escape the company name for the subject
  const subject = 'Password Reset Request';

  const { html, text } = await buildEmail('reset', context);

  const result = await sendEmail({ to, subject, html, text });
  return {
    success: true,
    emailSent: result.success,
  };
}

// Export a function to check if we're in log mode (for conditional response formatting)
export const getConfig = () => ({
  provider: env.emailProvider,
  isLogMode: isLogMode(),
  emailFrom: env.emailFrom,
});