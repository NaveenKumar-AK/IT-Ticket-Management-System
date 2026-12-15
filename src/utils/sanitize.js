const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Strips script/style blocks, HTML tags, and dangerous URI protocols from a string.
 * Preserves ordinary plain-text characters such as '<' when not forming an HTML tag.
 * @param {string} input - Raw string value.
 * @returns {string} Sanitised plain text.
 */
function sanitizeText(input) {
  if (typeof input !== 'string') {
    return input;
  }

  return input
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<\/?[a-zA-Z][^>]*>/g, '')
    .replace(/\b(?:javascript|vbscript|data)\s*:/gi, '')
    .replace(/\bon[a-z]+\s*=/gi, '')
    .trim();
}

/**
 * Recursively strips NoSQL operator keys (starting with '$' or containing '.')
 * and prototype-pollution keys from plain objects/arrays, while sanitising strings.
 * @param {unknown} value - Untrusted input value.
 * @returns {unknown} Sanitised deep copy.
 */
function sanitizeInput(value, { preserveTextKeys = new Set() } = {}) {
  if (typeof value === 'string') {
    return sanitizeText(value);
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeInput(item, { preserveTextKeys }));
  }

  if (value !== null && typeof value === 'object') {
    const cleanObj = {};
    for (const [key, val] of Object.entries(value)) {
      if (key.startsWith('$') || key.includes('.') || FORBIDDEN_KEYS.has(key)) {
        continue;
      }
      if (preserveTextKeys.has(key) && typeof val === 'string') {
        cleanObj[key] = val;
      } else {
        cleanObj[key] = sanitizeInput(val, { preserveTextKeys });
      }
    }
    return cleanObj;
  }

  return value;
}

/**
 * Escapes special regular-expression metacharacters so user search queries can be
 * safely compiled into a case-insensitive partial-match RegExp without ReDoS.
 * @param {string} str - Raw search string.
 * @returns {string} Escaped regex pattern string.
 */
function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = {
  sanitizeText,
  sanitizeInput,
  escapeRegex,
};
