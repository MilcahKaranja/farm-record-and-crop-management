// My Farms: list, add, edit, delete, and a details page per farm.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { esc, fmt, label, options, statusBadge, activityBadge, todayIso } from '../utils.js';
import { confirmDelete, emptyHtml, formModal, rowActions, tableHtml } from '../ui.js';
import { barList } from '../charts.js';

const SOIL_TYPES = ['Loam', 'Clay', 'Clay loam', 'Sandy', 'Sandy loam', 'Silt', 'Volcanic (red soil)', 'Black cotton'];

export function openFarmForm(farm, onSuccess) {
  formModal({
    title: farm ? 'Edit farm' : 'Add Farm',
    submitLabel: farm ? 'Save changes' : 'Add Farm',
    successMessage: farm ? 'Farm updated.' : 'Farm added.',
    values: farm || { size_unit: 'acres', registered_on: todayIso() },
    fields: [
      { name: 'name', label: 'Farm name', required: true, placeholder: 'e.g. Home Shamba', full: true },
      { name: 'location', label: 'Location', required: true, placeholder: 'e.g. Njoro, Nakuru County' },
      { name: 'size', label: 'Farm size', type: 'number', required: true, positive: true, min: 0, placeholder: 'e.g. 2',
        unit: { name: 'size_unit', label: 'Size unit', options: options('area_unit'), value: 'acres' } },
      { name: 'soil_type', label: 'Soil type', placeholder: 'e.g. Loam', datalist: SOIL_TYPES },
      { name: 'registered_on', label: 'Date registered', type: 'date', max: todayIso() },
      { name: 'description', label: 'Description', type: 'textarea', full: true, placeholder: 'e.g. Main farm near the river, has a borehole.' },
    ],
    onSubmit: (v) => (farm ? api.put(`/farms/${farm.id}`, v) : api.post('/farms', v)),
    onSuccess,
  });
}

function deleteFarm(farm, onDone) {
  confirmDelete({
    what: 'farm',
    message: `Delete <strong>${esc(farm.name)}</strong>? All its crops, activities, inputs, expenses and harvests will also be deleted. This cannot be undone.`,
    url: `/farms/${farm.id}`,
    onDone,
  });
}

async function renderList(ctx) {
  const farms = await api.get('/farms');
  if (!ctx.isCurrent()) return;
  const body = farms.length
    ? tableHtml({
      caption: 'My farms',
      columns: [
        { label: 'Farm', render: (f) => `<a class="row-link" href="#/farms/${f.id}">${esc(f.name)}</a><div class="cell-sub">${icon('pin')} ${esc(f.location)}</div>` },
        { label: 'Size', cls: 'num', render: (f) => `${fmt.number(f.size)} ${esc(f.size_unit)}` },
        { label: 'Crops', cls: 'num', render: (f) => `${f.crop_count} <span class="cell-sub">(${f.active_crop_count} active)</span>` },
        { label: 'Total expenses', cls: 'num', render: (f) => fmt.money(f.total_expenses) },
        { label: 'Total harvest', cls: 'num', render: (f) => fmt.kg(f.total_harvest_kg) },
        { label: 'Actions', cls: 'actions', render: (f) => rowActions(f.id, { view: `#/farms/${f.id}` }) },
      ],
      rows: farms,
    })
    : emptyHtml({ iconName: 'farm', title: 'No farms yet', text: 'Add your first farm to start keeping records.', action: `<button class="btn btn-primary" data-add>${icon('plus')} Add Farm</button>` });

  ctx.el.innerHTML = `
    <div class="page-header"><div><h1>${ctx.access === 'owner' ? 'My Farms' : 'Farms'}</h1><p>${ctx.access === 'owner' ? 'All the pieces of land you manage.' : `All the pieces of land ${esc(ctx.farmer.full_name)} manages.`}</p></div>
      <button class="btn btn-primary" data-add>${icon('plus')} Add Farm</button></div>
    <section class="card">${body}</section>`;

  ctx.el.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => openFarmForm(null, ctx.refresh)));
  ctx.el.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openFarmForm(farms.find((f) => f.id === Number(b.dataset.edit)), ctx.refresh)));
  ctx.el.querySelectorAll('[data-delete]').forEach((b) => b.addEventListener('click', () => deleteFarm(farms.find((f) => f.id === Number(b.dataset.delete)), ctx.refresh)));
  if (ctx.query.new) { history.replaceState(null, '', '#/farms'); openFarmForm(null, ctx.refresh); }
}

async function renderDetail(ctx, id) {
  const d = await api.get(`/farms/${id}`);
  if (!ctx.isCurrent()) return;
  const { farm, crops, activities, expenseByCategory, totals } = d;

  const cropTable = crops.length ? tableHtml({
    caption: 'Crops on this farm',
    columns: [
      { label: 'Crop', render: (c) => `<a class="row-link" href="#/crops/${c.id}">${esc(c.name)}</a><div class="cell-sub">${esc(c.variety || '')}</div>` },
      { label: 'Status', render: (c) => statusBadge(c.status) },
      { label: 'Planted', render: (c) => fmt.date(c.planting_date) },
      { label: 'Land', cls: 'num', render: (c) => `${fmt.number(c.area)} ${esc(c.area_unit)}` },
      { label: 'Cost', cls: 'num', render: (c) => fmt.money(c.total_cost) },
      { label: 'Harvest', cls: 'num', render: (c) => fmt.kg(c.total_harvest_kg) },
    ],
    rows: crops,
  }) : emptyHtml({ iconName: 'crop', title: 'No crops on this farm', action: '<a class="btn btn-secondary btn-sm" href="#/crops?new=1">Add Crop</a>' });

  const actList = activities.length ? tableHtml({
    caption: 'Activity history',
    columns: [
      { label: 'Date', render: (a) => fmt.date(a.scheduled_date) },
      { label: 'Activity', render: (a) => `${esc(a.title)}<div class="cell-sub">${esc(label('activity_category', a.category))}${a.crop_name ? ` · ${esc(a.crop_name)}` : ''}</div>` },
      { label: 'Status', render: (a) => activityBadge(a) },
    ],
    rows: activities.slice(0, 10),
  }) : emptyHtml({ iconName: 'calendar', title: 'No activities recorded' });

  const expChart = barList(expenseByCategory.map((e) => ({ label: e.category, value: e.total })), {
    format: fmt.money, labelFormat: (l) => label('expense_category', l), title: 'Expenses by category',
  });

  ctx.el.innerHTML = `
    <a class="back-link" href="#/farms">${icon('back')} All farms</a>
    <div class="page-header"><div><h1>${esc(farm.name)}</h1><p>${icon('pin')} ${esc(farm.location)}</p></div>
      <div class="btn-group"><button class="btn btn-secondary" data-edit-farm>${icon('edit')} Edit</button>
      <button class="btn btn-secondary" data-del-farm style="color:var(--danger)">${icon('trash')} Delete</button></div></div>
    <div class="stack">
      <div class="stat-grid cols-4">
        <div class="stat"><span class="stat-label">Farm size</span><span class="stat-value">${fmt.number(farm.size)} ${esc(farm.size_unit)}</span><span class="stat-sub">Soil: ${esc(farm.soil_type || 'not recorded')}</span></div>
        <div class="stat"><span class="stat-label">Crops</span><span class="stat-value">${crops.length}</span><span class="stat-sub">${crops.filter((c) => ['planted', 'growing', 'ready'].includes(c.status)).length} active</span></div>
        <div class="stat highlight"><span class="stat-label">Total expenses</span><span class="stat-value">${fmt.money(totals.total_expenses)}</span><span class="stat-sub">${fmt.money(totals.general_expenses)} general farm costs</span></div>
        <div class="stat"><span class="stat-label">Total harvest</span><span class="stat-value">${fmt.kgShort(totals.total_harvest_kg)}</span><span class="stat-sub">${totals.input_count} input applications</span></div>
      </div>
      ${farm.description ? `<div class="card card-body"><p class="muted small" style="margin:0">Description</p><p style="margin:0">${esc(farm.description)}</p><p class="small muted" style="margin:.5rem 0 0">Registered ${fmt.date(farm.registered_on)}</p></div>` : ''}
      <section class="card"><div class="card-header"><h2>Crops</h2></div>${cropTable}</section>
      <div class="grid-2">
        <section class="card"><div class="card-header"><h2>Expense summary</h2><a class="btn btn-ghost btn-sm" href="#/expenses?farm_id=${farm.id}">See expenses</a></div>
          <div class="card-body">${expChart || '<p class="muted small">No expenses recorded for this farm.</p>'}</div></section>
        <section class="card"><div class="card-header"><h2>Activity history</h2><a class="btn btn-ghost btn-sm" href="#/activities?farm_id=${farm.id}">See all</a></div>${actList}</section>
      </div>
    </div>`;
  ctx.el.querySelector('[data-edit-farm]').addEventListener('click', () => openFarmForm(farm, ctx.refresh));
  ctx.el.querySelector('[data-del-farm]').addEventListener('click', () => deleteFarm(farm, () => { window.location.hash = '#/farms'; }));
}

export function render(ctx) {
  return ctx.params[0] ? renderDetail(ctx, ctx.params[0]) : renderList(ctx);
}
