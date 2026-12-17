'use strict';
/**
 * Central configuration. Values come from environment variables
 * (optionally loaded from a .env file in the project root).
 */
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.resolve(__dirname, '..', '..');
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envFile);
}

const env = process.env.NODE_ENV || 'development';

const config = {
  root: ROOT,
  env,
  isProduction: env === 'production',
  port: Number(process.env.PORT) || 3000,
  dbType: (process.env.DB_TYPE || 'sqlite').toLowerCase(),
  dbPath: path.resolve(ROOT, process.env.DB_PATH || './data/farm_records.db'),
  mysql: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'farm_records',
  },
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS) || 12,
  cookieSecure: process.env.COOKIE_SECURE === 'true' || env === 'production',
  sessionCookieName: 'frms_sid',
  frontendDir: path.join(ROOT, 'frontend'),
};

module.exports = config;
