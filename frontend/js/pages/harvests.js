// Harvest Records: multiple harvests per crop, stored in kg so totals never mix units.
import { api, qs } from '../api.js';
import { icon } from '../icons.js';
import { esc, fmt, label, options, recordedBy, todayIso } from '../utils.js';
import { confirmDelete, cropOptions, emptyHtml, formModal, getLookups, rowActions, tableHtml, toast, filterPanelOpen } from '../ui.js';
import { barList } from '../charts.js';

export function openHarvestForm({ harvest, crops, defaults = {}, onSuccess }) {
  const eligible = crops.filter((c) => c.status !== 'planned' || (harvest && harvest.crop_id === c.id));
  if (!eligible.length) {
    toast(crops.length ? 'Your crops are still “Planned”. Update a crop’s status to Planted first.' : 'Add a crop first, then record its harvest.', 'error');
    window.location.hash = '#/crops';
    return;
  }
  formModal({
    title: harvest ? 'Edit harvest' : 'Record Harvest',
    submitLabel: harvest ? 'Save changes' : 'Record Harvest',
    successMessage: harvest ? 'Harvest updated.' : 'Harvest recorded.',
    values: harvest || { harvest_date: todayIso(), unit: 'kg', crop_id: eligible.length === 1 ? eligible[0].id : '', ...defaults },
    fields: [
      { name: 'crop_id', label: 'Crop harvested', type: 'select', required: true, options: cropOptions(eligible), placeholder: 'Select a crop', full: true, hint: 'The farm is taken from the crop.' },
      { name: 'quantity', label: 'Quantity harvested', type: 'number', required: true, min: 0, placeholder: 'e.g. 450',
        unit: { name: 'unit', label: 'Unit', options: options('harvest_unit'), value: 'kg' }, hint: '1 tonne = 1,000 kg · 1 bag = 90 kg' },
      { name: 'harvest_date', label: 'Harvest date', type: 'date', required: true, max: todayIso() },
      { name: 'quality', label: 'Quality notes', placeholder: 'e.g. Good, dry grain' },
      { name: 'destination', label: 'Use / destination', placeholder: 'e.g. Sold to NCPB, kept for food' },
      { name: 'notes', label: 'Other notes', type: 'textarea', full: true },
    ],
    onSubmit: (v) => (harvest ? api.put(`/harvests/${harvest.id}`, v) : api.post('/harvests', v)),
    onSuccess,
  });
}

export async function render(ctx) {
  const q = ctx.query;
  const filters = q.new ? {} : { farm_id: q.farm_id, crop_id: q.crop_id, season_id: q.season_id, from: q.from, to: q.to };
  const [lookups, list, summary] = await Promise.all([getLookups({ seasons: true }), api.get(`/harvests${qs(filters)}`), api.get(`/harvests/summary${qs(filters)}`)]);
  if (!ctx.isCurrent()) return;
  const rows = list.rows;
  const filtered = Object.values(filters).some(Boolean);

  const table = rows.length ? tableHtml({
    caption: 'Harvest history',
    rows,
    columns: [
      { label: 'Date', render: (h) => fmt.date(h.harvest_date) },
      { label: 'Crop', render: (h) => `<a class="row-link" href="#/crops/${h.crop_id}">${esc(h.crop_name)}</a><div class="cell-sub">${esc(h.farm_name)}${h.season_name ? ` · ${esc(h.season_name)}` : ''}</div>` },
      { label: 'Quantity', cls: 'num', render: (h) => `${fmt.number(h.quantity)} ${esc(label('harvest_unit', h.unit))}` },
      { label: 'In kg', cls: 'num', render: (h) => fmt.kg(h.quantity_kg) },
      { label: 'Quality / use', render: (h) => `${esc(h.quality || '—')}${h.destination ? `<div class="cell-sub">${esc(h.destination)}</div>` : ''}${recordedBy(h)}` },
      { label: 'Actions', cls: 'actions', render: (h) => rowActions(h.id) },
    ],
    footer: `<tfoot><tr><td colspan="3">Total harvest</td><td class="num">${fmt.kg(list.total_kg)}</td><td colspan="2"></td></tr></tfoot>`,
  }) : emptyHtml({
    iconName: 'harvest', title: filtered ? 'No harvests match' : 'No harvests recorded yet',
    text: filtered ? 'Try different filters.' : 'Record each harvest – you can record several for the same crop.',
    action: `<button class="btn btn-primary" data-add>${icon('plus')} Record Harvest</button>`,
  });

  const sel = (name, labelText, opts, all) => `<div class="field"><label for="hv-${name}">${labelText}</label><select class="input" id="hv-${name}" name="${name}"><option value="">${all}</option>${opts.map((o) => `<option value="${esc(o.value)}" ${String(o.value) === (q[name] || '') ? 'selected' : ''}>${esc(o.text)}</option>`).join('')}</select></div>`;
  const byCrop = barList(summary.byCrop.map((c) => ({ label: c.name, value: c.total_kg })), { format: fmt.kgShort, title: 'Harvest by crop' });
  const byFarm = barList(summary.byFarm.map((c) => ({ label: c.name, value: c.total_kg })), { format: fmt.kgShort, title: 'Harvest by farm' });
  const bySeason = barList(summary.bySeason.map((c) => ({ label: c.name, value: c.total_kg })), { format: fmt.kgShort, title: 'Harvest by season' });

  ctx.el.innerHTML = `
    <div class="page-header"><div><h1>Harvest Records</h1><p>How much each crop produced.</p></div>
      <button class="btn btn-primary" data-add>${icon('plus')} Record Harvest</button></div>
    <div class="stack">
      <div class="stat-grid cols-3">
        <div class="stat highlight"><span class="stat-label">Total Harvest${filtered ? ' (filtered)' : ''}</span><span class="stat-value">${fmt.kgShort(list.total_kg)}</span><span class="stat-sub">${fmt.number(list.total_kg)} kg</span></div>
        <div class="stat"><span class="stat-label">Harvest records</span><span class="stat-value">${rows.length}</span><span class="stat-sub">${summary.byCrop.length} crop${summary.byCrop.length === 1 ? '' : 's'} harvested</span></div>
        <div class="stat"><span class="stat-label">Top crop</span><span class="stat-value">${summary.byCrop[0] ? esc(summary.byCrop[0].name) : '—'}</span><span class="stat-sub">${summary.byCrop[0] ? fmt.kg(summary.byCrop[0].total_kg) : 'No harvests yet'}</span></div>
      </div>
      <section class="card">
        <details class="filter-panel" ${filterPanelOpen(filtered)}><summary>${icon('search')} Filter records${filtered ? ' (active)' : ''}</summary>
        <form class="toolbar" data-filters>
          ${sel('farm_id', 'Farm', lookups.farms.map((f) => ({ value: f.id, text: f.name })), 'All farms')}
          ${sel('crop_id', 'Crop', cropOptions(lookups.crops), 'All crops')}
          ${sel('season_id', 'Season', lookups.seasons.map((s) => ({ value: s.id, text: s.name })), 'All seasons')}
          <div class="field"><label for="hv-from">From</label><input class="input" type="date" id="hv-from" name="from" value="${esc(q.from || '')}"></div>
          <div class="field"><label for="hv-to">To</label><input class="input" type="date" id="hv-to" name="to" value="${esc(q.to || '')}"></div>
          <button class="btn btn-secondary" type="submit">Apply</button>
          ${filtered ? '<a class="btn btn-ghost" href="#/harvests">Clear</a>' : ''}
        </form></details>
        ${table}
      </section>
      ${rows.length ? `<div class="grid-2">
        <section class="card"><div class="card-header"><h2>Total per crop</h2></div><div class="card-body">${byCrop || ''}</div></section>
        <section class="card"><div class="card-header"><h2>Total per farm</h2></div><div class="card-body">${byFarm || ''}</div></section>
      </div>
      <section class="card"><div class="card-header"><h2>Total per season</h2></div><div class="card-body">${bySeason || ''}</div></section>` : ''}
    </div>`;

  const reload = () => ctx.refresh();
  const add = (defaults = {}) => openHarvestForm({ crops: lookups.crops, defaults, onSuccess: reload });
  ctx.el.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => add()));
  const f = ctx.el.querySelector('[data-filters]');
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const next = {};
    for (const el of f.elements) if (el.name && el.value) next[el.name] = el.value;
    window.location.hash = `#/harvests${qs(next)}`;
  });
  ctx.el.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openHarvestForm({ harvest: rows.find((r) => r.id === Number(b.dataset.edit)), crops: lookups.crops, onSuccess: reload })));
  ctx.el.querySelectorAll('[data-delete]').forEach((b) => b.addEventListener('click', () => confirmDelete({ what: 'harvest record', url: `/harvests/${b.dataset.delete}`, onDone: reload })));
  if (q.new) { history.replaceState(null, '', '#/harvests'); add(q.crop_id ? { crop_id: q.crop_id } : {}); }
}
