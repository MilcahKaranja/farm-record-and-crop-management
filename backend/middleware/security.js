'use strict';
const { HttpError } = require('../utils/httpError');

/** Standard security headers (a lightweight equivalent of helmet). */
function securityHeaders(_req, res, next) {
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.removeHeader('X-Powered-By');
  next();
}

/**
 * CSRF defence in depth: the session cookie is SameSite=Strict, and every state-changing
 * API request must be JSON and (when the browser sends one) come from our own origin.
 */
function requireJsonAndSameOrigin(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin) {
    const host = req.headers.host;
    let originHost;
    try { originHost = new URL(origin).host; } catch { originHost = null; }
    if (originHost !== host) return next(new HttpError(403, 'Cross-origin request blocked.'));
  }
  if (req.method !== 'DELETE' && !req.is('application/json')) {
    return next(new HttpError(415, 'Requests must be sent as JSON.'));
  }
  next();
}

/** Simple in-memory rate limiter (per IP + key) for login/registration. */
function rateLimit({ windowMs, max, message }) {
  const hits = new Map();
  return (req, _res, next) => {
    const now = Date.now();
    const key = req.ip;
    const entry = hits.get(key);
    if (!entry || entry.reset < now) {
      hits.set(key, { count: 1, reset: now + windowMs });
      return next();
    }
    entry.count += 1;
    if (entry.count > max) return next(new HttpError(429, message));
    next();
  };
}

module.exports = { securityHeaders, requireJsonAndSameOrigin, rateLimit };
