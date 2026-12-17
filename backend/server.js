'use strict';
const config = require('./config');
const db = require('./database/db');
const { createApp } = require('./app');

async function main() {
  await db.open();
  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`Farm Record and Crop Management System running at http://localhost:${config.port}`);
    console.log(`Database: ${config.dbType === 'mysql' ? config.mysql.database : config.dbPath}`);
  });

  async function shutdown() {
    server.close(async () => { await db.close(); process.exit(0); });
  }
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Unable to start the server:', err);
  process.exitCode = 1;
});
