'use strict';
const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');

let db;

// Tables whose rows record which user entered them (the farmer or a farm supervisor), with the
// short name used for MySQL index and constraint names.
const CREATED_BY_TABLES = [['activities', 'activities'], ['input_applications', 'input_apps'], ['expenses', 'expenses'], ['harvests', 'harvests']];

function sqliteOpen(dbPath) {
  const { DatabaseSync } = require('node:sqlite');
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const conn = new DatabaseSync(dbPath);
  conn.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  conn.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  // Upgrade databases created before role-based sharing: add the created_by column where missing.
  for (const [table] of CREATED_BY_TABLES) {
    const cols = conn.prepare(`PRAGMA table_info(${table})`).all();
    if (!cols.some((c) => c.name === 'created_by')) {
      conn.exec(`ALTER TABLE ${table} ADD COLUMN created_by INTEGER REFERENCES users(id) ON DELETE SET NULL`);
    }
  }
  const prepare = conn.prepare.bind(conn);
  conn.prepare = (sql) => {
    const stmt = prepare(sql);
    stmt.setAllowUnknownNamedParameters(true);
    return stmt;
  };
  return conn;
}

function mysqlPrepare(conn, sql) {
  let convertedSql = sql
    .replace(/datetime\('now'\)/gi, 'NOW()')
    .replace(/date\('now'\)/gi, 'CURDATE()')
    .replace(/\bsubstr\(/gi, 'SUBSTRING(')
    .replace(/\bdate\(/gi, 'DATE(')
    .replace(/\s+COLLATE\s+NOCASE/gi, '');
  if (/ON CONFLICT\s*\([^)]*\)\s*DO NOTHING/i.test(convertedSql)) {
    convertedSql = convertedSql
      .replace(/INSERT\s+INTO/i, 'INSERT IGNORE INTO')
      .replace(/\s+ON CONFLICT\s*\([^)]*\)\s*DO NOTHING/i, '');
  }
  const named = [];
  convertedSql = convertedSql.replace(/\$([A-Za-z_][A-Za-z0-9_]*)/g, (_match, name) => {
    named.push(name);
    return '?';
  });
  const valuesFor = (args) => {
    if (named.length && args.length === 1 && args[0] && typeof args[0] === 'object') {
      return named.map((name) => args[0][name]);
    }
    return args;
  };
  return {
    async get(...args) {
      const [rows] = await conn.execute(convertedSql, valuesFor(args));
      return rows[0];
    },
    async all(...args) {
      const [rows] = await conn.execute(convertedSql, valuesFor(args));
      return rows;
    },
    async run(...args) {
      const [result] = await conn.execute(convertedSql, valuesFor(args));
      return { lastInsertRowid: result.insertId, changes: result.affectedRows };
    },
  };
}

function mysqlConnection(conn) {
  return {
    prepare: (sql) => mysqlPrepare(conn, sql),
    async exec(sql) {
      await conn.query(sql);
    },
  };
}

async function mysqlOpen() {
  const mysql = require('mysql2/promise');
  const { database, ...serverConfig } = config.mysql;
  const admin = await mysql.createConnection({ ...serverConfig, multipleStatements: true });
  await admin.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await admin.end();

  const pool = mysql.createPool({
    ...config.mysql,
    waitForConnections: true,
    connectionLimit: 10,
    multipleStatements: true,
    dateStrings: true,
  });
  pool.on('connection', (connection) => {
    connection.query("SET SESSION sql_mode = CONCAT(REPLACE(@@sql_mode, 'ONLY_FULL_GROUP_BY', ''), ',PIPES_AS_CONCAT')");
  });
  await pool.query(fs.readFileSync(path.join(__dirname, 'schema.mysql.sql'), 'utf8'));
  // Upgrade databases created before role-based sharing: add the created_by column where missing.
  for (const [table, short] of CREATED_BY_TABLES) {
    const [rows] = await pool.query(`SELECT COUNT(*) AS n FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = 'created_by'`, [table]);
    if (Number(rows[0].n) === 0) {
      await pool.query(`ALTER TABLE ${table} ADD COLUMN created_by BIGINT UNSIGNED NULL,
        ADD KEY idx_${short}_created_by (created_by),
        ADD CONSTRAINT fk_${short}_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL`);
    }
  }
  return pool;
}

async function open(dbPath = config.dbPath) {
  if (db) return db;
  if (config.dbType === 'mysql') {
    db = await mysqlOpen();
    db.prepare = (sql) => mysqlPrepare(db, sql);
    db.exec = async (sql) => { await db.query(sql); };
  } else {
    db = sqliteOpen(dbPath);
  }
  return db;
}

function getDb() {
  if (!db) throw new Error('Database has not been opened. Call db.open() first.');
  return db;
}

async function transaction(fn) {
  const conn = getDb();
  if (config.dbType === 'mysql') {
    const mysqlConn = await conn.getConnection();
    try {
      await mysqlConn.beginTransaction();
      const result = await fn(mysqlConnection(mysqlConn));
      await mysqlConn.commit();
      return result;
    } catch (err) {
      await mysqlConn.rollback();
      throw err;
    } finally {
      mysqlConn.release();
    }
  }

  conn.exec('BEGIN');
  try {
    const result = await fn(conn);
    conn.exec('COMMIT');
    return result;
  } catch (err) {
    conn.exec('ROLLBACK');
    throw err;
  }
}

async function close() {
  if (!db) return;
  if (config.dbType === 'mysql') await db.end();
  else db.close();
  db = undefined;
}

module.exports = { open, getDb, transaction, close };
