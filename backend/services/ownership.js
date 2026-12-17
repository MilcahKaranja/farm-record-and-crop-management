'use strict';
/**
 * Authorization helpers. Every lookup is scoped by user_id so one farmer can never
 * read or change another farmer's records (a foreign id simply returns 404).
 */
const { getDb } = require('../database/db');
const { notFound, badRequest } = require('../utils/httpError');

const TABLES = {
  farms: 'Farm', crops: 'Crop', seasons: 'Season', activities: 'Activity',
  input_applications: 'Input record', expenses: 'Expense', harvests: 'Harvest record',
};

async function findOwned(table, id, userId) {
  if (!TABLES[table]) throw new Error(`Unknown table ${table}`);
  return await getDb().prepare(`SELECT * FROM ${table} WHERE id = ? AND user_id = ?`).get(Number(id), userId);
}

async function requireOwned(table, id, userId) {
  const row = await findOwned(table, id, userId);
  if (!row) throw notFound(TABLES[table]);
  return row;
}

/** Used when a body references another record (e.g. crop_id) - returns 400 with a field error. */
async function requireOwnedRef(table, id, userId, field) {
  const row = await findOwned(table, id, userId);
  if (!row) throw badRequest('Please correct the highlighted fields.', { [field]: `Select a valid ${TABLES[table].toLowerCase()}.` });
  return row;
}

/**
 * Resolve farm and crop for a record. If a crop is given, its farm is used
 * (and must match any farm the client sent).
 */
async function resolveFarmAndCrop(userId, farmId, cropId, { cropRequired = false } = {}) {
  let crop = null;
  if (cropId) crop = await requireOwnedRef('crops', cropId, userId, 'crop_id');
  else if (cropRequired) throw badRequest('Please correct the highlighted fields.', { crop_id: 'Crop is required.' });

  if (crop) {
    if (farmId && Number(farmId) !== crop.farm_id) {
      throw badRequest('Please correct the highlighted fields.', { crop_id: 'This crop belongs to a different farm.' });
    }
    return { farm: await requireOwned('farms', crop.farm_id, userId), crop };
  }
  if (!farmId) throw badRequest('Please correct the highlighted fields.', { farm_id: 'Farm is required.' });
  return { farm: await requireOwnedRef('farms', farmId, userId, 'farm_id'), crop: null };
}

module.exports = { findOwned, requireOwned, requireOwnedRef, resolveFarmAndCrop };
