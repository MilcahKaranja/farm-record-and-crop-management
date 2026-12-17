'use strict';
/**
 * Advice from extension officers to a farmer (req.ownerId).
 *  - Extension officers write, edit and delete their own advice.
 *  - The farmer reads it and marks it as read; a farm supervisor can read it too.
 */
const { getDb } = require('../database/db');
const { validate } = require('../utils/validate');
const { ok } = require('../utils/respond');
const { notFound } = require('../utils/httpError');
const { requireOwnedRef } = require('../services/ownership');

const rules = {
  crop_id: { type: 'id', label: 'Crop' },
  title: { type: 'string', label: 'Subject', required: true, maxLength: 120 },
  message: { type: 'string', label: 'Advice', required: true, maxLength: 2000 },
};

const SELECT = `SELECT ad.*, o.full_name AS officer_name, o.phone AS officer_phone, c.name AS crop_name, f.name AS farm_name
  FROM advice ad JOIN users o ON o.id = ad.officer_id LEFT JOIN crops c ON c.id = ad.crop_id LEFT JOIN farms f ON f.id = c.farm_id`;

async function getOne(id) {
  return await getDb().prepare(`${SELECT} WHERE ad.id = ?`).get(id);
}

async function list(req, res) {
  const rows = await getDb().prepare(`${SELECT} WHERE ad.farmer_id = ? ORDER BY ad.created_at DESC, ad.id DESC`).all(req.ownerId);
  ok(res, { rows, unread: rows.filter((r) => !Number(r.is_read)).length });
}

async function create(req, res) {
  const data = validate(req.body, rules);
  if (data.crop_id) await requireOwnedRef('crops', data.crop_id, req.ownerId, 'crop_id');
  const r = await getDb().prepare('INSERT INTO advice (farmer_id, officer_id, crop_id, title, message) VALUES (?, ?, ?, ?, ?)')
    .run(req.ownerId, req.user.id, data.crop_id || null, data.title, data.message);
  ok(res, await getOne(r.lastInsertRowid), 201);
}

/** An officer may only change advice they wrote for this farmer. */
async function requireOwnAdvice(req) {
  const row = await getDb().prepare('SELECT * FROM advice WHERE id = ? AND farmer_id = ? AND officer_id = ?')
    .get(Number(req.params.id), req.ownerId, req.user.id);
  if (!row) throw notFound('Advice');
  return row;
}

async function update(req, res) {
  const row = await requireOwnAdvice(req);
  const data = validate(req.body, rules);
  if (data.crop_id) await requireOwnedRef('crops', data.crop_id, req.ownerId, 'crop_id');
  // Edited advice is shown to the farmer as new again.
  await getDb().prepare(`UPDATE advice SET crop_id = ?, title = ?, message = ?, is_read = 0, updated_at = datetime('now') WHERE id = ?`)
    .run(data.crop_id || null, data.title, data.message, row.id);
  ok(res, await getOne(row.id));
}

async function remove(req, res) {
  const row = await requireOwnAdvice(req);
  await getDb().prepare('DELETE FROM advice WHERE id = ?').run(row.id);
  ok(res, { deleted: true });
}

/** The farmer marks advice as read (or unread again). */
async function setRead(req, res) {
  const read = req.body && req.body.is_read === false ? 0 : 1;
  const db = getDb();
  const row = await db.prepare('SELECT id FROM advice WHERE id = ? AND farmer_id = ?').get(Number(req.params.id), req.ownerId);
  if (!row) throw notFound('Advice');
  await db.prepare('UPDATE advice SET is_read = ? WHERE id = ?').run(read, row.id);
  ok(res, await getOne(row.id));
}

module.exports = { list, create, update, remove, setRead };
