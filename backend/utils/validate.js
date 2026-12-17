'use strict';
/**
 * Small declarative validator used by every controller.
 *
 * rules: { fieldName: { type, label, required, min, max, maxLength, values, pastOrToday } }
 * types: 'string' | 'number' | 'integer' | 'date' | 'enum' | 'id' | 'email' | 'phone'
 *
 * Returns a cleaned object containing only known fields. Throws HttpError(400) with
 * a field -> message map if anything is invalid.
 */
const { badRequest } = require('./httpError');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^\+?[0-9 ()-]{9,20}$/;

function isValidDate(value) {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
    && y >= 1950 && y <= 2100;
}

function today() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function isEmpty(v) {
  return v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
}

function validate(body, rules, { partial = false } = {}) {
  const src = body && typeof body === 'object' ? body : {};
  const out = {};
  const errors = {};

  for (const [field, rule] of Object.entries(rules)) {
    const label = rule.label || field;
    let value = src[field];

    if (partial && !(field in src)) continue;

    if (isEmpty(value)) {
      if (rule.required) errors[field] = `${label} is required.`;
      else out[field] = rule.default !== undefined ? rule.default : null;
      continue;
    }

    switch (rule.type) {
      case 'string':
      case 'email':
      case 'phone': {
        if (typeof value !== 'string' && typeof value !== 'number') { errors[field] = `${label} must be text.`; break; }
        value = String(value).trim();
        const maxLength = rule.maxLength || 255;
        if (value.length > maxLength) { errors[field] = `${label} must be at most ${maxLength} characters.`; break; }
        if (rule.minLength && value.length < rule.minLength) { errors[field] = `${label} must be at least ${rule.minLength} characters.`; break; }
        if (rule.type === 'email') {
          value = value.toLowerCase();
          if (!EMAIL_RE.test(value)) { errors[field] = 'Enter a valid email address, e.g. jane@example.com.'; break; }
        }
        if (rule.type === 'phone' && !PHONE_RE.test(value)) { errors[field] = 'Enter a valid phone number, e.g. 0712 345 678.'; break; }
        out[field] = value;
        break;
      }
      case 'number':
      case 'integer':
      case 'id': {
        const num = typeof value === 'number' ? value : Number(String(value).replace(/,/g, '').trim());
        if (!Number.isFinite(num)) { errors[field] = `${label} must be a number.`; break; }
        if ((rule.type === 'integer' || rule.type === 'id') && !Number.isInteger(num)) { errors[field] = `${label} must be a whole number.`; break; }
        if (rule.type === 'id' && num <= 0) { errors[field] = `Select a valid ${label.toLowerCase()}.`; break; }
        if (rule.positive && num <= 0) { errors[field] = `${label} must be greater than zero.`; break; }
        if (rule.min !== undefined && num < rule.min) { errors[field] = `${label} cannot be less than ${rule.min}.`; break; }
        if (rule.max !== undefined && num > rule.max) { errors[field] = `${label} cannot be more than ${rule.max.toLocaleString('en-KE')}.`; break; }
        out[field] = num;
        break;
      }
      case 'date': {
        value = String(value).trim();
        if (!isValidDate(value)) { errors[field] = `${label} must be a valid date.`; break; }
        if (rule.pastOrToday && value > today()) { errors[field] = `${label} cannot be in the future.`; break; }
        out[field] = value;
        break;
      }
      case 'enum': {
        value = String(value).trim();
        if (!rule.values.includes(value)) { errors[field] = `Select a valid ${label.toLowerCase()}.`; break; }
        out[field] = value;
        break;
      }
      default:
        throw new Error(`Unknown validation type ${rule.type}`);
    }
  }

  if (Object.keys(errors).length) {
    throw badRequest('Please correct the highlighted fields.', errors);
  }
  return out;
}

module.exports = { validate, isValidDate, today };
