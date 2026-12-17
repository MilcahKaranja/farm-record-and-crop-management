'use strict';
/**
 * Agricultural input applications (fertilizer, pesticide, herbicide, seed, other).
 *
 * Cost rule (prevents double counting): if the farmer enters a cost, ONE expense is
 * created and linked to the input record (expenses.input_application_id). Editing the
 * input record updates that expense; deleting it deletes the expense. Production cost
 * is always calculated from the expenses table only.
 */
const { getDb, transaction } = require('../database/db');
const { validate, isValidDate } = require('../utils/validate');
const { ok } = require('../utils/respond');
const { badRequest } = require('../utils/httpError');
const { INPUT_CATEGORIES, INPUT_UNITS, INPUT_TO_EXPENSE_CATEGORY } = require('../utils/constants');
const { requireOwned, resolveFarmAndCrop } = require('../services/ownership');

const rules = {
  farm_id: { type: 'id', label: 'Farm' },
  crop_id: { type: 'id', label: 'Crop' },
  input_name: { type: 'string', label: 'Input name', required: true, maxLength: 100 },
  category: { type: 'enum', label: 'Input type', values: INPUT_CATEGORIES, required: true },
  quantity: { type: 'number', label: 'Quantity', required: true, positive: true, max: 1000000 },
  unit: { type: 'enum', label: 'Unit', values: INPUT_UNITS, required: true },
  application_date: { type: 'date', label: 'Date applied', required: true, pastOrToday: true },
  cost: { type: 'number', label: 'Cost', min: 0, max: 100000000 },
  notes: { type: 'string', label: 'Notes', maxLength: 1000 },
};

const SELECT = `SELECT ia.*, i.name AS input_name, i.category, f.name AS farm_name, c.name AS crop_name,
  e.id AS expense_id, e.amount AS cost, rb.full_name AS recorded_by_name, rb.role AS recorded_by_role
  FROM input_applications ia JOIN inputs i ON i.id = ia.input_id JOIN farms f ON f.id = ia.farm_id
  LEFT JOIN crops c ON c.id = ia.crop_id LEFT JOIN expenses e ON e.input_application_id = ia.id
  LEFT JOIN users rb ON rb.id = ia.created_by`;

function buildFilters(q, uid) {
  const where = ['ia.user_id = $uid'];
  const p = { uid };
  if (Number(q.farm_id)) { where.push('ia.farm_id = $farm'); p.farm = Number(q.farm_id); }
  if (Number(q.crop_id)) { where.push('ia.crop_id = $crop'); p.crop = Number(q.crop_id); }
  if (Number(q.season_id)) { where.push('c.season_id = $season'); p.season = Number(q.season_id); }
  if (INPUT_CATEGORIES.includes(q.category)) { where.push('i.category = $cat'); p.cat = q.category; }
  if (q.from && isValidDate(q.from)) { where.push('ia.application_date >= $from'); p.from = q.from; }
  if (q.to && isValidDate(q.to)) { where.push('ia.application_date <= $to'); p.to = q.to; }
  return { where: where.join(' AND '), params: p };
}

async function queryApplications(q, uid) {
  const { where, params } = buildFilters(q, uid);
  return await getDb().prepare(`${SELECT} WHERE ${where} ORDER BY ia.application_date DESC, ia.id DESC`).all(params);
}

async function list(req, res) {
  ok(res, await queryApplications(req.query, req.ownerId));
}

/** Usage totals grouped by crop/farm, input and unit (units are never mixed). */
async function summary(req, res) {
  const { where, params } = buildFilters(req.query, req.ownerId);
  const rows = await getDb().prepare(`SELECT f.name AS farm_name, COALESCE(c.name, 'General farm use') AS crop_name,
      i.name AS input_name, i.category, ia.unit, SUM(ia.quantity) AS total_quantity, COUNT(*) AS applications,
      COALESCE(SUM(e.amount), 0) AS total_cost
    FROM input_applications ia JOIN inputs i ON i.id = ia.input_id JOIN farms f ON f.id = ia.farm_id
    LEFT JOIN crops c ON c.id = ia.crop_id LEFT JOIN expenses e ON e.input_application_id = ia.id
    WHERE ${where} GROUP BY ia.farm_id, ia.crop_id, ia.input_id, ia.unit ORDER BY f.name, crop_name, i.name`).all(params);
  ok(res, rows);
}

/** Previously used input names, for autocomplete. */
async function catalog(req, res) {
  ok(res, await getDb().prepare('SELECT id, name, category FROM inputs WHERE user_id = ? ORDER BY name').all(req.ownerId));
}

async function upsertInput(db, uid, name, category) {
  await db.prepare('INSERT INTO inputs (user_id, name, category) VALUES (?, ?, ?) ON CONFLICT(user_id, name, category) DO NOTHING')
    .run(uid, name, category);
  return (await db.prepare('SELECT id FROM inputs WHERE user_id = ? AND name = ? AND category = ?').get(uid, name, category)).id;
}

function checkDate(data, crop) {
  if (crop && crop.planting_date && data.application_date < crop.planting_date && data.category !== 'seed') {
    // Allowed for land preparation inputs, but warn the user clearly if obviously wrong (before planting by > 1 year).
    const diffDays = (new Date(crop.planting_date) - new Date(data.application_date)) / 86400000;
    if (diffDays > 365) throw badRequest('Please correct the highlighted fields.', { application_date: 'Date applied is more than a year before this crop was planted.' });
  }
}

async function syncExpense(db, uid, appId, data, farmId, cropId, createdBy) {
  const existing = await db.prepare('SELECT id FROM expenses WHERE input_application_id = ?').get(appId);
  if (data.cost && data.cost > 0) {
    const description = `${data.input_name} (${data.quantity} ${data.unit})`;
    const category = INPUT_TO_EXPENSE_CATEGORY[data.category];
    if (existing) {
      await db.prepare(`UPDATE expenses SET farm_id = ?, crop_id = ?, category = ?, description = ?, amount = ?, expense_date = ?,
        updated_at = datetime('now') WHERE id = ?`).run(farmId, cropId, category, description, data.cost, data.application_date, existing.id);
    } else {
      await db.prepare(`INSERT INTO expenses (user_id, farm_id, crop_id, input_application_id, category, description, amount, expense_date, payment_notes, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(uid, farmId, cropId, appId, category, description, data.cost, data.application_date,
        'Recorded from Input Records', createdBy);
    }
  } else if (existing) {
    await db.prepare('DELETE FROM expenses WHERE id = ?').run(existing.id);
  }
}

async function getOne(id, uid) {
  return await getDb().prepare(`${SELECT} WHERE ia.id = $id AND ia.user_id = $uid`).get({ id, uid });
}

async function create(req, res) {
  const uid = req.ownerId;
  const data = validate(req.body, rules);
  const { farm, crop } = await resolveFarmAndCrop(uid, data.farm_id, data.crop_id);
  checkDate(data, crop);
  const id = await transaction(async (db) => {
    const inputId = await upsertInput(db, uid, data.input_name, data.category);
    const r = await db.prepare(`INSERT INTO input_applications (user_id, input_id, farm_id, crop_id, quantity, unit, application_date, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(uid, inputId, farm.id, crop ? crop.id : null, data.quantity, data.unit, data.application_date, data.notes, req.user.id);
    await syncExpense(db, uid, r.lastInsertRowid, data, farm.id, crop ? crop.id : null, req.user.id);
    return r.lastInsertRowid;
  });
  ok(res, await getOne(id, uid), 201);
}

async function update(req, res) {
  const uid = req.ownerId;
  const app = await requireOwned('input_applications', req.params.id, uid);
  const data = validate(req.body, rules);
  const { farm, crop } = await resolveFarmAndCrop(uid, data.farm_id, data.crop_id);
  checkDate(data, crop);
  await transaction(async (db) => {
    const inputId = await upsertInput(db, uid, data.input_name, data.category);
    await db.prepare(`UPDATE input_applications SET input_id = ?, farm_id = ?, crop_id = ?, quantity = ?, unit = ?, application_date = ?,
      notes = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`).run(inputId, farm.id, crop ? crop.id : null,
      data.quantity, data.unit, data.application_date, data.notes, app.id, uid);
    await syncExpense(db, uid, app.id, data, farm.id, crop ? crop.id : null, req.user.id);
  });
  ok(res, await getOne(app.id, uid));
}

async function remove(req, res) {
  const app = await requireOwned('input_applications', req.params.id, req.ownerId);
  // The linked expense (if any) is deleted by ON DELETE CASCADE.
  await getDb().prepare('DELETE FROM input_applications WHERE id = ? AND user_id = ?').run(app.id, req.ownerId);
  ok(res, { deleted: true });
}

module.exports = { list, summary, catalog, create, update, remove, queryApplications };
