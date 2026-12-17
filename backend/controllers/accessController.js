'use strict';
/**
 * Sharing: a farmer gives a farm supervisor or an extension officer access to their records,
 * and can take it away again. Staff see the list of farmers who shared with them and can leave.
 */
const { getDb } = require('../database/db');
const { validate } = require('../utils/validate');
const { ok } = require('../utils/respond');
const { HttpError, badRequest } = require('../utils/httpError');
const { STAFF_ROLES } = require('../middleware/access');

/** Farmer: the staff who can see my records. Staff: the farmers who shared with me. */
async function list(req, res) {
  const db = getDb();
  if (req.user.role === 'farmer') {
    return ok(res, await db.prepare(`SELECT a.id, a.created_at, u.id AS user_id, u.full_name, u.email, u.phone, u.location, u.role
      FROM farm_access a JOIN users u ON u.id = a.staff_id WHERE a.farmer_id = ? ORDER BY u.full_name`).all(req.user.id));
  }
  ok(res, await db.prepare(`SELECT a.id, a.created_at, u.id AS user_id, u.full_name, u.email, u.phone, u.location, u.role,
      (SELECT COUNT(*) FROM farms f WHERE f.user_id = u.id) AS farm_count
    FROM farm_access a JOIN users u ON u.id = a.farmer_id
    WHERE a.staff_id = ? AND u.role = 'farmer' ORDER BY u.full_name`).all(req.user.id));
}

/** Farmer shares their records with a supervisor or extension officer, found by email. */
async function grant(req, res) {
  const data = validate(req.body, { email: { type: 'email', label: 'Email', required: true, maxLength: 150 } });
  const db = getDb();
  const staff = await db.prepare('SELECT id, role FROM users WHERE email = ?').get(data.email);
  if (!staff || !STAFF_ROLES.includes(staff.role)) {
    throw badRequest('Please correct the highlighted fields.', { email: 'No farm supervisor or extension officer account uses this email.' });
  }
  const exists = await db.prepare('SELECT 1 FROM farm_access WHERE farmer_id = ? AND staff_id = ?').get(req.user.id, staff.id);
  if (exists) throw new HttpError(409, 'This person can already see your records.', { email: 'Already shared with this person.' });
  const r = await db.prepare('INSERT INTO farm_access (farmer_id, staff_id) VALUES (?, ?)').run(req.user.id, staff.id);
  ok(res, await db.prepare(`SELECT a.id, a.created_at, u.id AS user_id, u.full_name, u.email, u.phone, u.location, u.role
    FROM farm_access a JOIN users u ON u.id = a.staff_id WHERE a.id = ?`).get(r.lastInsertRowid), 201);
}

/** The farmer removes someone's access, or a staff member stops working with a farmer. */
async function revoke(req, res) {
  const r = await getDb().prepare('DELETE FROM farm_access WHERE id = ? AND (farmer_id = ? OR staff_id = ?)')
    .run(Number(req.params.id), req.user.id, req.user.id);
  if (!r.changes) throw new HttpError(404, 'Sharing record not found.');
  ok(res, { deleted: true });
}

module.exports = { list, grant, revoke };
