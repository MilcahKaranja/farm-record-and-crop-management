'use strict';
/** Builds the Express application (kept separate from server.js so tests can start it on any port). */
const path = require('node:path');
const express = require('express');
const config = require('./config');
const routes = require('./routes');
const { securityHeaders, requireJsonAndSameOrigin } = require('./middleware/security');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const { getSessionToken } = require('./middleware/auth');
const { getUserBySessionToken } = require('./services/authService');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.use(securityHeaders);
  app.use(express.json({ limit: '100kb' }));

  app.use('/api', (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  app.use('/api', requireJsonAndSameOrigin, routes);
  app.use('/api', notFoundHandler);

  // Page-level redirects so logged-in users skip the login page and vice versa.
  const send = (file) => (req, res) => res.sendFile(path.join(config.frontendDir, file));
  app.get(['/login', '/login.html'], async (req, res, next) => (await getUserBySessionToken(getSessionToken(req)) ? res.redirect('/') : send('login.html')(req, res, next)));
  app.get(['/register', '/register.html'], async (req, res, next) => (await getUserBySessionToken(getSessionToken(req)) ? res.redirect('/') : send('register.html')(req, res, next)));
  app.get(['/', '/index.html'], async (req, res, next) => (await getUserBySessionToken(getSessionToken(req)) ? send('index.html')(req, res, next) : res.redirect('/login')));

  app.use(express.static(config.frontendDir, { index: false, extensions: ['html'] }));
  app.use((req, res) => res.status(404).sendFile(path.join(config.frontendDir, '404.html')));
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
