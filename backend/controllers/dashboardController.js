'use strict';
/** Dashboard: every figure here is computed from one farmer's saved records (req.ownerId). */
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

function lastTwelveMonths(todayIso) {
  const [y, m] = todayIso.split('-').map(Number);
  const months = [];
  for (let i = 11; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    months.push(d.toISOString().slice(0, 7));
  }
  return months;
}

async function summary(req, res) {
  const uid = req.ownerId;
  const db = getDb();
  const t = today();
  const in14 = addDays(t, 14);
  const in30 = addDays(t, 30);
  const p = { uid, t, in14, in30, year: t.slice(0, 4) };

  const cards = await db.prepare(`SELECT
    (SELECT COUNT(*) FROM farms WHERE user_id = $uid) AS total_farms,
    (SELECT COUNT(*) FROM crops WHERE user_id = $uid AND status IN ('planted','growing','ready')) AS active_crops,
    (SELECT COUNT(*) FROM crops WHERE user_id = $uid) AS total_crops,
    (SELECT COALESCE(SUM(amount),0) FROM expenses WHERE user_id = $uid) AS total_expenses,
    (SELECT COALESCE(SUM(amount),0) FROM expenses WHERE user_id = $uid AND substr(expense_date,1,4) = $year) AS expenses_this_year,
    (SELECT COALESCE(SUM(quantity_kg),0) FROM harvests WHERE user_id = $uid) AS total_harvest_kg,
    (SELECT COUNT(*) FROM activities WHERE user_id = $uid AND status = 'pending' AND scheduled_date BETWEEN $t AND $in14) AS upcoming_activities,
    (SELECT COUNT(*) FROM activities WHERE user_id = $uid AND status = 'pending' AND scheduled_date < $t) AS overdue_activities`).get(p);

  const upcomingActivities = await db.prepare(`SELECT a.id, a.title, a.category, a.scheduled_date, f.name AS farm_name, c.name AS crop_name,
      CASE WHEN a.scheduled_date < $t THEN 1 ELSE 0 END AS is_overdue
    FROM activities a JOIN farms f ON f.id = a.farm_id LEFT JOIN crops c ON c.id = a.crop_id
    WHERE a.user_id = $uid AND a.status = 'pending' AND a.scheduled_date <= $in14
    ORDER BY a.scheduled_date ASC LIMIT 8`).all(p);

  const upcomingCropDates = await db.prepare(`
    SELECT c.id, c.name, f.name AS farm_name, 'harvest' AS kind, c.expected_harvest_date AS date FROM crops c JOIN farms f ON f.id = c.farm_id
      WHERE c.user_id = $uid AND c.status IN ('planted','growing','ready') AND c.expected_harvest_date BETWEEN $t AND $in30
    UNION ALL
    SELECT c.id, c.name, f.name, 'planting', c.planting_date FROM crops c JOIN farms f ON f.id = c.farm_id
      WHERE c.user_id = $uid AND c.status = 'planned' AND c.planting_date BETWEEN $t AND $in30
    ORDER BY date LIMIT 8`).all(p);

  const recent = await db.prepare(`SELECT * FROM (
      SELECT 'expense' AS kind, e.id, e.description AS title, e.amount AS value, e.expense_date AS date, e.created_at, f.name AS farm_name,
        CASE WHEN e.created_by <> $uid THEN (SELECT u.full_name FROM users u WHERE u.id = e.created_by) END AS by_name
        FROM expenses e JOIN farms f ON f.id = e.farm_id WHERE e.user_id = $uid
      UNION ALL
      SELECT 'harvest', h.id, c.name, h.quantity_kg, h.harvest_date, h.created_at, f.name, CASE WHEN h.created_by <> $uid THEN (SELECT u.full_name FROM users u WHERE u.id = h.created_by) END
        FROM harvests h JOIN crops c ON c.id = h.crop_id JOIN farms f ON f.id = h.farm_id WHERE h.user_id = $uid
      UNION ALL
      SELECT 'input', ia.id, i.name, ia.quantity || ' ' || ia.unit, ia.application_date, ia.created_at, f.name, CASE WHEN ia.created_by <> $uid THEN (SELECT u.full_name FROM users u WHERE u.id = ia.created_by) END
        FROM input_applications ia JOIN inputs i ON i.id = ia.input_id JOIN farms f ON f.id = ia.farm_id WHERE ia.user_id = $uid
      UNION ALL
      SELECT 'activity', a.id, a.title, NULL, a.completed_date, a.updated_at, f.name, NULL
        FROM activities a JOIN farms f ON f.id = a.farm_id WHERE a.user_id = $uid AND a.status = 'completed'
      UNION ALL
      SELECT 'crop', c.id, c.name, c.status, COALESCE(c.planting_date, date(c.created_at)), c.created_at, f.name, NULL
        FROM crops c JOIN farms f ON f.id = c.farm_id WHERE c.user_id = $uid
    ) AS recent ORDER BY created_at DESC, date DESC LIMIT 8`).all(p);

  // Reminders that need the farmer's attention.
  const notifications = [];
  if (req.access === 'owner') {
    const unread = (await db.prepare('SELECT COUNT(*) AS n FROM advice WHERE farmer_id = ? AND is_read = 0').get(uid)).n;
    if (Number(unread) > 0) {
      notifications.push({ level: 'success', text: `You have ${unread} new piece${Number(unread) === 1 ? '' : 's'} of advice from your extension officer.`, link: '#/advice' });
    }
  }
  if (cards.overdue_activities > 0) {
    notifications.push({ level: 'danger', text: `${cards.overdue_activities} farm ${cards.overdue_activities === 1 ? 'activity is' : 'activities are'} overdue.`, link: '#/activities?status=overdue' });
  }
  for (const c of await db.prepare(`SELECT c.id, c.name, f.name AS farm_name, c.expected_harvest_date FROM crops c JOIN farms f ON f.id = c.farm_id
      WHERE c.user_id = $uid AND c.status IN ('planted','growing','ready') AND c.expected_harvest_date < $t ORDER BY c.expected_harvest_date LIMIT 5`).all(p)) {
    notifications.push({ level: 'warning', text: `${c.name} on ${c.farm_name} passed its expected harvest date (${c.expected_harvest_date}). Check the crop and update its status.`, link: `#/crops/${c.id}` });
  }
  for (const c of await db.prepare(`SELECT c.id, c.name, f.name AS farm_name, c.planting_date FROM crops c JOIN farms f ON f.id = c.farm_id
      WHERE c.user_id = $uid AND c.status = 'planned' AND c.planting_date < $t LIMIT 5`).all(p)) {
    notifications.push({ level: 'info', text: `${c.name} on ${c.farm_name} was planned for planting on ${c.planting_date}. Was it planted?`, link: `#/crops/${c.id}` });
  }

  const months = lastTwelveMonths(t);
  const monthRows = await db.prepare(`SELECT substr(expense_date,1,7) AS month, SUM(amount) AS total FROM expenses
    WHERE user_id = $uid AND expense_date >= $start GROUP BY month`).all({ uid, start: `${months[0]}-01` });
  const monthMap = Object.fromEntries(monthRows.map((r) => [r.month, r.total]));

  const crops = await production.cropMetrics(uid);
  const harvestByCrop = await db.prepare(`SELECT c.name AS label, SUM(h.quantity_kg) AS value FROM harvests h JOIN crops c ON c.id = h.crop_id
    WHERE h.user_id = $uid GROUP BY lower(c.name) ORDER BY value DESC LIMIT 8`).all(p);
  const costByCrop = await db.prepare(`SELECT c.name AS label, SUM(e.amount) AS value FROM expenses e JOIN crops c ON c.id = e.crop_id
    WHERE e.user_id = $uid GROUP BY lower(c.name) ORDER BY value DESC LIMIT 8`).all(p);
  const distribution = {};
  for (const c of crops.filter((x) => x.status !== 'failed' && x.status !== 'harvested')) {
    distribution[c.name] = (distribution[c.name] || 0) + c.area_acres;
  }
  const expenseByCategory = await db.prepare(`SELECT category AS label, SUM(amount) AS value FROM expenses WHERE user_id = $uid
    GROUP BY category ORDER BY value DESC`).all(p);

  ok(res, {
    cards,
    upcomingActivities,
    upcomingCropDates,
    recent,
    notifications,
    charts: {
      monthlyExpenses: months.map((m) => ({ label: m, value: round(monthMap[m] || 0) })),
      harvestByCrop,
      costByCrop,
      cropDistribution: Object.entries(distribution).map(([label, value]) => ({ label, value: round(value, 2) })).sort((a, b) => b.value - a.value),
      expenseByCategory,
    },
    cropPerformance: crops.filter((c) => c.total_cost > 0 || c.total_harvest_kg > 0).slice(0, 6),
  });
}

module.exports = { summary };
