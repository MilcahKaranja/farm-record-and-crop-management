// Crop Management: crop records, seasons, progress tracking and production cost per crop.
import { api, qs } from '../api.js';
import { icon } from '../icons.js';
import { esc, fmt, label, options, statusBadge, todayIso, relativeDay } from '../utils.js';
import { confirmDelete, emptyHtml, farmOptions, formModal, openModal, rowActions, tableHtml, getLookups, toast } from '../ui.js';

const COMMON_CROPS = ['Maize', 'Beans', 'Potatoes', 'Tomatoes', 'Kale (Sukuma wiki)', 'Cabbage', 'Onions', 'Sorghum', 'Millet',
  'Green grams', 'Cowpeas', 'Wheat', 'Rice', 'Sweet potatoes', 'Cassava', 'Bananas', 'Avocado', 'Coffee', 'Tea', 'Carrots', 'Spinach', 'Watermelon'];

const ACTIVE = ['planted', 'growing', 'ready'];

export function openCropForm({ crop, farms, seasons, defaults = {}, onSuccess }) {
  if (!farms.length) {
    toast('Add a farm first, then you can register crops on it.', 'error');
    window.location.hash = '#/farms?new=1';
    return;
  }
  formModal({
    title: crop ? 'Edit crop' : 'Add Crop',
    submitLabel: crop ? 'Save changes' : 'Add Crop',
    successMessage: crop ? 'Crop updated.' : 'Crop added.',
    values: crop || { area_unit: 'acres', status: 'planted', farm_id: farms.length === 1 ? farms[0].id : '', ...defaults },
    fields: [
      { name: 'name', label: 'Crop name', required: true, placeholder: 'e.g. Maize', datalist: COMMON_CROPS },
      { name: 'variety', label: 'Variety', placeholder: 'e.g. H614' },
      { name: 'farm_id', label: 'Farm', type: 'select', required: true, options: farmOptions(farms), placeholder: 'Select a farm' },
      { name: 'season_id', label: 'Planting season', type: 'select', options: seasons.map((s) => ({ value: s.id, text: s.name })), placeholder: 'No season',
        hint: seasons.length ? '' : 'Tip: create seasons with “Seasons” on the Crop Management page.' },
      { name: 'area', label: 'Land used', type: 'number', required: true, positive: true, min: 0, placeholder: 'e.g. 2',
        unit: { name: 'area_unit', label: 'Land unit', options: options('area_unit'), value: 'acres' } },
      { name: 'status', label: 'Current status', type: 'select', required: true, options: options('crop_status') },
      { name: 'planting_date', label: 'Planting date', type: 'date', hint: 'Required once the crop is planted.' },
      { name: 'expected_harvest_date', label: 'Expected harvest date', type: 'date' },
      { name: 'actual_harvest_date', label: 'Actual harvest date', type: 'date', max: todayIso(), hint: 'Fill in when harvesting is finished.' },
      { name: 'notes', label: 'Notes', type: 'textarea', full: true, placeholder: 'e.g. Planted with DAP, spacing 75 cm x 25 cm.' },
    ],
    onSubmit: (v) => (crop ? api.put(`/crops/${crop.id}`, v) : api.post('/crops', v)),
    onSuccess,
  });
}

function openStatusForm(crop, onSuccess) {
  formModal({
    title: `Update progress: ${crop.name}`,
    submitLabel: 'Update status',
    successMessage: 'Crop status updated.',
    intro: 'Choose the stage the crop is in now. The system never marks a crop as harvested by itself.',
    values: { status: crop.status, actual_harvest_date: crop.actual_harvest_date || '' },
    fields: [
      { name: 'status', label: 'Current status', type: 'select', required: true, options: options('crop_status'), full: true },
      { name: 'actual_harvest_date', label: 'Date harvesting finished', type: 'date', max: todayIso(), full: true, hint: 'Needed only when the status is “Harvested”.' },
    ],
    onSubmit: (v) => api.patch(`/crops/${crop.id}/status`, v),
    onSuccess,
  });
}

function deleteCrop(crop, onDone) {
  confirmDelete({
    what: 'crop',
    message: `Delete <strong>${esc(crop.name)}</strong> on ${esc(crop.farm_name || 'this farm')}? Its activities, input records, expenses and harvests will also be deleted.`,
    url: `/crops/${crop.id}`,
    onDone,
  });
}

/* ---------- Seasons manager ---------- */
function openSeasons(onChange) {
  const show = async () => {
    const seasons = await api.get('/seasons');
    const body = document.createElement('div');
    body.innerHTML = `<p class="muted small">Group crops into planting seasons, e.g. “Long Rains 2026” (March–August) or “Short Rains 2026” (October–January).</p>
      ${seasons.length ? tableHtml({
    caption: 'Seasons',
    columns: [
      { label: 'Season', render: (s) => `<span class="cell-main">${esc(s.name)}</span><div class="cell-sub">${fmt.date(s.start_date)} – ${fmt.date(s.end_date)}</div>` },
      { label: 'Crops', cls: 'num', render: (s) => s.crop_count },
      { label: 'Actions', cls: 'actions', render: (s) => rowActions(s.id) },
    ],
    rows: seasons,
  }) : emptyHtml({ iconName: 'calendar', title: 'No seasons yet' })}
      <div class="form-actions"><button class="btn btn-primary" data-add-season>${icon('plus')} Add season</button></div>`;
    const m = openModal({ title: 'Planting seasons', body });
    const edit = (s) => formModal({
      title: s ? 'Edit season' : 'Add season',
      submitLabel: s ? 'Save changes' : 'Add season',
      successMessage: s ? 'Season updated.' : 'Season added.',
      values: s,
      fields: [
        { name: 'name', label: 'Season name', required: true, placeholder: 'e.g. Long Rains 2026', full: true },
        { name: 'start_date', label: 'Start date', type: 'date', required: true },
        { name: 'end_date', label: 'End date', type: 'date', required: true },
        { name: 'notes', label: 'Notes', type: 'textarea', full: true },
      ],
      onSubmit: (v) => (s ? api.put(`/seasons/${s.id}`, v) : api.post('/seasons', v)),
      onSuccess: () => { onChange(); show(); },
    });
    m.body.querySelector('[data-add-season]').addEventListener('click', () => edit(null));
    m.body.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => edit(seasons.find((s) => s.id === Number(b.dataset.edit)))));
    m.body.querySelectorAll('[data-delete]').forEach((b) => b.addEventListener('click', () => confirmDelete({
      what: 'season', message: 'Crops in this season will be kept, but no longer linked to a season.',
      url: `/seasons/${b.dataset.delete}`, onDone: () => { onChange(); show(); },
    })));
  };
  show();
}

/* ---------- List ---------- */
async function renderList(ctx) {
  const q = ctx.query;
  const [lookups, crops] = await Promise.all([
    getLookups({ seasons: true }),
    api.get(`/crops${qs({ status: q.status && q.status !== 'active' ? q.status : '', farm_id: q.farm_id, season_id: q.season_id, q: q.q })}`),
  ]);
  if (!ctx.isCurrent()) return;
  const rows = q.status === 'active' ? crops.filter((c) => ACTIVE.includes(c.status)) : crops;
  const setQuery = (patch) => {
    const next = { ...q, ...patch };
    Object.keys(next).forEach((k) => { if (!next[k]) delete next[k]; });
    window.location.hash = `#/crops${qs(next)}`;
  };

  const tabs = [['', 'All'], ['active', 'Active'], ...Object.entries({ planned: 'Planned', growing: 'Growing', ready: 'Ready', harvested: 'Harvested', failed: 'Failed' })];
  const body = rows.length ? tableHtml({
    caption: 'Crops',
    columns: [
      { label: 'Crop', render: (c) => `<a class="row-link" href="#/crops/${c.id}">${esc(c.name)}</a><div class="cell-sub">${esc(c.variety || '')}${c.season_name ? ` · ${esc(c.season_name)}` : ''}</div>` },
      { label: 'Farm', render: (c) => esc(c.farm_name) },
      { label: 'Status', render: (c) => statusBadge(c.status) },
      { label: 'Planted', render: (c) => fmt.date(c.planting_date) },
      { label: 'Expected harvest', render: (c) => (c.expected_harvest_date ? `${fmt.date(c.expected_harvest_date)}${ACTIVE.includes(c.status) ? `<div class="cell-sub">${esc(relativeDay(c.expected_harvest_date))}</div>` : ''}` : '—') },
      { label: 'Land', cls: 'num', render: (c) => `${fmt.number(c.area)} ${esc(c.area_unit)}` },
      { label: 'Total cost', cls: 'num', render: (c) => fmt.money(c.total_cost) },
      { label: 'Harvest', cls: 'num', render: (c) => fmt.kg(c.total_harvest_kg) },
      { label: 'Actions', cls: 'actions', render: (c) => rowActions(c.id, { view: `#/crops/${c.id}` }) },
    ],
    rows,
  }) : emptyHtml({
    iconName: 'crop',
    title: crops.length || q.q || q.status || q.farm_id ? 'No crops match' : 'No crops yet',
    text: crops.length || q.q || q.status || q.farm_id ? 'Try a different filter or search word.' : 'Register what you have planted (or plan to plant).',
    action: `<button class="btn btn-primary" data-add>${icon('plus')} Add Crop</button>`,
  });

  ctx.el.innerHTML = `
    <div class="page-header"><div><h1>Crop Management</h1><p>Every crop from planting to harvest.</p></div>
      <div class="btn-group"><button class="btn btn-secondary" data-seasons>${icon('calendar')} Seasons</button>
      <button class="btn btn-primary" data-add>${icon('plus')} Add Crop</button></div></div>
    <section class="card">
      <div class="toolbar">
        <div class="tabs" role="tablist" aria-label="Filter by status">${tabs.map(([v, t]) => `<button class="tab" role="tab" aria-selected="${(q.status || '') === v}" data-status="${v}">${t}</button>`).join('')}</div>
      </div>
      <form class="toolbar" data-filters role="search">
        <div class="field"><label for="crop-q">Search</label><input class="input" id="crop-q" name="q" value="${esc(q.q || '')}" placeholder="Crop, variety, farm…"></div>
        <div class="field"><label for="crop-farm">Farm</label><select class="input" id="crop-farm" name="farm_id"><option value="">All farms</option>${lookups.farms.map((f) => `<option value="${f.id}" ${String(f.id) === q.farm_id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select></div>
        <div class="field"><label for="crop-season">Season</label><select class="input" id="crop-season" name="season_id"><option value="">All seasons</option>${lookups.seasons.map((s) => `<option value="${s.id}" ${String(s.id) === q.season_id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
        <button class="btn btn-secondary" type="submit">${icon('search')} Search</button>
      </form>
      ${body}
    </section>`;

  const reload = () => ctx.refresh();
  const add = (defaults) => openCropForm({ farms: lookups.farms, seasons: lookups.seasons, defaults, onSuccess: reload });
  ctx.el.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => add({})));
  ctx.el.querySelector('[data-seasons]').addEventListener('click', () => openSeasons(() => {}));
  ctx.el.querySelectorAll('[data-status]').forEach((b) => b.addEventListener('click', () => setQuery({ status: b.dataset.status })));
  const filterForm = ctx.el.querySelector('[data-filters]');
  filterForm.addEventListener('submit', (e) => { e.preventDefault(); setQuery({ q: filterForm.q.value.trim(), farm_id: filterForm.farm_id.value, season_id: filterForm.season_id.value }); });
  filterForm.farm_id.addEventListener('change', () => filterForm.requestSubmit());
  filterForm.season_id.addEventListener('change', () => filterForm.requestSubmit());
  ctx.el.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openCropForm({ crop: rows.find((c) => c.id === Number(b.dataset.edit)), farms: lookups.farms, seasons: lookups.seasons, onSuccess: reload })));
  ctx.el.querySelectorAll('[data-delete]').forEach((b) => b.addEventListener('click', () => deleteCrop(rows.find((c) => c.id === Number(b.dataset.delete)), reload)));
  if (q.new) { history.replaceState(null, '', '#/crops'); add(q.farm_id ? { farm_id: q.farm_id } : {}); }
}

/* ---------- Details ---------- */
function metric(labelText, value, help) {
  return `<div class="metric"><div class="m-label">${esc(labelText)}</div><div class="m-value">${value}</div>${help ? `<div class="m-help">${esc(help)}</div>` : ''}</div>`;
}

const HISTORY_ICON = { planting: 'crop', activity: 'calendar', input: 'input', expense: 'wallet', harvest: 'harvest' };

async function renderDetail(ctx, id) {
  const [d, lookups] = await Promise.all([api.get(`/crops/${id}`), getLookups({ seasons: true })]);
  if (!ctx.isCurrent()) return;
  const c = d.crop;
  const tab = ctx.query.tab || 'history';

  const progress = (() => {
    if (!c.planting_date || !c.expected_harvest_date || !ACTIVE.includes(c.status)) return '';
    const total = (new Date(c.expected_harvest_date) - new Date(c.planting_date)) / 86400000;
    const done = (new Date(todayIso()) - new Date(c.planting_date)) / 86400000;
    const pct = Math.max(0, Math.min(100, Math.round((done / total) * 100)));
    return `<div style="margin-top:1rem"><div class="small muted" style="display:flex;justify-content:space-between"><span>Planted ${fmt.date(c.planting_date)}</span><span>Expected harvest ${fmt.date(c.expected_harvest_date)}</span></div>
      <div class="hbar-track" style="height:10px;margin-top:.3rem" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Season progress"><span class="hbar-fill" style="display:block;width:${pct}%"></span></div>
      <div class="small muted" style="margin-top:.3rem">${pct}% of the expected growing period</div></div>`;
  })();

  const tabs = { history: 'History', expenses: `Expenses (${d.expenses.length})`, inputs: `Inputs (${d.inputs.length})`, harvests: `Harvests (${d.harvests.length})` };
  let tabBody = '';
  if (tab === 'history') {
    tabBody = d.history.length ? `<ul class="timeline" style="padding-top:1rem">${d.history.map((h) => `<li><div class="t-date">${fmt.date(h.date)}</div>
      <div>${icon(HISTORY_ICON[h.kind])} ${esc(h.text)}${h.amount ? ` · <strong>${fmt.money(h.amount)}</strong>` : ''}${h.status === 'pending' ? ' <span class="badge badge-blue">Planned</span>' : ''}</div></li>`).join('')}</ul>`
      : emptyHtml({ iconName: 'list', title: 'No history yet' });
  } else if (tab === 'expenses') {
    tabBody = d.expenses.length ? tableHtml({
      caption: 'Expenses', rows: d.expenses,
      columns: [
        { label: 'Date', render: (e) => fmt.date(e.expense_date) },
        { label: 'Description', render: (e) => esc(e.description) },
        { label: 'Category', render: (e) => esc(label('expense_category', e.category)) },
        { label: 'Amount', cls: 'num', render: (e) => fmt.money(e.amount) },
      ],
      footer: `<tfoot><tr><td colspan="3">Total</td><td class="num">${fmt.money(c.total_cost)}</td></tr></tfoot>`,
    }) : emptyHtml({ iconName: 'wallet', title: 'No expenses for this crop' });
  } else if (tab === 'inputs') {
    tabBody = d.inputs.length ? tableHtml({
      caption: 'Inputs', rows: d.inputs,
      columns: [
        { label: 'Date', render: (i) => fmt.date(i.application_date) },
        { label: 'Input', render: (i) => `${esc(i.input_name)}<div class="cell-sub">${esc(label('input_category', i.input_category))}</div>` },
        { label: 'Quantity', cls: 'num', render: (i) => `${fmt.number(i.quantity)} ${esc(label('input_unit', i.unit))}` },
        { label: 'Cost', cls: 'num', render: (i) => fmt.money(i.cost) },
      ],
    }) : emptyHtml({ iconName: 'input', title: 'No inputs recorded for this crop' });
  } else {
    tabBody = d.harvests.length ? tableHtml({
      caption: 'Harvests', rows: d.harvests,
      columns: [
        { label: 'Date', render: (h) => fmt.date(h.harvest_date) },
        { label: 'Quantity', cls: 'num', render: (h) => `${fmt.number(h.quantity)} ${esc(label('harvest_unit', h.unit))}` },
        { label: 'In kg', cls: 'num', render: (h) => fmt.kg(h.quantity_kg) },
        { label: 'Quality', render: (h) => esc(h.quality || '—') },
      ],
      footer: `<tfoot><tr><td colspan="2">Total harvest</td><td class="num">${fmt.kg(c.total_harvest_kg)}</td><td></td></tr></tfoot>`,
    }) : emptyHtml({ iconName: 'harvest', title: 'No harvests recorded yet' });
  }

  const ql = (page, text, iconName) => `<a class="btn btn-secondary btn-sm" href="#/${page}?new=1&crop_id=${c.id}">${icon(iconName)} ${text}</a>`;

  ctx.el.innerHTML = `
    <a class="back-link" href="#/crops">${icon('back')} All crops</a>
    <div class="page-header">
      <div><h1>${esc(c.name)}${c.variety ? ` <span class="muted" style="font-weight:500">– ${esc(c.variety)}</span>` : ''}</h1>
        <p><a href="#/farms/${c.farm_id}">${esc(c.farm_name)}</a>${c.season_name ? ` · ${esc(c.season_name)}` : ''} · ${statusBadge(c.status)}</p></div>
      <div class="btn-group">
        <button class="btn btn-primary" data-status>${icon('progress')} Update progress</button>
        <button class="btn btn-secondary" data-edit-crop>${icon('edit')} Edit</button>
        <button class="btn btn-secondary" data-del-crop style="color:var(--danger)">${icon('trash')} Delete</button>
      </div>
    </div>
    <div class="stack">
      <section class="card card-body">
        <dl class="detail-grid" style="margin:0">
          <div><dt>Land used</dt><dd>${fmt.number(c.area)} ${esc(c.area_unit)}${c.area_unit === 'hectares' ? ` <span class="muted small">(${fmt.number(c.area_acres)} acres)</span>` : ''}</dd></div>
          <div><dt>Planting date</dt><dd>${fmt.date(c.planting_date)}</dd></div>
          <div><dt>Expected harvest</dt><dd>${fmt.date(c.expected_harvest_date)}</dd></div>
          <div><dt>Actual harvest</dt><dd>${fmt.date(c.actual_harvest_date)}</dd></div>
        </dl>
        ${c.notes ? `<p class="small" style="margin:1rem 0 0"><span class="muted">Notes:</span> ${esc(c.notes)}</p>` : ''}
        ${progress}
        <div class="btn-group" style="margin-top:1rem">${ql('inputs', 'Record Input', 'input')}${ql('expenses', 'Record Expense', 'wallet')}${ql('harvests', 'Record Harvest', 'harvest')}${ql('activities', 'Schedule Activity', 'calendar')}</div>
      </section>
      <section class="card" aria-labelledby="pc-title">
        <div class="card-header"><h2 id="pc-title">Production cost</h2><span class="muted small">Money spent on this crop – not profit</span></div>
        <div class="card-body"><div class="metric-grid">
          ${metric('Total production cost', fmt.money(c.total_cost), 'All expenses for this crop')}
          ${metric('Total harvest', fmt.kg(c.total_harvest_kg), `${c.harvest_count} harvest record${c.harvest_count === 1 ? '' : 's'}`)}
          ${metric('Cost to produce 1 kg', c.cost_per_kg === null ? '—' : fmt.money(c.cost_per_kg), c.cost_per_kg === null ? 'Shown after a harvest above 0 kg' : 'Total cost ÷ kg harvested')}
          ${metric('Cost per acre', c.cost_per_acre === null ? '—' : fmt.money(c.cost_per_acre), 'Total cost ÷ acres used')}
          ${metric('Harvest per acre', c.harvest_kg_per_acre === null ? '—' : `${fmt.number(c.harvest_kg_per_acre)} kg`, 'Kg harvested ÷ acres used')}
        </div></div>
      </section>
      <section class="card">
        <div class="toolbar"><div class="tabs" role="tablist" aria-label="Crop records">${Object.entries(tabs).map(([k, t]) => `<button class="tab" role="tab" aria-selected="${k === tab}" data-tab="${k}">${t}</button>`).join('')}</div></div>
        ${tabBody}
      </section>
    </div>`;

  ctx.el.querySelector('[data-status]').addEventListener('click', () => openStatusForm(c, ctx.refresh));
  ctx.el.querySelector('[data-edit-crop]').addEventListener('click', () => openCropForm({ crop: c, farms: lookups.farms, seasons: lookups.seasons, onSuccess: ctx.refresh }));
  ctx.el.querySelector('[data-del-crop]').addEventListener('click', () => deleteCrop(c, () => { window.location.hash = '#/crops'; }));
  ctx.el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { window.location.hash = `#/crops/${c.id}?tab=${b.dataset.tab}`; }));
}

export function render(ctx) {
  return ctx.params[0] ? renderDetail(ctx, ctx.params[0]) : renderList(ctx);
}
