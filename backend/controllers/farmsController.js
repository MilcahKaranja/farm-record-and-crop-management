'use strict';
const { getDb, transaction } = require('../database/db');
const { validate, today } = require('../utils/validate');
const { ok } = require('../utils/respond');
const { badRequest } = require('../utils/httpError');
const { AREA_UNITS } = require('../utils/constants');
const { requireOwned } = require('../services/ownership');
const { toAcres } = require('../services/calculations');
const production = require('../services/productionService');

const rules = {
  name: { type: 'string', label: 'Farm name', required: true, maxLength: 100 },
  location: { type: 'string', label: 'Location', required: true, maxLength: 150 },
  size: { type: 'number', label: 'Farm size', required: true, positive: true, max: 100000 },
  size_unit: { type: 'enum', label: 'Size unit', values: AREA_UNITS, default: 'acres' },
  soil_type: { type: 'string', label: 'Soil type', maxLength: 60 },
  description: { type: 'string', label: 'Description', maxLength: 1000 },
  registered_on: { type: 'date', label: 'Date registered', pastOrToday: true },
};

async function list(req, res) {
  const rows = await getDb().prepare(`
    SELECT f.*,
      (SELECT COUNT(*) FROM crops c WHERE c.farm_id = f.id) AS crop_count,
      (SELECT COUNT(*) FROM crops c WHERE c.farm_id = f.id AND c.status IN ('planted','growing','ready')) AS active_crop_count,
      (SELECT COALESCE(SUM(amount),0) FROM expenses e WHERE e.farm_id = f.id) AS total_expenses,
      (SELECT COALESCE(SUM(quantity_kg),0) FROM harvests h WHERE h.farm_id = f.id) AS total_harvest_kg
    FROM farms f WHERE f.user_id = ? ORDER BY f.name COLLATE NOCASE`).all(req.ownerId);
  ok(res, rows);
}

async function get(req, res) {
  const uid = req.ownerId;
  const farm = await requireOwned('farms', req.params.id, uid);
  const db = getDb();
  const crops = await production.cropMetrics(uid, { farm_id: farm.id });
  const activities = await db.prepare(`SELECT a.*, c.name AS crop_name FROM activities a LEFT JOIN crops c ON c.id = a.crop_id
    WHERE a.farm_id = ? AND a.user_id = ? ORDER BY a.scheduled_date DESC LIMIT 50`).all(farm.id, uid);
  const expenseByCategory = await db.prepare(`SELECT category, SUM(amount) AS total FROM expenses
    WHERE farm_id = ? AND user_id = ? GROUP BY category ORDER BY total DESC`).all(farm.id, uid);
  const totals = await db.prepare(`SELECT
      (SELECT COALESCE(SUM(amount),0) FROM expenses WHERE farm_id = $f AND user_id = $u) AS total_expenses,
      (SELECT COALESCE(SUM(amount),0) FROM expenses WHERE farm_id = $f AND user_id = $u AND crop_id IS NULL) AS general_expenses,
      (SELECT COALESCE(SUM(quantity_kg),0) FROM harvests WHERE farm_id = $f AND user_id = $u) AS total_harvest_kg,
      (SELECT COUNT(*) FROM input_applications WHERE farm_id = $f AND user_id = $u) AS input_count`).get({ f: farm.id, u: uid });
  ok(res, { farm, crops, activities, expenseByCategory, totals });
}

async function create(req, res) {
  const data = validate(req.body, rules);
  const result = await getDb().prepare(`INSERT INTO farms (user_id, name, location, size, size_unit, soil_type, description, registered_on)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(req.ownerId, data.name, data.location, data.size, data.size_unit,
    data.soil_type, data.description, data.registered_on || today());
  ok(res, await requireOwned('farms', result.lastInsertRowid, req.ownerId), 201);
}

async function update(req, res) {
  const farm = await requireOwned('farms', req.params.id, req.ownerId);
  const data = validate(req.body, rules);
  // The farm cannot become smaller than any single crop planted on it.
  const crops = await getDb().prepare('SELECT name, area, area_unit FROM crops WHERE farm_id = ?').all(farm.id);
  const farmAcres = toAcres(data.size, data.size_unit);
  const tooBig = crops.find((c) => toAcres(c.area, c.area_unit) > farmAcres + 1e-9);
  if (tooBig) {
    throw badRequest('Please correct the highlighted fields.', { size: `Farm size cannot be smaller than the land used by ${tooBig.name} (${tooBig.area} ${tooBig.area_unit}).` });
  }
  await getDb().prepare(`UPDATE farms SET name = ?, location = ?, size = ?, size_unit = ?, soil_type = ?, description = ?,
    registered_on = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`).run(data.name, data.location, data.size,
    data.size_unit, data.soil_type, data.description, data.registered_on || farm.registered_on, farm.id, req.ownerId);
  ok(res, await requireOwned('farms', farm.id, req.ownerId));
}

async function remove(req, res) {
  const farm = await requireOwned('farms', req.params.id, req.ownerId);
  // Related crops, activities, inputs, expenses and harvests are removed by ON DELETE CASCADE.
  await transaction(async (db) => await db.prepare('DELETE FROM farms WHERE id = ? AND user_id = ?').run(farm.id, req.ownerId));
  ok(res, { deleted: true });
}

module.exports = { list, get, create, update, remove };
