'use strict';
const { getDb } = require('../database/db');
const { validate } = require('../utils/validate');
const { ok } = require('../utils/respond');
const { HttpError, badRequest } = require('../utils/httpError');
const { ROLES } = require('../utils/constants');
const auth = require('../services/authService');
const { setSessionCookie, clearSessionCookie, getSessionToken } = require('../middleware/auth');

const PASSWORD_RULE = { type: 'string', label: 'Password', required: true, minLength: 8, maxLength: 128 };

function checkPasswordStrength(password, field = 'password') {
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    throw badRequest('Please correct the highlighted fields.', { [field]: 'Password must contain at least one letter and one number.' });
  }
}

const profileRules = {
  full_name: { type: 'string', label: 'Full name', required: true, minLength: 2, maxLength: 100 },
  email: { type: 'email', label: 'Email', required: true, maxLength: 150 },
  phone: { type: 'phone', label: 'Phone number', required: true },
  location: { type: 'string', label: 'Location', required: true, maxLength: 120 },
  role: { type: 'enum', label: 'Account type', values: ROLES, default: 'farmer' },
};

function publicUser(row) {
  const { password_hash, ...user } = row;
  return user;
}

async function register(req, res) {
  const data = validate(req.body, { ...profileRules, password: PASSWORD_RULE });
  checkPasswordStrength(data.password);
  const db = getDb();
  if (await db.prepare('SELECT 1 FROM users WHERE email = ?').get(data.email)) {
    throw new HttpError(409, 'An account with this email already exists. Try logging in.', { email: 'This email is already registered.' });
  }
  const result = await db.prepare(`INSERT INTO users (full_name, email, phone, location, role, password_hash)
    VALUES (?, ?, ?, ?, ?, ?)`).run(data.full_name, data.email, data.phone, data.location, data.role, auth.hashPassword(data.password));
  const user = await db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
  const { token, expires } = await auth.createSession(user.id);
  setSessionCookie(res, token, expires);
  ok(res, { user: publicUser(user) }, 201);
}

async function login(req, res) {
  const data = validate(req.body, {
    email: { type: 'email', label: 'Email', required: true },
    password: { type: 'string', label: 'Password', required: true, maxLength: 128 },
  });
  const user = await getDb().prepare('SELECT * FROM users WHERE email = ?').get(data.email);
  // Same message for unknown email and wrong password, so accounts cannot be discovered.
  if (!user || !auth.verifyPassword(data.password, user.password_hash)) {
    throw new HttpError(401, 'Incorrect email or password.');
  }
  const { token, expires } = await auth.createSession(user.id);
  setSessionCookie(res, token, expires);
  ok(res, { user: publicUser(user) });
}

async function logout(req, res) {
  await auth.destroySession(getSessionToken(req));
  clearSessionCookie(res);
  ok(res, { loggedOut: true });
}

function me(req, res) {
  ok(res, { user: req.user });
}

// The account type (role) is chosen at registration and cannot be changed here: it decides what the
// account may do with shared farm records, so changing it would bypass the sharing rules.
const { role: _role, ...editableProfileRules } = profileRules;

async function updateProfile(req, res) {
  const data = validate(req.body, editableProfileRules);
  const db = getDb();
  const clash = await db.prepare('SELECT 1 FROM users WHERE email = ? AND id <> ?').get(data.email, req.user.id);
  if (clash) throw new HttpError(409, 'Another account already uses this email.', { email: 'This email is already registered.' });
  await db.prepare(`UPDATE users SET full_name = ?, email = ?, phone = ?, location = ?, updated_at = datetime('now')
    WHERE id = ?`).run(data.full_name, data.email, data.phone, data.location, req.user.id);
  ok(res, { user: publicUser(await db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)) });
}

async function changePassword(req, res) {
  const data = validate(req.body, {
    current_password: { type: 'string', label: 'Current password', required: true, maxLength: 128 },
    new_password: { ...PASSWORD_RULE, label: 'New password' },
  });
  checkPasswordStrength(data.new_password, 'new_password');
  const db = getDb();
  const row = await db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  if (!auth.verifyPassword(data.current_password, row.password_hash)) {
    throw badRequest('Please correct the highlighted fields.', { current_password: 'Current password is incorrect.' });
  }
  await db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?")
    .run(auth.hashPassword(data.new_password), req.user.id);
  await auth.destroyAllSessionsForUser(req.user.id, getSessionToken(req));
  ok(res, { changed: true });
}

module.exports = { register, login, logout, me, updateProfile, changePassword };
