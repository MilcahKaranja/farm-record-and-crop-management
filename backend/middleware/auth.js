'use strict';
const config = require('../config');
const { getUserBySessionToken } = require('../services/authService');
const { HttpError } = require('../utils/httpError');

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    if (key) out[key] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function getSessionToken(req) {
  return parseCookies(req.headers.cookie)[config.sessionCookieName] || null;
}

/** Rejects the request with 401 unless a valid session cookie is present. Sets req.user. */
async function requireAuth(req, _res, next) {
  const user = await getUserBySessionToken(getSessionToken(req));
  if (!user) return next(new HttpError(401, 'Please log in to continue.'));
  req.user = user;
  next();
}

function setSessionCookie(res, token, expires) {
  res.cookie(config.sessionCookieName, token, {
    httpOnly: true, sameSite: 'strict', secure: config.cookieSecure, expires, path: '/',
  });
}

function clearSessionCookie(res) {
  res.clearCookie(config.sessionCookieName, { httpOnly: true, sameSite: 'strict', secure: config.cookieSecure, path: '/' });
}

module.exports = { requireAuth, getSessionToken, setSessionCookie, clearSessionCookie, parseCookies };
