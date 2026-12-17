'use strict';
const { getDb } = require('../database/db');
const { validate } = require('../utils/validate');
const { ok } = require('../utils/respond');
const { badRequest } = require('../utils/httpError');
const { requireOwned } = require('../services/ownership');

const rules = {
  name: { type: 'string', label: 'Season name', required: true, maxLength: 80 },
  start_date: { type: 'date', label: 'Start date', required: true },
  end_date: { type: 'date', label: 'End date', required: true },
  notes: { type: 'string', label: 'Notes', maxLength: 500 },
};

function check(data) {
  if (data.end_date < data.start_date) {
    throw badRequest('Please correct the highlighted fields.', { end_date: 'End date must be on or after the start date.' });
  }
}

async function list(req, res) {
  ok(res, await getDb().prepare(`SELECT s.*, (SELECT COUNT(*) FROM crops c WHERE c.season_id = s.id) AS crop_count
    FROM seasons s WHERE s.user_id = ? ORDER BY s.start_date DESC`).all(req.ownerId));
}

async function create(req, res) {
  const data = validate(req.body, rules);
  check(data);
  const r = await getDb().prepare('INSERT INTO seasons (user_id, name, start_date, end_date, notes) VALUES (?, ?, ?, ?, ?)')
    .run(req.ownerId, data.name, data.start_date, data.end_date, data.notes);
  ok(res, await requireOwned('seasons', r.lastInsertRowid, req.ownerId), 201);
}

async function update(req, res) {
  const season = await requireOwned('seasons', req.params.id, req.ownerId);
  const data = validate(req.body, rules);
  check(data);
  await getDb().prepare('UPDATE seasons SET name = ?, start_date = ?, end_date = ?, notes = ? WHERE id = ? AND user_id = ?')
    .run(data.name, data.start_date, data.end_date, data.notes, season.id, req.ownerId);
  ok(res, await requireOwned('seasons', season.id, req.ownerId));
}

async function remove(req, res) {
  const season = await requireOwned('seasons', req.params.id, req.ownerId);
  await getDb().prepare('DELETE FROM seasons WHERE id = ? AND user_id = ?').run(season.id, req.ownerId);
  ok(res, { deleted: true });
}

module.exports = { list, create, update, remove };
