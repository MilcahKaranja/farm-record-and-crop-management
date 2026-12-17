'use strict';
const { getDb, transaction } = require('../database/db');
const { validate, today } = require('../utils/validate');
const { ok } = require('../utils/respond');
const { badRequest } = require('../utils/httpError');
const { AREA_UNITS, CROP_STATUSES } = require('../utils/constants');
const { requireOwned, requireOwnedRef } = require('../services/ownership');
const { toAcres } = require('../services/calculations');
const production = require('../services/productionService');

const rules = {
  farm_id: { type: 'id', label: 'Farm', required: true },
  season_id: { type: 'id', label: 'Season' },
  name: { type: 'string', label: 'Crop name', required: true, maxLength: 80 },
  variety: { type: 'string', label: 'Variety', maxLength: 80 },
  planting_date: { type: 'date', label: 'Planting date' },
  expected_harvest_date: { type: 'date', label: 'Expected harvest date' },
  actual_harvest_date: { type: 'date', label: 'Actual harvest date', pastOrToday: true },
  area: { type: 'number', label: 'Land used', required: true, positive: true, max: 100000 },
  area_unit: { type: 'enum', label: 'Land unit', values: AREA_UNITS, default: 'acres' },
  status: { type: 'enum', label: 'Status', values: CROP_STATUSES, default: 'planned' },
  notes: { type: 'string', label: 'Notes', maxLength: 1000 },
};

const fail = (fields) => badRequest('Please correct the highlighted fields.', fields);

/** Business rules that involve more than one field. */
async function checkConsistency(data, farm, userId, cropId) {
  const errors = {};
  if (data.status !== 'planned' && !data.planting_date) errors.planting_date = 'Enter the planting date for a crop that is already in the ground.';
  if (data.status !== 'planned' && data.planting_date && data.planting_date > today()) errors.planting_date = 'Planting date is in the future. Set the status to "Planned" or correct the date.';
  if (data.planting_date && data.expected_harvest_date && data.expected_harvest_date < data.planting_date) errors.expected_harvest_date = 'Expected harvest date must be after the planting date.';
  if (data.actual_harvest_date && data.planting_date && data.actual_harvest_date < data.planting_date) errors.actual_harvest_date = 'Harvest date cannot be before the planting date.';
  if (data.status === 'harvested' && !data.actual_harvest_date) errors.actual_harvest_date = 'Enter the date harvesting was completed.';
  if (toAcres(data.area, data.area_unit) > toAcres(farm.size, farm.size_unit) + 1e-9) {
    errors.area = `Land used cannot be more than the farm size (${farm.size} ${farm.size_unit}).`;
  }
  if (cropId) {
    const firstHarvest = (await getDb().prepare('SELECT MIN(harvest_date) AS d FROM harvests WHERE crop_id = ?').get(cropId)).d;
    if (firstHarvest && data.planting_date && data.planting_date > firstHarvest) errors.planting_date = `A harvest is already recorded on ${firstHarvest}; planting date must be before it.`;
  }
  if (data.season_id) await requireOwnedRef('seasons', data.season_id, userId, 'season_id');
  if (Object.keys(errors).length) throw fail(errors);
}

async function list(req, res) {
  const { status, farm_id, season_id, q } = req.query;
  let crops = await production.cropMetrics(req.ownerId, {
    status: CROP_STATUSES.includes(status) ? status : undefined,
    farm_id: Number(farm_id) || undefined,
    season_id: Number(season_id) || undefined,
  });
  if (q && String(q).trim()) {
    const term = String(q).trim().toLowerCase();
    crops = crops.filter((c) => [c.name, c.variety, c.farm_name, c.season_name, c.notes]
      .some((v) => v && String(v).toLowerCase().includes(term)));
  }
  ok(res, crops);
}

async function get(req, res) {
  const uid = req.ownerId;
  const crop = await requireOwned('crops', req.params.id, uid);
  const db = getDb();
  const [metrics] = await production.cropMetrics(uid, { crop_id: crop.id });
  const expenses = await db.prepare('SELECT * FROM expenses WHERE crop_id = ? AND user_id = ? ORDER BY expense_date DESC').all(crop.id, uid);
  const harvests = await db.prepare('SELECT * FROM harvests WHERE crop_id = ? AND user_id = ? ORDER BY harvest_date DESC').all(crop.id, uid);
  const inputs = await db.prepare(`SELECT ia.*, i.name AS input_name, i.category AS input_category, e.amount AS cost
    FROM input_applications ia JOIN inputs i ON i.id = ia.input_id LEFT JOIN expenses e ON e.input_application_id = ia.id
    WHERE ia.crop_id = ? AND ia.user_id = ? ORDER BY ia.application_date DESC`).all(crop.id, uid);
  const activities = await db.prepare('SELECT * FROM activities WHERE crop_id = ? AND user_id = ? ORDER BY scheduled_date DESC').all(crop.id, uid);

  // One combined, date-ordered history of everything that happened to this crop.
  const history = [
    ...(crop.planting_date ? [{ date: crop.planting_date, kind: 'planting', text: 'Crop planted' }] : []),
    ...activities.map((a) => ({ date: a.completed_date || a.scheduled_date, kind: 'activity', text: a.title, status: a.status })),
    ...inputs.map((i) => ({ date: i.application_date, kind: 'input', text: `${i.input_name}: ${i.quantity} ${i.unit}`, amount: i.cost })),
    // Input costs are already shown on the input line above, so their linked expenses are not repeated.
    ...expenses.filter((e) => !e.input_application_id).map((e) => ({ date: e.expense_date, kind: 'expense', text: e.description, amount: e.amount })),
    ...harvests.map((h) => ({ date: h.harvest_date, kind: 'harvest', text: `Harvested ${h.quantity} ${h.unit}`, quantity_kg: h.quantity_kg })),
  ].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  ok(res, { crop: metrics, expenses, harvests, inputs, activities, history });
}

async function create(req, res) {
  const uid = req.ownerId;
  const data = validate(req.body, rules);
  const farm = await requireOwnedRef('farms', data.farm_id, uid, 'farm_id');
  await checkConsistency(data, farm, uid, null);
  const r = await getDb().prepare(`INSERT INTO crops (user_id, farm_id, season_id, name, variety, planting_date, expected_harvest_date,
    actual_harvest_date, area, area_unit, status, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(uid, farm.id,
    data.season_id, data.name, data.variety, data.planting_date, data.expected_harvest_date, data.actual_harvest_date,
    data.area, data.area_unit, data.status, data.notes);
  ok(res, await requireOwned('crops', r.lastInsertRowid, uid), 201);
}

async function update(req, res) {
  const uid = req.ownerId;
  const crop = await requireOwned('crops', req.params.id, uid);
  const data = validate(req.body, rules);
  const farm = await requireOwnedRef('farms', data.farm_id, uid, 'farm_id');
  await checkConsistency(data, farm, uid, crop.id);
  await transaction(async (tx) => {
    await tx.prepare(`UPDATE crops SET farm_id = ?, season_id = ?, name = ?, variety = ?, planting_date = ?, expected_harvest_date = ?,
      actual_harvest_date = ?, area = ?, area_unit = ?, status = ?, notes = ?, updated_at = datetime('now')
      WHERE id = ? AND user_id = ?`).run(farm.id, data.season_id, data.name, data.variety, data.planting_date,
      data.expected_harvest_date, data.actual_harvest_date, data.area, data.area_unit, data.status, data.notes, crop.id, uid);
    // Keep linked records on the same farm if the crop is moved.
    if (farm.id !== crop.farm_id) {
      for (const t of ['activities', 'input_applications', 'expenses', 'harvests']) {
        await tx.prepare(`UPDATE ${t} SET farm_id = ? WHERE crop_id = ? AND user_id = ?`).run(farm.id, crop.id, uid);
      }
    }
  });
  ok(res, await requireOwned('crops', crop.id, uid));
}

/** Quick status change used by the "Update progress" action. */
async function updateStatus(req, res) {
  const uid = req.ownerId;
  const crop = await requireOwned('crops', req.params.id, uid);
  const data = validate(req.body, {
    status: { type: 'enum', label: 'Status', values: CROP_STATUSES, required: true },
    actual_harvest_date: { type: 'date', label: 'Actual harvest date', pastOrToday: true },
  });
  const merged = { ...crop, status: data.status, actual_harvest_date: data.actual_harvest_date || crop.actual_harvest_date };
  if (data.status !== 'harvested' && !data.actual_harvest_date) merged.actual_harvest_date = crop.status === 'harvested' ? null : crop.actual_harvest_date;
  const farm = await requireOwned('farms', crop.farm_id, uid);
  await checkConsistency(merged, farm, uid, crop.id);
  await getDb().prepare(`UPDATE crops SET status = ?, actual_harvest_date = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`)
    .run(merged.status, merged.actual_harvest_date, crop.id, uid);
  ok(res, await requireOwned('crops', crop.id, uid));
}

async function remove(req, res) {
  const crop = await requireOwned('crops', req.params.id, req.ownerId);
  await getDb().prepare('DELETE FROM crops WHERE id = ? AND user_id = ?').run(crop.id, req.ownerId);
  ok(res, { deleted: true });
}

module.exports = { list, get, create, update, updateStatus, remove };
