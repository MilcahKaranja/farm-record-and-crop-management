// Input Records: fertilizer, pesticide, herbicide, seed and other inputs applied to farms and crops.
import { api, qs } from '../api.js';
import { icon } from '../icons.js';
import { esc, fmt, label, options, recordedBy, todayIso } from '../utils.js';
import { confirmDelete, cropOptions, emptyHtml, farmOptions, formModal, getLookups, tableHtml, rowActions, toast, filterPanelOpen } from '../ui.js';

export async function openInputForm({ record, farms, crops, defaults = {}, onSuccess }) {
  if (!farms.length) { toast('Add a farm first.', 'error'); window.location.hash = '#/farms?new=1'; return; }
  const catalog = await api.get('/inputs/catalog').catch(() => []);
  formModal({
    title: record ? 'Edit input record' : 'Record Input',
    submitLabel: record ? 'Save changes' : 'Record Input',
    successMessage: record ? 'Input record updated.' : 'Input recorded.',
    intro: 'If you enter a cost, it is added to your Expenses automatically (once). Always follow the product label and your extension officer for application rates.',
    values: record || { application_date: todayIso(), unit: 'kg', farm_id: farms.length === 1 ? farms[0].id : '', ...defaults },
    fields: [
      { name: 'crop_id', label: 'Crop', type: 'select', options: cropOptions(crops), placeholder: 'No specific crop (whole farm)', hint: 'Choosing a crop fills in its farm.' },
      { name: 'farm_id', label: 'Farm', type: 'select', required: true, options: farmOptions(farms), placeholder: 'Select a farm' },
      { name: 'category', label: 'Type of input', type: 'select', required: true, options: options('input_category'), placeholder: 'Select type' },
      { name: 'input_name', label: 'Input name', required: true, placeholder: 'e.g. DAP fertilizer', datalist: [...new Set(catalog.map((c) => c.name))] },
      { name: 'quantity', label: 'Quantity used', type: 'number', required: true, positive: true, min: 0, placeholder: 'e.g. 50',
        unit: { name: 'unit', label: 'Unit', options: options('input_unit'), value: 'kg' } },
      { name: 'application_date', label: 'Date applied', type: 'date', required: true, max: todayIso() },
      { name: 'cost', label: 'Cost (KES)', type: 'number', min: 0, placeholder: 'e.g. 3500', hint: 'What you paid for this amount.' },
      { name: 'notes', label: 'Notes', type: 'textarea', full: true, placeholder: 'e.g. Applied at planting along the furrows.' },
    ],
    onReady(form) {
      // Remember the type of an input used before.
      form.elements.input_name.addEventListener('change', () => {
        const hit = catalog.find((c) => c.name.toLowerCase() === form.elements.input_name.value.trim().toLowerCase());
        if (hit && !form.elements.category.value) form.elements.category.value = hit.category;
      });
    },
    onSubmit: (v) => (record ? api.put(`/inputs/${record.id}`, v) : api.post('/inputs', v)),
    onSuccess,
  });
}

export async function render(ctx) {
  const q = ctx.query;
  const filters = q.new ? {} : { farm_id: q.farm_id, crop_id: q.crop_id, category: q.category, from: q.from, to: q.to };
  const [lookups, rows, summary] = await Promise.all([getLookups(), api.get(`/inputs${qs(filters)}`), api.get(`/inputs/summary${qs(filters)}`)]);
  if (!ctx.isCurrent()) return;
  const totalCost = rows.reduce((s, r) => s + (r.cost || 0), 0);
  const filtered = Object.values(filters).some(Boolean);

  const table = rows.length ? tableHtml({
    caption: 'Input application history',
    rows,
    columns: [
      { label: 'Date', render: (r) => fmt.date(r.application_date) },
      { label: 'Input', render: (r) => `<span class="cell-main">${esc(r.input_name)}</span><div class="cell-sub">${esc(label('input_category', r.category))}</div>${recordedBy(r)}` },
      { label: 'Farm / crop', render: (r) => `${esc(r.farm_name)}<div class="cell-sub">${esc(r.crop_name || 'Whole farm')}</div>` },
      { label: 'Quantity', cls: 'num', render: (r) => `${fmt.number(r.quantity)} ${esc(label('input_unit', r.unit))}` },
      { label: 'Cost', cls: 'num', render: (r) => (r.cost ? fmt.money(r.cost) : '<span class="muted">—</span>') },
      { label: 'Actions', cls: 'actions', render: (r) => rowActions(r.id) },
    ],
    footer: `<tfoot><tr><td colspan="4">Total cost of inputs shown</td><td class="num">${fmt.money(totalCost)}</td><td></td></tr></tfoot>`,
  }) : emptyHtml({
    iconName: 'input', title: filtered ? 'No input records match' : 'No inputs recorded yet',
    text: filtered ? 'Try different filters.' : 'Record fertilizer, pesticide, herbicide or seed each time you use it.',
    action: `<button class="btn btn-primary" data-add>${icon('plus')} Record Input</button>`,
  });

  const usage = summary.length ? tableHtml({
    caption: 'Input usage summary by crop and farm',
    rows: summary,
    columns: [
      { label: 'Crop / farm', render: (s) => `<span class="cell-main">${esc(s.crop_name)}</span><div class="cell-sub">${esc(s.farm_name)}</div>` },
      { label: 'Input', render: (s) => `${esc(s.input_name)}<div class="cell-sub">${esc(label('input_category', s.category))}</div>` },
      { label: 'Times applied', cls: 'num', render: (s) => s.applications },
      { label: 'Total used', cls: 'num', render: (s) => `${fmt.number(s.total_quantity)} ${esc(label('input_unit', s.unit))}` },
      { label: 'Total cost', cls: 'num', render: (s) => fmt.money(s.total_cost) },
    ],
  }) : '';

  const sel = (name, labelText, opts, all) => `<div class="field"><label for="in-${name}">${labelText}</label><select class="input" id="in-${name}" name="${name}"><option value="">${all}</option>${opts.map((o) => `<option value="${esc(o.value)}" ${String(o.value) === (q[name] || '') ? 'selected' : ''}>${esc(o.text)}</option>`).join('')}</select></div>`;

  ctx.el.innerHTML = `
    <div class="page-header"><div><h1>Input Records</h1><p>Fertilizer, pesticide, herbicide and seed used on the farms.</p></div>
      <button class="btn btn-primary" data-add>${icon('plus')} Record Input</button></div>
    <div class="stack">
      <section class="card">
        <details class="filter-panel" ${filterPanelOpen(filtered)}><summary>${icon('search')} Filter records${filtered ? ' (active)' : ''}</summary>
        <form class="toolbar" data-filters>
          ${sel('farm_id', 'Farm', farmOptions(lookups.farms), 'All farms')}
          ${sel('crop_id', 'Crop', cropOptions(lookups.crops), 'All crops')}
          ${sel('category', 'Type', options('input_category'), 'All types')}
          <div class="field"><label for="in-from">From</label><input class="input" type="date" id="in-from" name="from" value="${esc(q.from || '')}"></div>
          <div class="field"><label for="in-to">To</label><input class="input" type="date" id="in-to" name="to" value="${esc(q.to || '')}"></div>
          <button class="btn btn-secondary" type="submit">Apply</button>
          ${filtered ? '<a class="btn btn-ghost" href="#/inputs">Clear</a>' : ''}
        </form></details>
        ${table}
      </section>
      ${usage ? `<section class="card"><div class="card-header"><h2>Input usage summary</h2><span class="muted small">Totals per crop and input – units are never mixed</span></div>${usage}</section>` : ''}
    </div>`;

  const reload = () => ctx.refresh();
  const add = (defaults = {}) => openInputForm({ farms: lookups.farms, crops: lookups.crops, defaults, onSuccess: reload });
  ctx.el.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => add()));
  const f = ctx.el.querySelector('[data-filters]');
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const next = {};
    for (const el of f.elements) if (el.name && el.value) next[el.name] = el.value;
    window.location.hash = `#/inputs${qs(next)}`;
  });
  ctx.el.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openInputForm({ record: rows.find((r) => r.id === Number(b.dataset.edit)), farms: lookups.farms, crops: lookups.crops, onSuccess: reload })));
  ctx.el.querySelectorAll('[data-delete]').forEach((b) => b.addEventListener('click', () => confirmDelete({
    what: 'input record', message: 'This input record will be deleted. If it had a cost, the linked expense is deleted too.', url: `/inputs/${b.dataset.delete}`, onDone: reload,
  })));
  if (q.new) {
    history.replaceState(null, '', '#/inputs');
    const crop = lookups.crops.find((c) => String(c.id) === q.crop_id);
    add(crop ? { crop_id: crop.id, farm_id: crop.farm_id } : {});
  }
}
