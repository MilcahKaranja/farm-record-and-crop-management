'use strict';
/**
 * Production cost analysis.
 *
 * Total production cost of a crop = sum of all expenses linked to that crop
 *   (this already includes input purchases, because an input record with a cost
 *    owns exactly one linked expense - inputs are never counted twice).
 * Total harvest = sum of harvest records for the crop, normalised to kilograms.
 * Expenses recorded against a farm without a crop are "general farm costs": they
 * appear in farm totals but are not split across crops.
 */
const { getDb } = require('../database/db');
const { toAcres, productionMetrics, round } = require('./calculations');

async function cropMetrics(userId, filters = {}) {
  const where = ['c.user_id = $uid'];
  const params = { uid: userId };
  const sub = { e: '', h: '' };

  if (filters.farm_id) { where.push('c.farm_id = $farm'); params.farm = Number(filters.farm_id); }
  if (filters.crop_id) { where.push('c.id = $crop'); params.crop = Number(filters.crop_id); }
  if (filters.season_id) { where.push('c.season_id = $season'); params.season = Number(filters.season_id); }
  if (filters.status) { where.push('c.status = $status'); params.status = filters.status; }
  if (filters.from) { sub.e += ' AND e.expense_date >= $from'; sub.h += ' AND h.harvest_date >= $from'; params.from = filters.from; }
  if (filters.to) { sub.e += ' AND e.expense_date <= $to'; sub.h += ' AND h.harvest_date <= $to'; params.to = filters.to; }

  const rows = await getDb().prepare(`
    SELECT c.*, f.name AS farm_name, s.name AS season_name,
      (SELECT COALESCE(SUM(e.amount), 0) FROM expenses e WHERE e.crop_id = c.id ${sub.e}) AS total_cost,
      (SELECT COALESCE(SUM(h.quantity_kg), 0) FROM harvests h WHERE h.crop_id = c.id ${sub.h}) AS total_kg,
      (SELECT COUNT(*) FROM harvests h WHERE h.crop_id = c.id ${sub.h}) AS harvest_count
    FROM crops c
    JOIN farms f ON f.id = c.farm_id
    LEFT JOIN seasons s ON s.id = c.season_id
    WHERE ${where.join(' AND ')}
    ORDER BY COALESCE(c.planting_date, c.created_at) DESC, c.id DESC`).all(params);

  return rows.map((c) => {
    const metrics = productionMetrics({ totalCost: c.total_cost, totalKg: c.total_kg, areaAcres: toAcres(c.area, c.area_unit) });
    // With no harvest recorded yet, "harvest per acre" is unknown rather than zero.
    if (c.harvest_count === 0) metrics.harvest_kg_per_acre = null;
    return { ...c, ...metrics };
  });
}

/** Totals for a group of crops. Cost per kg is only meaningful per crop, so it is not averaged here. */
function summarise(crops) {
  const totalCost = crops.reduce((s, c) => s + c.total_cost, 0);
  const totalKg = crops.reduce((s, c) => s + c.total_harvest_kg, 0);
  const acres = crops.reduce((s, c) => s + c.area_acres, 0);
  return { crop_count: crops.length, total_cost: round(totalCost), total_harvest_kg: round(totalKg, 3), area_acres: round(acres, 3) };
}

module.exports = { cropMetrics, summarise };
