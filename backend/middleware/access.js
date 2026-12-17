'use strict';
/**
 * Role-based access to farm records.
 *
 *  - A farmer works on their own records (access level "owner").
 *  - A farm supervisor or an extension officer works on the records of a farmer who has shared them
 *    (a row in farm_access). The farmer is chosen with the X-Farmer-Id header, or ?farmer_id= for
 *    links such as CSV downloads. Supervisors get the "supervisor" level, extension officers "officer".
 *
 * Controllers then scope every query by req.ownerId (the farmer whose records are used) and keep
 * req.user for the person who is signed in.
 */
const { getDb } = require('../database/db');
const { HttpError } = require('../utils/httpError');

const STAFF_ROLES = ['supervisor', 'extension_officer'];
const LEVEL_BY_ROLE = { farmer: 'owner', supervisor: 'supervisor', extension_officer: 'officer' };

const DENIED = {
  officer: 'Extension officers can view farm records and give advice, but cannot change records.',
  supervisor: 'Farm supervisors can record farm work, but cannot delete records or change farms, crops and seasons.',
  owner: 'Only extension officers can do this.',
};

/** Sets req.ownerId and req.access for every farm-record route. */
async function resolveWorkspace(req, _res, next) {
  const user = req.user;
  if (user.role === 'farmer') {
    req.ownerId = user.id;
    req.access = 'owner';
    return next();
  }
  const farmerId = Number(req.get('X-Farmer-Id') || req.query.farmer_id);
  if (!Number.isInteger(farmerId) || farmerId <= 0) {
    return next(new HttpError(400, 'Choose a farmer to work with first.'));
  }
  const grant = await getDb().prepare(`SELECT u.id FROM farm_access a JOIN users u ON u.id = a.farmer_id
    WHERE a.farmer_id = ? AND a.staff_id = ? AND u.role = 'farmer'`).get(farmerId, user.id);
  if (!grant) return next(new HttpError(403, 'This farmer has not shared their records with you.'));
  req.ownerId = farmerId;
  req.access = LEVEL_BY_ROLE[user.role];
  next();
}

/** Allows the route only for the given access levels (owner, supervisor, officer). */
function allow(...levels) {
  return (req, _res, next) => {
    if (levels.includes(req.access)) return next();
    next(new HttpError(403, DENIED[req.access] || 'You do not have permission to do this.'));
  };
}

/** Allows the route only for users with one of the given roles (used before a workspace is chosen). */
function requireRole(...roles) {
  return (req, _res, next) => {
    if (roles.includes(req.user.role)) return next();
    next(new HttpError(403, 'Your account type cannot use this feature.'));
  };
}

module.exports = { resolveWorkspace, allow, requireRole, STAFF_ROLES, LEVEL_BY_ROLE };
