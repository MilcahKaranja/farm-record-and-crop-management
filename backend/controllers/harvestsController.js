'use strict';
const { getDb } = require('../database/db');
const { validate, isValidDate } = require('../utils/validate');
const { ok } = require('../utils/respond');
const { badRequest } = require('../utils/httpError');
const { HARVEST_UNITS } = require('../utils/constants');
const { requireOwned, resolveFarmAndCrop } = require('../services/ownership');
const { toKg, round } = require('../services/calculations');

const rules = {
  crop_id: { type: 'id', label: 'Crop', required: true },
  harvest_date: { type: 'date', label: 'Harvest date', required: true, pastOrToday: true },
  quantity: { type: 'number', label: 'Quantity harvested', required: true, min: 0, max: 10000000 },
  unit: { type: 'enum', label: 'Unit', values: HARVEST_UNITS, required: true },
  quality: { type: 'string', label: 'Quality notes', maxLength: 200 },
  destination: { type: 'string', label: 'Use / destination', maxLength: 200 },
  notes: { type: 'string', label: 'Notes', maxLength: 1000 },
};

const SELECT = `SELECT h.*, f.name AS farm_name, c.name AS crop_name, c.variety, s.name AS season_name, rb.full_name AS recorded_by_name, rb.role AS recorded_by_role
  FROM harvests h JOIN farms f ON f.id = h.farm_id JOIN crops c ON c.id = h.crop_id LEFT JOIN seasons s ON s.id = c.season_id
  LEFT JOIN users rb ON rb.id = h.created_by`;

function buildFilters(q, uid) {
  const where = ['h.user_id = $uid'];
  const p = { uid };
  if (Number(q.farm_id)) { where.push('h.farm_id = $farm'); p.farm = Number(q.farm_id); }
  if (Number(q.crop_id)) { where.push('h.crop_id = $crop'); p.crop = Number(q.crop_id); }
  if (Number(q.season_id)) { where.push('c.season_id = $season'); p.season = Number(q.season_id); }
  if (q.from && isValidDate(q.from)) { where.push('h.harvest_date >= $from'); p.from = q.from; }
  if (q.to && isValidDate(q.to)) { where.push('h.harvest_date <= $to'); p.to = q.to; }
  return { where: where.join(' AND '), params: p };
}

async function queryHarvests(q, uid) {
  const { where, params } = buildFilters(q, uid);
  return await getDb().prepare(`${SELECT} WHERE ${where} ORDER BY h.harvest_date DESC, h.id DESC`).all(params);
}

async function list(req, res) {
  const rows = await queryHarvests(req.query, req.ownerId);
  ok(res, { rows, total_kg: round(rows.reduce((s, r) => s + r.quantity_kg, 0), 3) });
}

/** Totals per crop, per farm and per season - all in kilograms. */
async function summary(req, res) {
  const { where, params } = buildFilters(req.query, req.ownerId);
  const db = getDb();
  const base = `FROM harvests h JOIN farms f ON f.id = h.farm_id JOIN crops c ON c.id = h.crop_id
    LEFT JOIN seasons s ON s.id = c.season_id WHERE ${where}`;
  ok(res, {
    total_kg: (await db.prepare(`SELECT COALESCE(SUM(h.quantity_kg),0) AS t ${base}`).get(params)).t,
    byCrop: await db.prepare(`SELECT c.id, c.name || ' (' || f.name || ')' AS name, SUM(h.quantity_kg) AS total_kg, COUNT(*) AS count
      ${base} GROUP BY c.id ORDER BY total_kg DESC`).all(params),
    byCropName: await db.prepare(`SELECT c.name, SUM(h.quantity_kg) AS total_kg ${base} GROUP BY lower(c.name) ORDER BY total_kg DESC`).all(params),
    byFarm: await db.prepare(`SELECT f.id, f.name, SUM(h.quantity_kg) AS total_kg, COUNT(*) AS count ${base} GROUP BY f.id ORDER BY total_kg DESC`).all(params),
    bySeason: await db.prepare(`SELECT s.id, COALESCE(s.name, 'No season') AS name, SUM(h.quantity_kg) AS total_kg, COUNT(*) AS count
      ${base} GROUP BY s.id ORDER BY total_kg DESC`).all(params),
  });
}

async function prepare(uid, body) {
  const data = validate(body, rules);
  const { farm, crop } = await resolveFarmAndCrop(uid, null, data.crop_id, { cropRequired: true });
  if (crop.planting_date && data.harvest_date < crop.planting_date) {
    throw badRequest('Please correct the highlighted fields.', { harvest_date: `Harvest date cannot be before the planting date (${crop.planting_date}).` });
  }
  if (crop.status === 'planned') {
    throw badRequest('Please correct the highlighted fields.', { crop_id: 'This crop is still "Planned". Update its status and planting date before recording a harvest.' });
  }
  return { data, farm, crop, quantityKg: toKg(data.quantity, data.unit) };
}

async function getOne(id, uid) {
  return await getDb().prepare(`${SELECT} WHERE h.id = $id AND h.user_id = $uid`).get({ id, uid });
}

async function create(req, res) {
  const uid = req.ownerId;
  const { data, farm, crop, quantityKg } = await prepare(uid, req.body);
  const r = await getDb().prepare(`INSERT INTO harvests (user_id, farm_id, crop_id, harvest_date, quantity, unit, quantity_kg, quality, destination, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(uid, farm.id, crop.id, data.harvest_date, data.quantity, data.unit, quantityKg,
    data.quality, data.destination, data.notes, req.user.id);
  ok(res, await getOne(r.lastInsertRowid, uid), 201);
}

async function update(req, res) {
  const uid = req.ownerId;
  const h = await requireOwned('harvests', req.params.id, uid);
  const { data, farm, crop, quantityKg } = await prepare(uid, req.body);
  await getDb().prepare(`UPDATE harvests SET farm_id = ?, crop_id = ?, harvest_date = ?, quantity = ?, unit = ?, quantity_kg = ?, quality = ?,
    destination = ?, notes = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`).run(farm.id, crop.id, data.harvest_date,
    data.quantity, data.unit, quantityKg, data.quality, data.destination, data.notes, h.id, uid);
  ok(res, await getOne(h.id, uid));
}

async function remove(req, res) {
  const h = await requireOwned('harvests', req.params.id, req.ownerId);
  await getDb().prepare('DELETE FROM harvests WHERE id = ? AND user_id = ?').run(h.id, req.ownerId);
  ok(res, { deleted: true });
}

module.exports = { list, summary, create, update, remove, queryHarvests };
