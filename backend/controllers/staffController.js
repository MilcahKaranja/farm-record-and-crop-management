'use strict';
/**
 * Dashboards for staff accounts. Both cover every farmer who has shared records with the
 * signed-in user (farm_access), but each role sees what it needs:
 *  - Farm supervisor: day-to-day work - tasks due and overdue, harvests coming up, records they entered.
 *  - Extension officer: advisory view - crop performance across farmers, crops needing attention, advice sent.
 */
const { getDb } = require('../database/db');
const { today } = require('../utils/validate');
const { ok } = require('../utils/respond');
const production = require('../services/productionService');
const { round } = require('../services/calculations');

function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Farmers who shared with this staff member, with headline figures for each. */
async function sharedFarmers(sid, p) {
  return await getDb().prepare(`SELECT u.id, u.full_name, u.location, u.phone,
      (SELECT COUNT(*) FROM farms f WHERE f.user_id = u.id) AS farm_count,
      (SELECT COUNT(*) FROM crops c WHERE c.user_id = u.id AND c.status IN ('planted','growing','ready')) AS active_crops,
      (SELECT COUNT(*) FROM activities a WHERE a.user_id = u.id AND a.status = 'pending' AND a.scheduled_date < $t) AS overdue,
      (SELECT COUNT(*) FROM activities a WHERE a.user_id = u.id AND a.status = 'pending' AND a.scheduled_date BETWEEN $t AND $in7) AS due_week,
      (SELECT COALESCE(SUM(e.amount), 0) FROM expenses e WHERE e.user_id = u.id) AS total_cost,
      (SELECT COALESCE(SUM(h.quantity_kg), 0) FROM harvests h WHERE h.user_id = u.id) AS total_kg,
      (SELECT COUNT(*) FROM advice ad WHERE ad.farmer_id = u.id AND ad.officer_id = $sid) AS advice_sent
    FROM farm_access fa JOIN users u ON u.id = fa.farmer_id
    WHERE fa.staff_id = $sid AND u.role = 'farmer' ORDER BY u.full_name`).all({ ...p, sid });
}

async function supervisorView(sid, p, farmers) {
  const db = getDb();
  const tasks = await db.prepare(`SELECT a.id, a.title, a.category, a.scheduled_date, a.user_id AS farmer_id, u.full_name AS farmer_name,
      f.name AS farm_name, c.name AS crop_name, CASE WHEN a.scheduled_date < $t THEN 1 ELSE 0 END AS is_overdue
    FROM activities a JOIN farm_access fa ON fa.farmer_id = a.user_id AND fa.staff_id = $sid
      JOIN users u ON u.id = a.user_id JOIN farms f ON f.id = a.farm_id LEFT JOIN crops c ON c.id = a.crop_id
    WHERE a.status = 'pending' AND a.scheduled_date <= $in14
    ORDER BY a.scheduled_date ASC, a.id ASC LIMIT 25`).all({ ...p, sid });

  const harvestsDue = await db.prepare(`SELECT c.id, c.name, c.variety, c.expected_harvest_date, c.status, c.user_id AS farmer_id,
      u.full_name AS farmer_name, f.name AS farm_name
    FROM crops c JOIN farm_access fa ON fa.farmer_id = c.user_id AND fa.staff_id = $sid
      JOIN users u ON u.id = c.user_id JOIN farms f ON f.id = c.farm_id
    WHERE c.status IN ('planted','growing','ready') AND c.expected_harvest_date <= $in30
    ORDER BY c.expected_harvest_date ASC LIMIT 10`).all({ ...p, sid });

  // Records this supervisor entered, only for farmers who still share with them.
  const myRecords = await db.prepare(`SELECT * FROM (
      SELECT 'expense' AS kind, e.id, e.description AS title, e.amount AS value, e.expense_date AS date, e.created_at, e.user_id AS farmer_id
        FROM expenses e WHERE e.created_by = $sid AND e.input_application_id IS NULL
      UNION ALL
      SELECT 'harvest', h.id, c.name, h.quantity_kg, h.harvest_date, h.created_at, h.user_id
        FROM harvests h JOIN crops c ON c.id = h.crop_id WHERE h.created_by = $sid
      UNION ALL
      SELECT 'input', ia.id, i.name, NULL, ia.application_date, ia.created_at, ia.user_id
        FROM input_applications ia JOIN inputs i ON i.id = ia.input_id WHERE ia.created_by = $sid
      UNION ALL
      SELECT 'activity', a.id, a.title, NULL, a.scheduled_date, a.created_at, a.user_id
        FROM activities a WHERE a.created_by = $sid
    ) AS mine JOIN farm_access fa ON fa.farmer_id = mine.farmer_id AND fa.staff_id = $sid
    JOIN users u ON u.id = mine.farmer_id
    ORDER BY mine.created_at DESC LIMIT 8`).all({ ...p, sid });
  const names = Object.fromEntries(farmers.map((f) => [f.id, f.full_name]));
  for (const r of myRecords) r.farmer_name = names[r.farmer_id];

  const records30 = (await db.prepare(`SELECT
      (SELECT COUNT(*) FROM expenses WHERE created_by = $sid AND input_application_id IS NULL AND created_at >= $since)
    + (SELECT COUNT(*) FROM harvests WHERE created_by = $sid AND created_at >= $since)
    + (SELECT COUNT(*) FROM input_applications WHERE created_by = $sid AND created_at >= $since)
    + (SELECT COUNT(*) FROM activities WHERE created_by = $sid AND created_at >= $since) AS n`).get({ sid, since: `${addDays(p.t, -30)} 00:00:00` })).n;

  return {
    cards: {
      farmers: farmers.length,
      overdue: farmers.reduce((s, f) => s + Number(f.overdue), 0),
      due_week: farmers.reduce((s, f) => s + Number(f.due_week), 0),
      harvests_due: harvestsDue.length,
      records_30_days: Number(records30),
    },
    tasks,
    harvestsDue,
    myRecords,
  };
}

async function officerView(sid, p, farmers) {
  const db = getDb();
  const crops = [];
  for (const f of farmers) {
    for (const c of await production.cropMetrics(f.id)) crops.push({ ...c, farmer_id: f.id, farmer_name: f.full_name });
  }
  const pick = (c) => ({
    id: c.id, name: c.name, variety: c.variety, status: c.status, farmer_id: c.farmer_id, farmer_name: c.farmer_name,
    farm_name: c.farm_name, area_acres: c.area_acres, total_cost: c.total_cost, total_harvest_kg: c.total_harvest_kg,
    cost_per_kg: c.cost_per_kg, harvest_kg_per_acre: c.harvest_kg_per_acre, expected_harvest_date: c.expected_harvest_date,
  });

  // Average harvest per acre by crop name, across every farmer (only crops with harvests).
  const byName = {};
  for (const c of crops.filter((x) => x.total_harvest_kg > 0 && x.area_acres > 0)) {
    const key = c.name.trim().toLowerCase();
    byName[key] = byName[key] || { label: c.name, kg: 0, acres: 0, farmers: new Set() };
    byName[key].kg += c.total_harvest_kg;
    byName[key].acres += c.area_acres;
    byName[key].farmers.add(c.farmer_id);
  }
  const yieldByCrop = Object.values(byName)
    .map((g) => ({ label: g.label, value: round(g.kg / g.acres, 1), farmers: g.farmers.size }))
    .sort((a, b) => b.value - a.value).slice(0, 8);

  const attention = [
    ...crops.filter((c) => c.status === 'failed').map((c) => ({ ...pick(c), reason: 'Crop failed' })),
    ...crops.filter((c) => ['planted', 'growing', 'ready'].includes(c.status) && c.expected_harvest_date && c.expected_harvest_date < p.t)
      .map((c) => ({ ...pick(c), reason: `Past expected harvest date (${c.expected_harvest_date})` })),
  ].slice(0, 10);

  const recentAdvice = await db.prepare(`SELECT ad.id, ad.title, ad.is_read, ad.created_at, ad.farmer_id, u.full_name AS farmer_name, c.name AS crop_name
    FROM advice ad JOIN farm_access fa ON fa.farmer_id = ad.farmer_id AND fa.staff_id = $sid
      JOIN users u ON u.id = ad.farmer_id LEFT JOIN crops c ON c.id = ad.crop_id
    WHERE ad.officer_id = $sid ORDER BY ad.created_at DESC, ad.id DESC LIMIT 6`).all({ sid });
  const adviceTotals = await db.prepare(`SELECT COUNT(*) AS sent, COALESCE(SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END), 0) AS unread
    FROM advice WHERE officer_id = ?`).get(sid);

  const active = crops.filter((c) => ['planted', 'growing', 'ready'].includes(c.status));
  return {
    cards: {
      farmers: farmers.length,
      active_crops: active.length,
      acres_in_crops: round(active.reduce((s, c) => s + c.area_acres, 0), 2),
      needs_attention: attention.length,
      advice_sent: Number(adviceTotals.sent),
      advice_unread: Number(adviceTotals.unread),
    },
    performance: crops.filter((c) => c.total_harvest_kg > 0).map(pick)
      .sort((a, b) => (a.cost_per_kg ?? Infinity) - (b.cost_per_kg ?? Infinity)).slice(0, 12),
    yieldByCrop,
    attention,
    recentAdvice,
  };
}

async function dashboard(req, res) {
  const t = today();
  const p = { t, in7: addDays(t, 7), in14: addDays(t, 14), in30: addDays(t, 30) };
  const farmers = await sharedFarmers(req.user.id, p);
  const view = req.user.role === 'supervisor'
    ? await supervisorView(req.user.id, p, farmers)
    : await officerView(req.user.id, p, farmers);
  ok(res, { role: req.user.role, farmers, ...view });
}

module.exports = { dashboard };
