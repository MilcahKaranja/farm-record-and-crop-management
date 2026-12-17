'use strict';
const { getDb } = require('../database/db');
const { validate, today, isValidDate } = require('../utils/validate');
const { ok } = require('../utils/respond');
const { badRequest } = require('../utils/httpError');
const { ACTIVITY_CATEGORIES } = require('../utils/constants');
const { requireOwned, resolveFarmAndCrop } = require('../services/ownership');

const rules = {
  farm_id: { type: 'id', label: 'Farm' },
  crop_id: { type: 'id', label: 'Crop' },
  title: { type: 'string', label: 'Activity', required: true, maxLength: 120 },
  category: { type: 'enum', label: 'Activity type', values: ACTIVITY_CATEGORIES, required: true },
  scheduled_date: { type: 'date', label: 'Date', required: true },
  notes: { type: 'string', label: 'Notes', maxLength: 1000 },
};

const SELECT = `SELECT a.*, f.name AS farm_name, c.name AS crop_name, rb.full_name AS recorded_by_name, rb.role AS recorded_by_role,
  CASE WHEN a.status = 'pending' AND a.scheduled_date < $today THEN 1 ELSE 0 END AS is_overdue
  FROM activities a JOIN farms f ON f.id = a.farm_id LEFT JOIN crops c ON c.id = a.crop_id LEFT JOIN users rb ON rb.id = a.created_by`;

async function list(req, res) {
  const { from, to, status, farm_id, crop_id, category } = req.query;
  const where = ['a.user_id = $uid'];
  const p = { uid: req.ownerId, today: today() };
  if (from && isValidDate(from)) { where.push('a.scheduled_date >= $from'); p.from = from; }
  if (to && isValidDate(to)) { where.push('a.scheduled_date <= $to'); p.to = to; }
  if (status === 'pending' || status === 'completed') { where.push('a.status = $status'); p.status = status; }
  if (status === 'overdue') where.push("a.status = 'pending' AND a.scheduled_date < $today");
  if (status === 'upcoming') where.push("a.status = 'pending' AND a.scheduled_date >= $today");
  if (Number(farm_id)) { where.push('a.farm_id = $farm'); p.farm = Number(farm_id); }
  if (Number(crop_id)) { where.push('a.crop_id = $crop'); p.crop = Number(crop_id); }
  if (ACTIVITY_CATEGORIES.includes(category)) { where.push('a.category = $cat'); p.cat = category; }
  const order = status === 'completed' ? 'a.scheduled_date DESC' : 'a.status DESC, a.scheduled_date ASC';
  ok(res, await getDb().prepare(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY ${order}, a.id`).all(p));
}

/** Calendar feed: activities plus crop planting and expected harvest dates within a date range. */
async function calendar(req, res) {
  const { from, to } = req.query;
  if (!isValidDate(from || '') || !isValidDate(to || '') || to < from) throw badRequest('Provide a valid from/to date range.');
  const uid = req.ownerId;
  const db = getDb();
  const activities = await db.prepare(`${SELECT} WHERE a.user_id = $uid AND a.scheduled_date BETWEEN $from AND $to ORDER BY a.scheduled_date`)
    .all({ uid, from, to, today: today() });
  const crops = await db.prepare(`SELECT c.id, c.name, c.status, c.planting_date, c.expected_harvest_date, f.name AS farm_name
    FROM crops c JOIN farms f ON f.id = c.farm_id WHERE c.user_id = $uid AND (
      c.planting_date BETWEEN $from AND $to OR c.expected_harvest_date BETWEEN $from AND $to)`).all({ uid, from, to });
  const events = [
    ...activities.map((a) => ({ date: a.scheduled_date, type: 'activity', id: a.id, title: a.title, category: a.category,
      status: a.status, is_overdue: a.is_overdue, farm_name: a.farm_name, crop_name: a.crop_name })),
    ...crops.flatMap((c) => [
      c.planting_date >= from && c.planting_date <= to
        ? { date: c.planting_date, type: 'planting', id: c.id, title: `Plant ${c.name}`, farm_name: c.farm_name, crop_status: c.status } : null,
      c.expected_harvest_date && c.expected_harvest_date >= from && c.expected_harvest_date <= to && !['harvested', 'failed'].includes(c.status)
        ? { date: c.expected_harvest_date, type: 'harvest', id: c.id, title: `Harvest ${c.name}`, farm_name: c.farm_name, crop_status: c.status } : null,
    ].filter(Boolean)),
  ].sort((a, b) => a.date.localeCompare(b.date));
  ok(res, events);
}

async function create(req, res) {
  const uid = req.ownerId;
  const data = validate(req.body, rules);
  const { farm, crop } = await resolveFarmAndCrop(uid, data.farm_id, data.crop_id);
  const r = await getDb().prepare(`INSERT INTO activities (user_id, farm_id, crop_id, title, category, scheduled_date, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(uid, farm.id, crop ? crop.id : null, data.title, data.category, data.scheduled_date, data.notes, req.user.id);
  ok(res, await requireOwned('activities', r.lastInsertRowid, uid), 201);
}

async function update(req, res) {
  const uid = req.ownerId;
  const act = await requireOwned('activities', req.params.id, uid);
  const data = validate(req.body, rules);
  const { farm, crop } = await resolveFarmAndCrop(uid, data.farm_id, data.crop_id);
  await getDb().prepare(`UPDATE activities SET farm_id = ?, crop_id = ?, title = ?, category = ?, scheduled_date = ?, notes = ?,
    updated_at = datetime('now') WHERE id = ? AND user_id = ?`).run(farm.id, crop ? crop.id : null, data.title, data.category,
    data.scheduled_date, data.notes, act.id, uid);
  ok(res, await requireOwned('activities', act.id, uid));
}

/** Mark an activity done (or undo). */
async function setStatus(req, res) {
  const uid = req.ownerId;
  const act = await requireOwned('activities', req.params.id, uid);
  const data = validate(req.body, {
    status: { type: 'enum', label: 'Status', values: ['pending', 'completed'], required: true },
    completed_date: { type: 'date', label: 'Completed date', pastOrToday: true },
  });
  const completed = data.status === 'completed' ? (data.completed_date || today()) : null;
  await getDb().prepare(`UPDATE activities SET status = ?, completed_date = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`)
    .run(data.status, completed, act.id, uid);
  ok(res, await requireOwned('activities', act.id, uid));
}

async function remove(req, res) {
  const act = await requireOwned('activities', req.params.id, req.ownerId);
  await getDb().prepare('DELETE FROM activities WHERE id = ? AND user_id = ?').run(act.id, req.ownerId);
  ok(res, { deleted: true });
}

module.exports = { list, calendar, create, update, setStatus, remove };
