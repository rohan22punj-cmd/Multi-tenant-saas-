/**
 * HTML escaping utility.
 *
 * WHAT THIS DOES:
 * Escapes special HTML characters to prevent XSS injection.
 * This is critical for email templates where user-controlled values
 * (company names, inviter names, role names) are inserted.
 *
 * WHY WE NEED THIS:
 * If a company is called "<script>alert('hack')</script>", without escaping,
 * that would be injected into the email HTML. While email clients often
 * sanitize, it's a security best practice to escape all dynamic content.
 *
 * USAGE:
 * import { escapeHtml } from '../utils/escapeHtml.js';
 * const safeName = escapeHtml(userInput);
 */

const escapeMap = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/**
 * Escapes special HTML characters in a string.
 * @param {string} str - The string to escape
 * @returns {string} The escaped string safe for HTML insertion
 */
export function escapeHtml(str) {
  if (str == null) {
    return '';
  }
  return String(str).replace(/[&<>"']/g, (char) => escapeMap[char]);
}