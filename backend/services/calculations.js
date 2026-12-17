'use strict';
/**
 * Pure calculation helpers: unit conversion and production cost metrics.
 * Kept free of database access so they can be unit tested directly.
 */

const KG_PER_UNIT = { kg: 1, tonnes: 1000, bags_90kg: 90 };
const ACRES_PER_HECTARE = 2.47105;

function toKg(quantity, unit) {
  const factor = KG_PER_UNIT[unit];
  if (factor === undefined) throw new Error(`Unsupported harvest unit: ${unit}`);
  return round(quantity * factor, 3);
}

function toAcres(area, unit) {
  if (unit === 'acres') return area;
  if (unit === 'hectares') return area * ACRES_PER_HECTARE;
  throw new Error(`Unsupported area unit: ${unit}`);
}

function round(value, dp = 2) {
  const f = 10 ** dp;
  return Math.round((value + Number.EPSILON) * f) / f;
}

/** Divide safely: returns null instead of Infinity/NaN when the divisor is missing or zero. */
function safeDivide(a, b, dp = 2) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= 0) return null;
  return round(a / b, dp);
}

/**
 * Production metrics for one crop (or any group of records).
 * @param {{ totalCost:number, totalKg:number, areaAcres:number }} p
 */
function productionMetrics({ totalCost = 0, totalKg = 0, areaAcres = 0 }) {
  return {
    total_cost: round(totalCost || 0),
    total_harvest_kg: round(totalKg || 0, 3),
    area_acres: round(areaAcres || 0, 3),
    cost_per_kg: safeDivide(totalCost, totalKg),
    cost_per_acre: safeDivide(totalCost, areaAcres),
    harvest_kg_per_acre: safeDivide(totalKg, areaAcres),
  };
}

module.exports = { toKg, toAcres, round, safeDivide, productionMetrics, KG_PER_UNIT, ACRES_PER_HECTARE };
