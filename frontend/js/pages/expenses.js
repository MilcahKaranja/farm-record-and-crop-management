// Expenses: record and review farm spending, with farm-level and crop-level summaries.
import { api, qs } from '../api.js';
import { icon } from '../icons.js';
import { esc, fmt, label, options, recordedBy, todayIso } from '../utils.js';
import { confirmDelete, cropOptions, emptyHtml, farmOptions, formModal, getLookups, tableHtml, toast, filterPanelOpen } from '../ui.js';
import { barList } from '../charts.js';

export function openExpenseForm({ expense, farms, crops, defaults = {}, onSuccess }) {
  if (!farms.length) { toast('Add a farm first.', 'error'); window.location.hash = '#/farms?new=1'; return; }
  formModal({
    title: expense ? 'Edit expense' : 'Record Expense',
    submitLabel: expense ? 'Save changes' : 'Record Expense',
    successMessage: expense ? 'Expense updated.' : 'Expense recorded.',
    values: expense || { expense_date: todayIso(), farm_id: farms.length === 1 ? farms[0].id : '', ...defaults },
    fields: [
      { name: 'description', label: 'What was the money spent on?', required: true, placeholder: 'e.g. Casual labour for weeding', full: true },
      { name: 'amount', label: 'Amount (KES)', type: 'number', required: true, positive: true, min: 0, placeholder: 'e.g. 2000' },
      { name: 'expense_date', label: 'Date', type: 'date', required: true, max: todayIso() },
      { name: 'category', label: 'Category', type: 'select', required: true, options: options('expense_category'), placeholder: 'Select category' },
      { name: 'crop_id', label: 'Crop', type: 'select', options: cropOptions(crops), placeholder: 'General farm cost (no crop)', hint: 'Link to a crop to include it in that crop’s production cost.' },
      { name: 'farm_id', label: 'Farm', type: 'select', required: true, options: farmOptions(farms), placeholder: 'Select a farm' },
      { name: 'payment_notes', label: 'Payment notes', placeholder: 'e.g. Paid by M-Pesa' },
    ],
    onSubmit: (v) => (expense ? api.put(`/expenses/${expense.id}`, v) : api.post('/expenses', v)),
    onSuccess,
  });
}

export async function render(ctx) {
  const q = ctx.query;
  const filters = q.new ? {} : { farm_id: q.farm_id, crop_id: q.crop_id, category: q.category, from: q.from, to: q.to };
  const [lookups, list, summary] = await Promise.all([getLookups(), api.get(`/expenses${qs(filters)}`), api.get(`/expenses/summary${qs(filters)}`)]);
  if (!ctx.isCurrent()) return;
  const rows = list.rows;
  const filtered = Object.values(filters).some(Boolean);

  const table = rows.length ? tableHtml({
    caption: 'Expense history',
    rows,
    columns: [
      { label: 'Date', render: (e) => fmt.date(e.expense_date) },
      { label: 'Description', render: (e) => `<span class="cell-main">${esc(e.description)}</span>${e.payment_notes ? `<div class="cell-sub">${esc(e.payment_notes)}</div>` : ''}${recordedBy(e)}` },
      { label: 'Category', render: (e) => esc(label('expense_category', e.category)) },
      { label: 'Farm / crop', render: (e) => `${esc(e.farm_name)}<div class="cell-sub">${esc(e.crop_name || 'General farm cost')}</div>` },
      { label: 'Amount', cls: 'num', render: (e) => fmt.money(e.amount) },
      {
        label: 'Actions', cls: 'actions', render: (e) => (e.input_application_id
          ? `<a class="btn btn-ghost btn-sm" href="#/inputs" title="Edit this cost from Input Records">${icon('input')} From input record</a>`
          : `<div class="btn-group" style="justify-content:flex-end"><button class="btn btn-ghost btn-sm" data-edit="${e.id}">${icon('edit')} Edit</button>
            <button class="btn btn-ghost btn-sm" data-delete="${e.id}" style="color:var(--danger)">${icon('trash')} Delete</button></div>`),
      },
    ],
    footer: `<tfoot><tr><td colspan="4">Total</td><td class="num">${fmt.money(list.total)}</td><td></td></tr></tfoot>`,
  }) : emptyHtml({
    iconName: 'wallet', title: filtered ? 'No expenses match' : 'No expenses yet',
    text: filtered ? 'Try different filters.' : 'Record seeds, fertilizer, labour, transport and other costs.',
    action: `<button class="btn btn-primary" data-add>${icon('plus')} Record Expense</button>`,
  });

  const sel = (name, labelText, opts, all) => `<div class="field"><label for="ex-${name}">${labelText}</label><select class="input" id="ex-${name}" name="${name}"><option value="">${all}</option>${opts.map((o) => `<option value="${esc(o.value)}" ${String(o.value) === (q[name] || '') ? 'selected' : ''}>${esc(o.text)}</option>`).join('')}</select></div>`;
  const catChart = barList(summary.byCategory.map((c) => ({ label: c.category, value: c.total })), { format: fmt.money, labelFormat: (l) => label('expense_category', l), title: 'Spending by category' });
  const farmChart = barList(summary.byFarm.map((c) => ({ label: c.name, value: c.total })), { format: fmt.money, title: 'Spending by farm' });
  const cropChart = barList(summary.byCrop.map((c) => ({ label: c.name, value: c.total })), { format: fmt.money, title: 'Spending by crop' });

  ctx.el.innerHTML = `
    <div class="page-header"><div><h1>Expenses</h1><p>Money spent on the farms, in Kenya Shillings.</p></div>
      <button class="btn btn-primary" data-add>${icon('plus')} Record Expense</button></div>
    <div class="stack">
      <div class="stat-grid cols-3">
        <div class="stat highlight"><span class="stat-label">Total spent${filtered ? ' (filtered)' : ''}</span><span class="stat-value">${fmt.money(list.total)}</span><span class="stat-sub">${rows.length} expense record${rows.length === 1 ? '' : 's'}</span></div>
        <div class="stat"><span class="stat-label">Biggest category</span><span class="stat-value">${summary.byCategory[0] ? esc(label('expense_category', summary.byCategory[0].category)) : '—'}</span><span class="stat-sub">${summary.byCategory[0] ? fmt.money(summary.byCategory[0].total) : 'No expenses yet'}</span></div>
        <div class="stat"><span class="stat-label">Crop with highest cost</span><span class="stat-value">${summary.byCrop.find((c) => c.id) ? esc(summary.byCrop.find((c) => c.id).name) : '—'}</span><span class="stat-sub">${summary.byCrop.find((c) => c.id) ? fmt.money(summary.byCrop.find((c) => c.id).total) : 'No crop costs yet'}</span></div>
      </div>
      <section class="card">
        <details class="filter-panel" ${filterPanelOpen(filtered)}><summary>${icon('search')} Filter records${filtered ? ' (active)' : ''}</summary>
        <form class="toolbar" data-filters>
          ${sel('farm_id', 'Farm', farmOptions(lookups.farms), 'All farms')}
          ${sel('crop_id', 'Crop', [{ value: 'none', text: 'General farm costs only' }, ...cropOptions(lookups.crops)], 'All crops')}
          ${sel('category', 'Category', options('expense_category'), 'All categories')}
          <div class="field"><label for="ex-from">From</label><input class="input" type="date" id="ex-from" name="from" value="${esc(q.from || '')}"></div>
          <div class="field"><label for="ex-to">To</label><input class="input" type="date" id="ex-to" name="to" value="${esc(q.to || '')}"></div>
          <button class="btn btn-secondary" type="submit">Apply</button>
          ${filtered ? '<a class="btn btn-ghost" href="#/expenses">Clear</a>' : ''}
        </form></details>
        ${table}
      </section>
      ${rows.length ? `<div class="grid-2">
        <section class="card"><div class="card-header"><h2>By category</h2></div><div class="card-body">${catChart || ''}</div></section>
        <section class="card"><div class="card-header"><h2>By farm</h2></div><div class="card-body">${farmChart || ''}</div></section>
      </div>
      <section class="card"><div class="card-header"><h2>By crop</h2><span class="muted small">Costs not linked to a crop are shown as general farm costs</span></div><div class="card-body">${cropChart || ''}</div></section>` : ''}
    </div>`;

  const reload = () => ctx.refresh();
  const add = (defaults = {}) => openExpenseForm({ farms: lookups.farms, crops: lookups.crops, defaults, onSuccess: reload });
  ctx.el.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => add()));
  const f = ctx.el.querySelector('[data-filters]');
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const next = {};
    for (const el of f.elements) if (el.name && el.value) next[el.name] = el.value;
    window.location.hash = `#/expenses${qs(next)}`;
  });
  ctx.el.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openExpenseForm({ expense: rows.find((r) => r.id === Number(b.dataset.edit)), farms: lookups.farms, crops: lookups.crops, onSuccess: reload })));
  ctx.el.querySelectorAll('[data-delete]').forEach((b) => b.addEventListener('click', () => confirmDelete({ what: 'expense', url: `/expenses/${b.dataset.delete}`, onDone: reload })));
  if (q.new) {
    history.replaceState(null, '', '#/expenses');
    const crop = lookups.crops.find((c) => String(c.id) === q.crop_id);
    add(crop ? { crop_id: crop.id, farm_id: crop.farm_id } : {});
  }
}
