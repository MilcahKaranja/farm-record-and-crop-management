// Dashboard: an overview built entirely from one farmer's saved records (the user's own, or a farmer who shared them).
import { api } from '../api.js';
import { icon } from '../icons.js';
import { esc, fmt, label, relativeDay, statusBadge } from '../utils.js';
import { emptyHtml, tableHtml } from '../ui.js';
import { barList, columnChart, donutChart } from '../charts.js';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function stat({ labelText, value, sub, iconName, href, highlight }) {
  return `<a class="stat ${highlight ? 'highlight' : ''}" href="${href}">
    <span class="stat-top"><span class="stat-label">${esc(labelText)}</span><span class="stat-icon">${icon(iconName)}</span></span>
    <span class="stat-value">${esc(value)}</span>
    <span class="stat-sub">${esc(sub)}</span></a>`;
}

function dateChip(iso, overdue) {
  const [y, m, d] = iso.split('-').map(Number);
  const mon = new Date(y, m - 1, d).toLocaleDateString('en-KE', { month: 'short' });
  return `<span class="date-chip ${overdue ? 'overdue' : ''}"><span class="d">${d}</span><span class="m">${mon}</span></span>`;
}

const RECENT = {
  expense: { iconName: 'wallet', cls: 'gold', text: (r) => `Expense: ${r.title}`, value: (r) => fmt.money(r.value), href: '#/expenses' },
  harvest: { iconName: 'harvest', cls: '', text: (r) => `Harvest: ${r.title}`, value: (r) => fmt.kg(r.value), href: '#/harvests' },
  input: { iconName: 'input', cls: 'blue', text: (r) => `Input applied: ${r.title}`, value: (r) => r.value, href: '#/inputs' },
  activity: { iconName: 'check', cls: '', text: (r) => `Completed: ${r.title}`, value: () => '', href: '#/activities' },
  crop: { iconName: 'crop', cls: '', text: (r) => `Crop added: ${r.title}`, value: (r) => label('crop_status', r.value), href: (r) => `#/crops/${r.id}` },
};

function gettingStarted() {
  const step = (n, title, text, href, btn) => `<li class="list-item"><span class="dot-icon">${n}</span>
    <span class="grow"><span class="title">${title}</span><br><span class="meta">${text}</span></span>
    <a class="btn btn-secondary btn-sm" href="${href}">${btn}</a></li>`;
  return `<section class="card" aria-labelledby="gs-title"><div class="card-header"><h2 id="gs-title">Get started in 3 steps</h2></div>
    <ol class="list">
      ${step(1, 'Add your farm', 'Name, location and size of your land.', '#/farms?new=1', 'Add Farm')}
      ${step(2, 'Register a crop', 'What you planted, where, and when.', '#/crops?new=1', 'Add Crop')}
      ${step(3, 'Record expenses and harvests', 'The system will work out your production costs.', '#/expenses?new=1', 'Record Expense')}
    </ol></section>`;
}

export async function render(ctx) {
  const d = await api.get('/dashboard');
  if (!ctx.isCurrent()) return;
  const c = d.cards;
  const firstName = ctx.user.full_name.split(' ')[0];
  const own = ctx.access === 'owner';

  const notifications = d.notifications.length
    ? d.notifications.map((n) => `<div class="notice ${n.level}" role="note">${icon(n.level === 'danger' ? 'alert' : 'bell')}<span>${esc(n.text)} <a href="${esc(n.link)}">View</a></span></div>`).join('')
    : '';

  const upcoming = d.upcomingActivities.length || d.upcomingCropDates.length
    ? `<ul class="list">
        ${d.upcomingActivities.map((a) => `<li class="list-item">${dateChip(a.scheduled_date, a.is_overdue)}
          <span class="grow"><span class="title">${esc(a.title)}</span><br>
          <span class="meta">${esc(a.farm_name)}${a.crop_name ? ` · ${esc(a.crop_name)}` : ''} · ${esc(label('activity_category', a.category))}</span></span>
          ${a.is_overdue ? '<span class="badge badge-red">Overdue</span>' : `<span class="badge badge-blue">${esc(relativeDay(a.scheduled_date))}</span>`}</li>`).join('')}
        ${d.upcomingCropDates.map((x) => `<li class="list-item">${dateChip(x.date)}
          <span class="grow"><span class="title">${x.kind === 'harvest' ? 'Expected harvest' : 'Planned planting'}: ${esc(x.name)}</span><br>
          <span class="meta">${esc(x.farm_name)}</span></span><a class="btn btn-ghost btn-sm" href="#/crops/${x.id}">View</a></li>`).join('')}
      </ul>`
    : emptyHtml({ iconName: 'calendar', title: 'Nothing scheduled', text: 'Activities for the next two weeks will appear here.', action: '<a class="btn btn-secondary btn-sm" href="#/activities?new=1">Schedule Activity</a>' });

  const recent = d.recent.length
    ? `<ul class="list">${d.recent.map((r) => {
      const def = RECENT[r.kind];
      const href = typeof def.href === 'function' ? def.href(r) : def.href;
      return `<li class="list-item"><span class="dot-icon ${def.cls}">${icon(def.iconName)}</span>
        <span class="grow"><a class="row-link" href="${href}">${esc(def.text(r))}</a><br><span class="meta">${esc(r.farm_name)} · ${fmt.date(r.date)}${r.by_name ? ` · by ${esc(r.by_name)}` : ''}</span></span>
        <span class="nowrap small">${esc(def.value(r))}</span></li>`;
    }).join('')}</ul>`
    : emptyHtml({ iconName: 'list', title: 'No records yet', text: 'Your latest expenses, inputs and harvests will show here.' });

  const ch = d.charts;
  const monthly = columnChart(ch.monthlyExpenses, { format: fmt.money, axisFormat: (v) => (v >= 1000 ? `${fmt.number(v / 1000, 1)}k` : fmt.number(v, 0)), title: 'Farm expenses per month, last 12 months', labelFormat: fmt.month });
  const harvestChart = barList(ch.harvestByCrop, { format: fmt.kgShort, title: 'Total harvest by crop' });
  const costChart = barList(ch.costByCrop, { format: fmt.money, title: 'Production cost by crop' });
  const distChart = donutChart(ch.cropDistribution, { format: (v) => `${fmt.number(v)} ac`, title: 'Land used by current crops (acres)', centerLabel: 'acres in use' });
  const noData = (t) => `<p class="muted small" style="padding:1rem 0">${t}</p>`;

  const perf = d.cropPerformance.length ? tableHtml({
    caption: 'Crop performance',
    columns: [
      { label: 'Crop', render: (r) => `<a class="row-link" href="#/crops/${r.id}">${esc(r.name)}</a><div class="cell-sub">${esc(r.farm_name)}</div>` },
      { label: 'Status', render: (r) => statusBadge(r.status) },
      { label: 'Total cost', cls: 'num', render: (r) => fmt.money(r.total_cost) },
      { label: 'Total harvest', cls: 'num', render: (r) => fmt.kg(r.total_harvest_kg) },
      { label: 'Cost to produce 1 kg', cls: 'num', render: (r) => (r.cost_per_kg === null ? '<span class="muted">No harvest yet</span>' : fmt.money(r.cost_per_kg)) },
      { label: 'Harvest per acre', cls: 'num', render: (r) => (r.harvest_kg_per_acre === null ? '—' : `${fmt.number(r.harvest_kg_per_acre)} kg`) },
    ],
    rows: d.cropPerformance,
  }) : '';

  ctx.el.innerHTML = `
    <div class="page-header">
      <div>${own ? `<h1>${greeting()}, ${esc(firstName)}</h1><p>Here is what is happening on your farms.</p>`
        : `<h1>${esc(ctx.farmer.full_name)}'s farms</h1><p>What is happening on this farmer's farms.</p>`}</div>
      <div class="btn-group">
        <a class="btn btn-secondary" href="#/expenses?new=1">${icon('wallet')} Record Expense</a>
        <a class="btn btn-primary" href="#/harvests?new=1">${icon('harvest')} Record Harvest</a>
      </div>
    </div>
    <div class="stack">
      ${notifications ? `<div aria-label="Reminders">${notifications}</div>` : ''}
      <div class="stat-grid">
        ${stat({ labelText: 'Total Farms', value: fmt.number(c.total_farms, 0), sub: `${c.total_crops} crop record${c.total_crops === 1 ? '' : 's'}`, iconName: 'farm', href: '#/farms' })}
        ${stat({ labelText: 'Active Crops', value: fmt.number(c.active_crops, 0), sub: 'Planted, growing or ready', iconName: 'crop', href: '#/crops?status=active' })}
        ${stat({ labelText: 'Total Expenses', value: fmt.money(c.total_expenses), sub: `${fmt.money(c.expenses_this_year)} this year`, iconName: 'wallet', href: '#/expenses', highlight: true })}
        ${stat({ labelText: 'Total Harvest', value: fmt.kgShort(c.total_harvest_kg), sub: `${fmt.number(c.total_harvest_kg)} kg in all`, iconName: 'harvest', href: '#/harvests' })}
        ${stat({ labelText: 'Upcoming Activities', value: fmt.number(c.upcoming_activities, 0), sub: c.overdue_activities ? `${c.overdue_activities} overdue` : 'Next 14 days', iconName: 'calendar', href: '#/activities' })}
      </div>
      ${c.total_farms === 0 ? (own ? gettingStarted() : `<section class="card">${emptyHtml({ iconName: 'farm', title: 'No farms yet', text: 'This farmer has not added any farms. Only the farmer can add farms and crops.' })}</section>`) : ''}
      <div class="grid-2">
        <section class="card" aria-labelledby="up-title"><div class="card-header"><h2 id="up-title">Upcoming activities</h2><a class="btn btn-ghost btn-sm" href="#/activities">See all</a></div>${upcoming}</section>
        <section class="card" aria-labelledby="rec-title"><div class="card-header"><h2 id="rec-title">Recent farm records</h2></div>${recent}</section>
      </div>
      <div class="grid-2">
        <section class="card" aria-labelledby="exp-title"><div class="card-header"><h2 id="exp-title">Expenses per month</h2><span class="muted small">Last 12 months</span></div>
          <div class="card-body">${monthly || noData('No expenses recorded in the last 12 months.')}</div></section>
        <section class="card" aria-labelledby="hv-title"><div class="card-header"><h2 id="hv-title">Harvest by crop</h2><span class="muted small">All time</span></div>
          <div class="card-body">${harvestChart || noData('No harvests recorded yet.')}</div></section>
      </div>
      <div class="grid-2">
        <section class="card" aria-labelledby="pc-title"><div class="card-header"><h2 id="pc-title">Production cost by crop</h2><span class="muted small">Money spent</span></div>
          <div class="card-body">${costChart || noData('No expenses linked to crops yet.')}</div></section>
        <section class="card" aria-labelledby="cd-title"><div class="card-header"><h2 id="cd-title">Land used by current crops</h2></div>
          <div class="card-body">${distChart || noData('No planned or growing crops.')}</div></section>
      </div>
      ${perf ? `<section class="card" aria-labelledby="perf-title"><div class="card-header"><h2 id="perf-title">Crop performance</h2><a class="btn btn-ghost btn-sm" href="#/reports?type=production">Full report</a></div>${perf}</section>` : ''}
    </div>`;
}
