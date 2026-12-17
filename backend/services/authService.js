'use strict';
/**
 * Password hashing (scrypt, built into Node) and database-backed sessions.
 * The browser only holds a random token; the database stores its SHA-256 hash,
 * so a leaked database cannot be used to hijack sessions.
 */
const crypto = require('node:crypto');
const { getDb } = require('../database/db');
const config = require('../config');

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };
const KEY_LEN = 64;

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, KEY_LEN, SCRYPT_PARAMS);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored).split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length, SCRYPT_PARAMS);
  return crypto.timingSafeEqual(expected, actual);
}

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

// Session times are stored and compared in UTC ('YYYY-MM-DD HH:MM:SS'), computed here rather than with the
// database clock: MySQL's NOW() uses the server's local time zone, which made sessions end early.
const utcStamp = (date = new Date()) => date.toISOString().replace('T', ' ').slice(0, 19);

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + config.sessionTtlHours * 3600 * 1000);
  const db = getDb();
  await db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(utcStamp());
  await db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(sha256(token), userId, utcStamp(expires));
  return { token, expires };
}

async function getUserBySessionToken(token) {
  if (!token) return null;
  return await getDb().prepare(`
    SELECT u.id, u.full_name, u.email, u.phone, u.location, u.role, u.created_at
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?`).get(sha256(token), utcStamp()) || null;
}

async function destroySession(token) {
  if (token) await getDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

async function destroyAllSessionsForUser(userId, exceptToken) {
  if (exceptToken) {
    await getDb().prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(userId, sha256(exceptToken));
  } else {
    await getDb().prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }
}

module.exports = {
  hashPassword, verifyPassword, createSession, getUserBySessionToken, destroySession, destroyAllSessionsForUser,
};
