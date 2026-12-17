'use strict';
const { getDb } = require('../database/db');
const { validate, isValidDate } = require('../utils/validate');
const { ok } = require('../utils/respond');
const { HttpError } = require('../utils/httpError');
const { EXPENSE_CATEGORIES } = require('../utils/constants');
const { requireOwned, resolveFarmAndCrop } = require('../services/ownership');
const { round } = require('../services/calculations');

const rules = {
  farm_id: { type: 'id', label: 'Farm' },
  crop_id: { type: 'id', label: 'Crop' },
  category: { type: 'enum', label: 'Category', values: EXPENSE_CATEGORIES, required: true },
  description: { type: 'string', label: 'Description', required: true, maxLength: 200 },
  amount: { type: 'number', label: 'Amount', required: true, positive: true, max: 100000000 },
  expense_date: { type: 'date', label: 'Date', required: true, pastOrToday: true },
  payment_notes: { type: 'string', label: 'Payment notes', maxLength: 500 },
};

const SELECT = `SELECT e.*, f.name AS farm_name, c.name AS crop_name, rb.full_name AS recorded_by_name, rb.role AS recorded_by_role
  FROM expenses e JOIN farms f ON f.id = e.farm_id LEFT JOIN crops c ON c.id = e.crop_id LEFT JOIN users rb ON rb.id = e.created_by`;

function buildFilters(q, uid) {
  const where = ['e.user_id = $uid'];
  const p = { uid };
  if (Number(q.farm_id)) { where.push('e.farm_id = $farm'); p.farm = Number(q.farm_id); }
  if (q.crop_id === 'none') where.push('e.crop_id IS NULL');
  else if (Number(q.crop_id)) { where.push('e.crop_id = $crop'); p.crop = Number(q.crop_id); }
  if (Number(q.season_id)) { where.push('c.season_id = $season'); p.season = Number(q.season_id); }
  if (EXPENSE_CATEGORIES.includes(q.category)) { where.push('e.category = $cat'); p.cat = q.category; }
  if (q.from && isValidDate(q.from)) { where.push('e.expense_date >= $from'); p.from = q.from; }
  if (q.to && isValidDate(q.to)) { where.push('e.expense_date <= $to'); p.to = q.to; }
  return { where: where.join(' AND '), params: p };
}

async function queryExpenses(q, uid) {
  const { where, params } = buildFilters(q, uid);
  return await getDb().prepare(`${SELECT} WHERE ${where} ORDER BY e.expense_date DESC, e.id DESC`).all(params);
}

async function list(req, res) {
  const rows = await queryExpenses(req.query, req.ownerId);
  ok(res, { rows, total: round(rows.reduce((s, r) => s + r.amount, 0)) });
}

/** Totals by category, by farm and by crop for the same filters. */
async function summary(req, res) {
  const { where, params } = buildFilters(req.query, req.ownerId);
  const db = getDb();
  const base = `FROM expenses e JOIN farms f ON f.id = e.farm_id LEFT JOIN crops c ON c.id = e.crop_id WHERE ${where}`;
  ok(res, {
    total: (await db.prepare(`SELECT COALESCE(SUM(e.amount),0) AS t ${base}`).get(params)).t,
    byCategory: await db.prepare(`SELECT e.category, SUM(e.amount) AS total, COUNT(*) AS count ${base} GROUP BY e.category ORDER BY total DESC`).all(params),
    byFarm: await db.prepare(`SELECT f.id, f.name, SUM(e.amount) AS total, COUNT(*) AS count ${base} GROUP BY f.id ORDER BY total DESC`).all(params),
    byCrop: await db.prepare(`SELECT c.id, COALESCE(c.name || ' (' || f.name || ')', 'General farm costs - ' || f.name) AS name,
      SUM(e.amount) AS total, COUNT(*) AS count ${base} GROUP BY e.farm_id, e.crop_id ORDER BY total DESC`).all(params),
  });
}

async function getOne(id, uid) {
  return await getDb().prepare(`${SELECT} WHERE e.id = $id AND e.user_id = $uid`).get({ id, uid });
}

function assertNotLinked(expense) {
  if (expense.input_application_id) {
    throw new HttpError(409, 'This expense was created from an input record. Edit or delete it from Input Records so both stay in step.');
  }
}

async function create(req, res) {
  const uid = req.ownerId;
  const data = validate(req.body, rules);
  const { farm, crop } = await resolveFarmAndCrop(uid, data.farm_id, data.crop_id);
  const r = await getDb().prepare(`INSERT INTO expenses (user_id, farm_id, crop_id, category, description, amount, expense_date, payment_notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(uid, farm.id, crop ? crop.id : null, data.category, data.description, data.amount,
    data.expense_date, data.payment_notes, req.user.id);
  ok(res, await getOne(r.lastInsertRowid, uid), 201);
}

async function update(req, res) {
  const uid = req.ownerId;
  const exp = await requireOwned('expenses', req.params.id, uid);
  assertNotLinked(exp);
  const data = validate(req.body, rules);
  const { farm, crop } = await resolveFarmAndCrop(uid, data.farm_id, data.crop_id);
  await getDb().prepare(`UPDATE expenses SET farm_id = ?, crop_id = ?, category = ?, description = ?, amount = ?, expense_date = ?,
    payment_notes = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`).run(farm.id, crop ? crop.id : null, data.category,
    data.description, data.amount, data.expense_date, data.payment_notes, exp.id, uid);
  ok(res, await getOne(exp.id, uid));
}

async function remove(req, res) {
  const exp = await requireOwned('expenses', req.params.id, req.ownerId);
  assertNotLinked(exp);
  await getDb().prepare('DELETE FROM expenses WHERE id = ? AND user_id = ?').run(exp.id, req.ownerId);
  ok(res, { deleted: true });
}

module.exports = { list, summary, create, update, remove, queryExpenses };
