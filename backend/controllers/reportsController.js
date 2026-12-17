'use strict';
/**
 * Reports. Each report returns { title, columns, rows, summary, chart } built from saved records.
 * Add ?format=csv to download the same report as a CSV file.
 *
 * Common filters: farm_id, crop_id, season_id, from, to, category.
 */
const { getDb } = require('../database/db');
const { isValidDate, today } = require('../utils/validate');
const { badRequest } = require('../utils/httpError');
const { ok } = require('../utils/respond');
const { round } = require('../services/calculations');
const production = require('../services/productionService');
const { queryExpenses } = require('./expensesController');
const { queryHarvests } = require('./harvestsController');
const { queryApplications } = require('./inputsController');

const sum = (rows, key) => rows.reduce((s, r) => s + (Number(r[key]) || 0), 0);

function groupTotals(rows, labelKey, valueKey) {
  const map = new Map();
  for (const r of rows) map.set(r[labelKey] || 'Not set', (map.get(r[labelKey] || 'Not set') || 0) + (Number(r[valueKey]) || 0));
  return [...map.entries()].map(([label, value]) => ({ label, value: round(value, 2) })).sort((a, b) => b.value - a.value);
}

const REPORTS = {
  async expenses(q, uid) {
    const rows = await queryExpenses(q, uid);
    return {
      title: 'Expense Report',
      columns: [
        { key: 'expense_date', label: 'Date', type: 'date' }, { key: 'farm_name', label: 'Farm' },
        { key: 'crop_name', label: 'Crop' }, { key: 'category', label: 'Category', type: 'expense_category' },
        { key: 'description', label: 'Description' }, { key: 'amount', label: 'Amount (KES)', type: 'money' },
      ],
      rows,
      summary: [
        { label: 'Total spent', value: round(sum(rows, 'amount')), type: 'money' },
        { label: 'Number of expenses', value: rows.length, type: 'number' },
      ],
      chart: { title: 'Spending by category', type: 'bar', unit: 'KES', data: groupTotals(rows, 'category', 'amount'), labelType: 'expense_category' },
    };
  },

  async harvests(q, uid) {
    const rows = await queryHarvests(q, uid);
    return {
      title: 'Harvest Report',
      columns: [
        { key: 'harvest_date', label: 'Date', type: 'date' }, { key: 'farm_name', label: 'Farm' }, { key: 'crop_name', label: 'Crop' },
        { key: 'season_name', label: 'Season' }, { key: 'quantity', label: 'Quantity recorded', type: 'number' },
        { key: 'unit', label: 'Unit', type: 'harvest_unit' }, { key: 'quantity_kg', label: 'Quantity (kg)', type: 'kg' },
        { key: 'quality', label: 'Quality' }, { key: 'destination', label: 'Use / destination' },
      ],
      rows,
      summary: [
        { label: 'Total harvest', value: round(sum(rows, 'quantity_kg'), 3), type: 'kg' },
        { label: 'Harvest records', value: rows.length, type: 'number' },
      ],
      chart: { title: 'Harvest by crop (kg)', type: 'bar', unit: 'kg', data: groupTotals(rows, 'crop_name', 'quantity_kg') },
    };
  },

  async inputs(q, uid) {
    const rows = await queryApplications(q, uid);
    return {
      title: 'Input Application Report',
      columns: [
        { key: 'application_date', label: 'Date applied', type: 'date' }, { key: 'farm_name', label: 'Farm' },
        { key: 'crop_name', label: 'Crop' }, { key: 'input_name', label: 'Input' },
        { key: 'category', label: 'Type', type: 'input_category' }, { key: 'quantity', label: 'Quantity', type: 'number' },
        { key: 'unit', label: 'Unit', type: 'input_unit' }, { key: 'cost', label: 'Cost (KES)', type: 'money' },
      ],
      rows,
      summary: [
        { label: 'Applications recorded', value: rows.length, type: 'number' },
        { label: 'Cost of inputs', value: round(sum(rows, 'cost')), type: 'money' },
      ],
      chart: { title: 'Input cost by type', type: 'bar', unit: 'KES', data: groupTotals(rows, 'category', 'cost'), labelType: 'input_category' },
    };
  },

  async activities(q, uid) {
    const where = ['a.user_id = $uid'];
    const p = { uid, t: today() };
    if (Number(q.farm_id)) { where.push('a.farm_id = $farm'); p.farm = Number(q.farm_id); }
    if (Number(q.crop_id)) { where.push('a.crop_id = $crop'); p.crop = Number(q.crop_id); }
    if (Number(q.season_id)) { where.push('c.season_id = $season'); p.season = Number(q.season_id); }
    if (q.from) { where.push('a.scheduled_date >= $from'); p.from = q.from; }
    if (q.to) { where.push('a.scheduled_date <= $to'); p.to = q.to; }
    const rows = await getDb().prepare(`SELECT a.*, f.name AS farm_name, c.name AS crop_name,
        CASE WHEN a.status = 'completed' THEN 'Done' WHEN a.scheduled_date < $t THEN 'Overdue' ELSE 'Upcoming' END AS state
      FROM activities a JOIN farms f ON f.id = a.farm_id LEFT JOIN crops c ON c.id = a.crop_id
      WHERE ${where.join(' AND ')} ORDER BY a.scheduled_date DESC`).all(p);
    return {
      title: 'Farm Activity Report',
      columns: [
        { key: 'scheduled_date', label: 'Date', type: 'date' }, { key: 'farm_name', label: 'Farm' }, { key: 'crop_name', label: 'Crop' },
        { key: 'title', label: 'Activity' }, { key: 'category', label: 'Type', type: 'activity_category' },
        { key: 'state', label: 'Status' }, { key: 'completed_date', label: 'Completed on', type: 'date' },
      ],
      rows,
      summary: [
        { label: 'Activities', value: rows.length, type: 'number' },
        { label: 'Done', value: rows.filter((r) => r.state === 'Done').length, type: 'number' },
        { label: 'Overdue', value: rows.filter((r) => r.state === 'Overdue').length, type: 'number' },
      ],
      chart: { title: 'Activities by type', type: 'bar', unit: '', data: groupTotals(rows.map((r) => ({ ...r, one: 1 })), 'category', 'one'), labelType: 'activity_category' },
    };
  },

  async crops(q, uid) {
    const rows = await production.cropMetrics(uid, q);
    return {
      title: 'Crop Production Report',
      columns: [
        { key: 'name', label: 'Crop' }, { key: 'variety', label: 'Variety' }, { key: 'farm_name', label: 'Farm' },
        { key: 'season_name', label: 'Season' }, { key: 'status', label: 'Status', type: 'crop_status' },
        { key: 'planting_date', label: 'Planted', type: 'date' }, { key: 'actual_harvest_date', label: 'Harvested', type: 'date' },
        { key: 'area_acres', label: 'Land (acres)', type: 'number' }, { key: 'total_harvest_kg', label: 'Total harvest (kg)', type: 'kg' },
        { key: 'harvest_kg_per_acre', label: 'Harvest per acre (kg)', type: 'kg' },
      ],
      rows,
      summary: [
        { label: 'Crops', value: rows.length, type: 'number' },
        { label: 'Total land used', value: round(sum(rows, 'area_acres'), 2), type: 'acres' },
        { label: 'Total harvest', value: round(sum(rows, 'total_harvest_kg'), 3), type: 'kg' },
      ],
      chart: { title: 'Total harvest by crop (kg)', type: 'bar', unit: 'kg', data: rows.filter((r) => r.total_harvest_kg > 0).map((r) => ({ label: `${r.name} - ${r.farm_name}`, value: r.total_harvest_kg })).sort((x, y) => y.value - x.value) },
    };
  },

  async production(q, uid) {
    const rows = await production.cropMetrics(uid, q);
    const totals = production.summarise(rows);
    return {
      title: 'Production Cost Report',
      columns: [
        { key: 'name', label: 'Crop' }, { key: 'farm_name', label: 'Farm' }, { key: 'season_name', label: 'Season' },
        { key: 'area_acres', label: 'Land (acres)', type: 'number' }, { key: 'total_cost', label: 'Total cost (KES)', type: 'money' },
        { key: 'total_harvest_kg', label: 'Total harvest (kg)', type: 'kg' }, { key: 'cost_per_kg', label: 'Cost to produce 1 kg (KES)', type: 'money' },
        { key: 'cost_per_acre', label: 'Cost per acre (KES)', type: 'money' }, { key: 'harvest_kg_per_acre', label: 'Harvest per acre (kg)', type: 'kg' },
      ],
      rows,
      summary: [
        { label: 'Total production cost', value: totals.total_cost, type: 'money' },
        { label: 'Total harvest', value: totals.total_harvest_kg, type: 'kg' },
        { label: 'Crops included', value: totals.crop_count, type: 'number' },
      ],
      note: 'Production cost is money spent on a crop. It is not profit: no sales are recorded in this system.',
      chart: { title: 'Production cost by crop (KES)', type: 'bar', unit: 'KES', data: rows.filter((r) => r.total_cost > 0).map((r) => ({ label: `${r.name} - ${r.farm_name}`, value: r.total_cost })).sort((x, y) => y.value - x.value) },
    };
  },
};

function csvCell(value) {
  if (value === null || value === undefined) return '';
  let s = String(value);
  // Prevent spreadsheet formula injection.
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function cleanFilters(q) {
  const out = {};
  for (const k of ['farm_id', 'crop_id', 'season_id']) if (Number(q[k])) out[k] = Number(q[k]);
  for (const k of ['from', 'to']) if (q[k] && isValidDate(q[k])) out[k] = q[k];
  if (q.category) out.category = String(q.category);
  if (out.from && out.to && out.to < out.from) throw badRequest('The "to" date must be on or after the "from" date.');
  return out;
}

async function run(req, res) {
  const build = REPORTS[req.params.type];
  if (!build) throw badRequest('Unknown report type.');
  const filters = cleanFilters(req.query);
  const report = { ...(await build(filters, req.ownerId)), filters, generated_at: new Date().toISOString() };

  if (req.query.format === 'csv') {
    const lines = [report.columns.map((c) => csvCell(c.label)).join(',')];
    for (const row of report.rows) lines.push(report.columns.map((c) => csvCell(row[c.key])).join(','));
    lines.push('');
    for (const s of report.summary) lines.push(`${csvCell(s.label)},${csvCell(s.value)}`);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${req.params.type}-report-${today()}.csv"`);
    return res.send(`﻿${lines.join('\r\n')}`);
  }
  ok(res, report);
}

module.exports = { run, REPORTS };
