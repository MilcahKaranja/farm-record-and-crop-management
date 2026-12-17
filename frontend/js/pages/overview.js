// Home dashboard for staff accounts, across every farmer who shared records with them.
// Farm supervisor: the work to do. Extension officer: how the farmers' crops are performing.
import { api, setFarmer } from '../api.js';
import { icon } from '../icons.js';
import { esc, fmt, label, relativeDay, statusBadge, todayIso } from '../utils.js';
import { emptyHtml, tableHtml, toast } from '../ui.js';
import { barList } from '../charts.js';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

const stat = (labelText, value, sub, iconName, highlight) => `<div class="stat ${highlight ? 'highlight' : ''}">
  <span class="stat-top"><span class="stat-label">${esc(labelText)}</span><span class="stat-icon">${icon(iconName)}</span></span>
  <span class="stat-value">${esc(value)}</span><span class="stat-sub">${esc(sub)}</span></div>`;

const openBtn = (farmerId, text = 'Open records', hash = '') => `<button class="btn btn-secondary btn-sm" data-open="${farmerId}" data-hash="${esc(hash)}">${esc(text)}</button>`;

function farmersCard(farmers, supervisor) {
  if (!farmers.length) return '';
  return `<section class="card"><div class="card-header"><h2>Farmers who shared their records</h2><a class="btn btn-ghost btn-sm" href="#/sharing">Manage</a></div>
    ${tableHtml({
    caption: 'Farmers',
    rows: farmers,
    columns: [
      { label: 'Farmer', render: (f) => `<span class="cell-main">${esc(f.full_name)}</span><div class="cell-sub">${esc(f.location)} · ${esc(f.phone)}</div>` },
      { label: 'Farms', cls: 'num', render: (f) => fmt.number(f.farm_count, 0) },
      { label: 'Active crops', cls: 'num', render: (f) => fmt.number(f.active_crops, 0) },
      ...(supervisor
        ? [{ label: 'Tasks', render: (f) => `${Number(f.overdue) ? `<span class="badge badge-red">${f.overdue} overdue</span> ` : ''}<span class="badge badge-blue">${f.due_week} this week</span>` }]
        : [{ label: 'Total harvest', cls: 'num', render: (f) => fmt.kg(f.total_kg) },
          { label: 'Money spent', cls: 'num', render: (f) => fmt.money(f.total_cost) },
          { label: 'Advice sent', cls: 'num', render: (f) => fmt.number(f.advice_sent, 0) }]),
      { label: 'Actions', cls: 'actions', render: (f) => openBtn(f.id) },
    ],
  })}</section>`;
}

function supervisorHtml(d) {
  const c = d.cards;
  const tasks = d.tasks.length ? `<ul class="list">${d.tasks.map((a) => `<li class="list-item">
      <span class="grow"><span class="title">${esc(a.title)}</span><br>
      <span class="meta">${esc(a.farmer_name)} · ${esc(a.farm_name)}${a.crop_name ? ` · ${esc(a.crop_name)}` : ''} · ${esc(label('activity_category', a.category))}</span></span>
      ${a.is_overdue ? '<span class="badge badge-red">Overdue</span>' : `<span class="badge badge-blue">${esc(relativeDay(a.scheduled_date))}</span>`}
      <button class="btn btn-secondary btn-sm" data-done="${a.id}" data-farmer="${a.farmer_id}">${icon('check')} Mark done</button></li>`).join('')}</ul>`
    : emptyHtml({ iconName: 'calendar', title: 'No work due', text: 'Activities due in the next two weeks, and overdue ones, will appear here.' });

  const harvests = d.harvestsDue.length ? `<ul class="list">${d.harvestsDue.map((h) => `<li class="list-item">
      <span class="grow"><span class="title">${esc(h.name)}${h.variety ? ` – ${esc(h.variety)}` : ''}</span><br>
      <span class="meta">${esc(h.farmer_name)} · ${esc(h.farm_name)} · expected ${fmt.date(h.expected_harvest_date)}</span></span>
      ${h.expected_harvest_date < todayIso() ? '<span class="badge badge-orange">Past due</span>' : `<span class="badge badge-gold">${esc(relativeDay(h.expected_harvest_date))}</span>`}
      ${openBtn(h.farmer_id, 'Record harvest', `#/harvests?new=1&crop_id=${h.id}`)}</li>`).join('')}</ul>`
    : emptyHtml({ iconName: 'harvest', title: 'No harvests due', text: 'Crops expected to be harvested in the next 30 days will appear here.' });

  const KIND = { expense: ['wallet', 'Expense'], harvest: ['harvest', 'Harvest'], input: ['input', 'Input applied'], activity: ['calendar', 'Activity scheduled'] };
  const mine = d.myRecords.length ? `<ul class="list">${d.myRecords.map((r) => `<li class="list-item"><span class="dot-icon">${icon(KIND[r.kind][0])}</span>
      <span class="grow"><span class="title">${KIND[r.kind][1]}: ${esc(r.title)}</span><br><span class="meta">${esc(r.farmer_name)} · ${fmt.date(r.date)}</span></span>
      <span class="nowrap small">${r.kind === 'expense' ? fmt.money(r.value) : r.kind === 'harvest' ? fmt.kg(r.value) : ''}</span></li>`).join('')}</ul>`
    : emptyHtml({ iconName: 'list', title: 'Nothing recorded yet', text: 'Expenses, inputs, harvests and activities you enter for farmers will appear here.' });

  return `
    <div class="stat-grid">
      ${stat('Farmers', fmt.number(c.farmers, 0), 'Shared their records with you', 'users')}
      ${stat('Overdue tasks', fmt.number(c.overdue, 0), 'Activities past their date', 'alert', c.overdue > 0)}
      ${stat('Due this week', fmt.number(c.due_week, 0), 'Pending activities, next 7 days', 'calendar')}
      ${stat('Harvests due', fmt.number(c.harvests_due, 0), 'Expected within 30 days', 'harvest')}
      ${stat('Your records', fmt.number(c.records_30_days, 0), 'Entered in the last 30 days', 'list')}
    </div>
    <div class="grid-2">
      <section class="card"><div class="card-header"><h2>Work plan</h2><span class="muted small">Overdue and next 14 days</span></div>${tasks}</section>
      <section class="card"><div class="card-header"><h2>Harvests coming up</h2></div>${harvests}</section>
    </div>
    ${farmersCard(d.farmers, true)}
    <section class="card"><div class="card-header"><h2>Records you entered</h2><span class="muted small">Latest first</span></div>${mine}</section>`;
}

function officerHtml(d) {
  const c = d.cards;
  const perf = d.performance.length ? tableHtml({
    caption: 'Crop performance across farmers',
    rows: d.performance,
    columns: [
      { label: 'Crop', render: (r) => `<span class="cell-main">${esc(r.name)}${r.variety ? ` – ${esc(r.variety)}` : ''}</span><div class="cell-sub">${esc(r.farm_name)}</div>` },
      { label: 'Farmer', render: (r) => esc(r.farmer_name) },
      { label: 'Status', render: (r) => statusBadge(r.status) },
      { label: 'Harvest', cls: 'num', render: (r) => fmt.kg(r.total_harvest_kg) },
      { label: 'Harvest per acre', cls: 'num', render: (r) => (r.harvest_kg_per_acre === null ? '—' : `${fmt.number(r.harvest_kg_per_acre)} kg`) },
      { label: 'Cost to produce 1 kg', cls: 'num', render: (r) => (r.cost_per_kg === null ? '—' : fmt.money(r.cost_per_kg)) },
      { label: 'Actions', cls: 'actions', render: (r) => openBtn(r.farmer_id, 'View crop', `#/crops/${r.id}`) },
    ],
  }) : emptyHtml({ iconName: 'report', title: 'No harvests recorded yet', text: 'Crop performance appears once farmers record harvests.' });

  const attention = d.attention.length ? `<ul class="list">${d.attention.map((a) => `<li class="list-item">
      <span class="grow"><span class="title">${esc(a.name)} · ${esc(a.farmer_name)}</span><br><span class="meta">${esc(a.farm_name)} · ${esc(a.reason)}</span></span>
      ${statusBadge(a.status)} ${openBtn(a.farmer_id, 'Give advice', '#/advice')}</li>`).join('')}</ul>`
    : emptyHtml({ iconName: 'check', title: 'Nothing needs attention', text: 'Failed crops and crops past their expected harvest date will appear here.' });

  const yieldChart = barList(d.yieldByCrop.map((y) => ({ label: y.label, value: y.value })),
    { format: (v) => `${fmt.number(v)} kg/acre`, title: 'Average harvest per acre by crop' });

  const advice = d.recentAdvice.length ? `<ul class="list">${d.recentAdvice.map((a) => `<li class="list-item"><span class="dot-icon gold">${icon('message')}</span>
      <span class="grow"><span class="title">${esc(a.title)}</span><br><span class="meta">${esc(a.farmer_name)}${a.crop_name ? ` · ${esc(a.crop_name)}` : ''} · ${fmt.date(String(a.created_at).slice(0, 10))}</span></span>
      ${Number(a.is_read) ? '<span class="badge badge-green">Read</span>' : '<span class="badge badge-gold">Not read yet</span>'}</li>`).join('')}</ul>`
    : emptyHtml({ iconName: 'message', title: 'No advice sent yet', text: 'Open a farmer’s records and use Advice to send recommendations.' });

  return `
    <div class="stat-grid">
      ${stat('Farmers', fmt.number(c.farmers, 0), 'Shared their records with you', 'users')}
      ${stat('Active crops', fmt.number(c.active_crops, 0), `${fmt.number(c.acres_in_crops)} acres in the ground`, 'crop')}
      ${stat('Needs attention', fmt.number(c.needs_attention, 0), 'Failed or overdue crops', 'alert', c.needs_attention > 0)}
      ${stat('Advice sent', fmt.number(c.advice_sent, 0), `${c.advice_unread} not read yet`, 'message')}
      ${stat('Crops compared', fmt.number(d.performance.length, 0), 'With harvest records', 'report')}
    </div>
    <section class="card"><div class="card-header"><h2>Crop performance across your farmers</h2><span class="muted small">Lowest cost per kg first</span></div>${perf}</section>
    <div class="grid-2">
      <section class="card"><div class="card-header"><h2>Harvest per acre by crop</h2><span class="muted small">Average across your farmers</span></div>
        <div class="card-body">${yieldChart || '<p class="muted small">No harvests recorded yet.</p>'}</div></section>
      <section class="card"><div class="card-header"><h2>Crops needing attention</h2></div>${attention}</section>
    </div>
    ${farmersCard(d.farmers, false)}
    <section class="card"><div class="card-header"><h2>Advice you sent</h2></div>${advice}</section>`;
}

export async function render(ctx) {
  const d = await api.get('/staff/dashboard');
  if (!ctx.isCurrent()) return;
  const supervisor = d.role === 'supervisor';
  const firstName = ctx.user.full_name.split(' ')[0];
  const noFarmers = !d.farmers.length ? `<section class="card">${emptyHtml({
    iconName: 'users', title: 'No farmer has shared records with you yet',
    text: `Ask a farmer to open Sharing in their account and add your email (${ctx.user.email}). Their farms will then appear here.`,
  })}</section>` : '';

  ctx.el.innerHTML = `
    <div class="page-header"><div><h1>${greeting()}, ${esc(firstName)}</h1>
      <p>${supervisor ? 'Farm work to do across the farmers you supervise.' : 'How the crops of the farmers you advise are performing.'}</p></div></div>
    <div class="stack">${noFarmers || (supervisor ? supervisorHtml(d) : officerHtml(d))}</div>`;

  ctx.el.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => {
    ctx.openFarmer(b.dataset.open, b.dataset.hash);
  }));
  ctx.el.querySelectorAll('[data-done]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    setFarmer(b.dataset.farmer); // mark done on behalf of the farmer who owns the activity
    try {
      await api.patch(`/activities/${b.dataset.done}/status`, { status: 'completed', completed_date: todayIso() });
      toast('Activity marked as done.');
      ctx.refresh();
    } catch (err) {
      b.disabled = false;
      toast(err.message, 'error');
    } finally {
      setFarmer(ctx.farmer ? ctx.farmer.id : null);
    }
  }));
}
