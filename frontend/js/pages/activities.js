// Farm Activities: schedule work, mark it done, list and calendar views.
import { api, qs } from '../api.js';
import { icon } from '../icons.js';
import { esc, fmt, label, options, activityBadge, recordedBy, todayIso, relativeDay } from '../utils.js';
import { confirmDelete, cropOptions, emptyHtml, farmOptions, formModal, getLookups, tableHtml, toast } from '../ui.js';

export function openActivityForm({ activity, farms, crops, defaults = {}, onSuccess }) {
  if (!farms.length) { toast('Add a farm first.', 'error'); window.location.hash = '#/farms?new=1'; return; }
  formModal({
    title: activity ? 'Edit activity' : 'Schedule Activity',
    submitLabel: activity ? 'Save changes' : 'Schedule Activity',
    successMessage: activity ? 'Activity updated.' : 'Activity scheduled.',
    values: activity || { scheduled_date: todayIso(), farm_id: farms.length === 1 ? farms[0].id : '', ...defaults },
    fields: [
      { name: 'category', label: 'Type of activity', type: 'select', required: true, options: options('activity_category'), placeholder: 'Select type' },
      { name: 'title', label: 'What needs to be done', required: true, placeholder: 'e.g. Top-dress maize with CAN' },
      { name: 'farm_id', label: 'Farm', type: 'select', required: true, options: farmOptions(farms), placeholder: 'Select a farm' },
      { name: 'crop_id', label: 'Crop', type: 'select', options: cropOptions(crops, (c) => c.status !== 'harvested' || (activity && activity.crop_id === c.id)), placeholder: 'Whole farm (no specific crop)' },
      { name: 'scheduled_date', label: 'Date', type: 'date', required: true },
      { name: 'notes', label: 'Notes', type: 'textarea', full: true, placeholder: 'e.g. Hire 2 workers.' },
    ],
    onReady(form) {
      // Suggest a title from the activity type if the farmer has not typed one.
      form.elements.category.addEventListener('change', () => {
        if (!form.elements.title.value.trim()) form.elements.title.value = label('activity_category', form.elements.category.value);
      });
    },
    onSubmit: (v) => (activity ? api.put(`/activities/${activity.id}`, v) : api.post('/activities', v)),
    onSuccess,
  });
}

async function setDone(a, done, onDone) {
  try {
    await api.patch(`/activities/${a.id}/status`, { status: done ? 'completed' : 'pending' });
    toast(done ? 'Marked as done.' : 'Marked as not done.');
    onDone();
  } catch (err) { toast(err.message, 'error'); }
}

function monthGrid(monthIso, events) {
  const [y, m] = monthIso.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const startOffset = (first.getDay() + 6) % 7; // weeks start on Monday
  const start = new Date(y, m - 1, 1 - startOffset);
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const byDate = {};
  for (const e of events) (byDate[e.date] = byDate[e.date] || []).push(e);
  const today = todayIso();
  let html = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<div class="cal-head" aria-hidden="true">${d}</div>`).join('');
  const cells = Math.ceil((startOffset + new Date(y, m, 0).getDate()) / 7) * 7;
  for (let i = 0; i < cells; i += 1) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const key = iso(d);
    const list = byDate[key] || [];
    const other = d.getMonth() !== m - 1;
    const items = list.slice(0, 3).map((e) => {
      const cls = e.type === 'activity' ? `${e.is_overdue ? 'overdue' : ''} ${e.status === 'completed' ? 'completed' : ''}` : e.type;
      const target = e.type === 'activity' ? `data-activity="${e.id}"` : `data-crop="${e.id}"`;
      return `<button type="button" class="cal-event ${cls}" ${target} title="${esc(e.title)} – ${esc(e.farm_name)}">${esc(e.title)}</button>`;
    }).join('');
    html += `<div class="cal-day ${other ? 'other' : ''} ${key === today ? 'today' : ''}" aria-label="${fmt.date(key)}: ${list.length} item${list.length === 1 ? '' : 's'}">
      <span class="cal-num">${d.getDate()}</span>${items}${list.length > 3 ? `<span class="cal-more">+${list.length - 3} more</span>` : ''}</div>`;
  }
  return `<div class="calendar">${html}</div>`;
}

export async function render(ctx) {
  const q = ctx.query;
  const view = q.view === 'calendar' ? 'calendar' : 'list';
  const status = q.status || 'upcoming';
  const month = /^\d{4}-\d{2}$/.test(q.month || '') ? q.month : todayIso().slice(0, 7);
  const lookups = await getLookups();

  let rows = [];
  let events = [];
  if (view === 'list') {
    rows = await api.get(`/activities${qs({ status: status === 'all' ? '' : status, farm_id: q.farm_id, crop_id: q.crop_id })}`);
  } else {
    const [y, m] = month.split('-').map(Number);
    const last = new Date(y, m, 0).getDate();
    events = await api.get(`/activities/calendar${qs({ from: `${month}-01`, to: `${month}-${last}` })}`);
  }
  if (!ctx.isCurrent()) return;

  const go = (patch) => {
    const next = { ...q, ...patch };
    Object.keys(next).forEach((k) => { if (!next[k]) delete next[k]; });
    window.location.hash = `#/activities${qs(next)}`;
  };

  let body;
  if (view === 'list') {
    body = rows.length ? tableHtml({
      caption: 'Farm activities',
      rows,
      columns: [
        { label: 'Date', render: (a) => `<span class="cell-main">${fmt.date(a.scheduled_date)}</span><div class="cell-sub">${a.status === 'pending' ? esc(relativeDay(a.scheduled_date)) : `Done ${fmt.date(a.completed_date)}`}</div>` },
        { label: 'Activity', render: (a) => `<span class="cell-main">${esc(a.title)}</span><div class="cell-sub">${esc(label('activity_category', a.category))}</div>${recordedBy(a)}` },
        { label: 'Farm / crop', render: (a) => `${esc(a.farm_name)}${a.crop_name ? `<div class="cell-sub">${esc(a.crop_name)}</div>` : ''}` },
        { label: 'Status', render: (a) => activityBadge(a) },
        {
          label: 'Actions', cls: 'actions', render: (a) => `<div class="btn-group" style="justify-content:flex-end">
          ${a.status === 'pending'
    ? `<button class="btn btn-secondary btn-sm" data-done="${a.id}">${icon('check')} Mark done</button>`
    : `<button class="btn btn-ghost btn-sm" data-undo="${a.id}">${icon('undo')} Undo</button>`}
          <button class="btn btn-ghost btn-sm" data-edit="${a.id}">${icon('edit')} Edit</button>
          <button class="btn btn-ghost btn-sm" data-delete="${a.id}" style="color:var(--danger)">${icon('trash')} Delete</button></div>`,
        },
      ],
    }) : emptyHtml({
      iconName: 'calendar',
      title: status === 'overdue' ? 'Nothing overdue' : status === 'completed' ? 'No completed activities' : 'No activities here',
      text: 'Schedule land preparation, planting, weeding, spraying and other farm work.',
      action: `<button class="btn btn-primary" data-add>${icon('plus')} Schedule Activity</button>`,
    });
  } else {
    const [y, m] = month.split('-').map(Number);
    const prev = new Date(y, m - 2, 1); const next = new Date(y, m, 1);
    const ym = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const title = new Date(y, m - 1, 1).toLocaleDateString('en-KE', { month: 'long', year: 'numeric' });
    body = `<div class="toolbar" style="justify-content:space-between;align-items:center">
        <div class="btn-group"><button class="btn btn-secondary btn-sm" data-month="${ym(prev)}" aria-label="Previous month">${icon('left')}</button>
        <button class="btn btn-secondary btn-sm" data-month="${todayIso().slice(0, 7)}">Today</button>
        <button class="btn btn-secondary btn-sm" data-month="${ym(next)}" aria-label="Next month">${icon('right')}</button></div>
        <h2 style="margin:0">${esc(title)}</h2>
        <div class="chart-legend" aria-label="Legend"><span><span class="badge badge-green">Activity</span></span><span><span class="badge badge-gold">Planting</span></span><span><span class="badge" style="background:#e9e3f5;color:#4b2f7a">Expected harvest</span></span><span><span class="badge badge-red">Overdue</span></span></div>
      </div>
      ${monthGrid(month, events)}
      <div class="card-body"><h3>This month</h3>${events.length ? `<ul class="list">${events.map((e) => `<li class="list-item" style="padding-left:0;padding-right:0">
        <span class="nowrap small" style="width:6.5rem">${fmt.date(e.date)}</span>
        <span class="grow"><span class="title">${esc(e.title)}</span> <span class="meta">· ${esc(e.farm_name)}${e.crop_name ? ` · ${esc(e.crop_name)}` : ''}</span></span>
        ${e.type === 'activity' ? activityBadge(e) : `<a class="btn btn-ghost btn-sm" href="#/crops/${e.id}">View crop</a>`}</li>`).join('')}</ul>` : '<p class="muted">Nothing scheduled this month.</p>'}</div>`;
  }

  ctx.el.innerHTML = `
    <div class="page-header"><div><h1>Farm Activities</h1><p>Plan farm work and keep track of what is done.</p></div>
      <button class="btn btn-primary" data-add>${icon('plus')} Schedule Activity</button></div>
    <section class="card">
      <div class="toolbar" style="justify-content:space-between">
        <div class="tabs" role="tablist" aria-label="View">
          <button class="tab" role="tab" aria-selected="${view === 'list'}" data-view="list">${icon('list')} List</button>
          <button class="tab" role="tab" aria-selected="${view === 'calendar'}" data-view="calendar">${icon('calendar')} Calendar</button>
        </div>
        ${view === 'list' ? `<div class="tabs" role="tablist" aria-label="Filter by status">
          ${[['upcoming', 'Upcoming'], ['overdue', 'Overdue'], ['completed', 'Done'], ['all', 'All']].map(([v, t]) => `<button class="tab" role="tab" aria-selected="${status === v}" data-filter="${v}">${t}</button>`).join('')}
        </div>
        <div class="field" style="max-width:220px"><label for="act-farm" class="sr-only">Farm</label><select class="input" id="act-farm"><option value="">All farms</option>${lookups.farms.map((f) => `<option value="${f.id}" ${String(f.id) === q.farm_id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select></div>` : ''}
      </div>
      ${body}
    </section>`;

  const reload = () => ctx.refresh();
  const byId = (id) => rows.find((a) => a.id === Number(id));
  const add = (defaults = {}) => openActivityForm({ farms: lookups.farms, crops: lookups.crops, defaults, onSuccess: reload });
  ctx.el.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => add()));
  ctx.el.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => go({ view: b.dataset.view === 'list' ? '' : 'calendar' })));
  ctx.el.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => go({ status: b.dataset.filter === 'upcoming' ? '' : b.dataset.filter })));
  ctx.el.querySelectorAll('[data-month]').forEach((b) => b.addEventListener('click', () => go({ month: b.dataset.month })));
  const farmSel = ctx.el.querySelector('#act-farm');
  if (farmSel) farmSel.addEventListener('change', () => go({ farm_id: farmSel.value }));
  ctx.el.querySelectorAll('[data-done]').forEach((b) => b.addEventListener('click', () => setDone(byId(b.dataset.done), true, reload)));
  ctx.el.querySelectorAll('[data-undo]').forEach((b) => b.addEventListener('click', () => setDone(byId(b.dataset.undo), false, reload)));
  ctx.el.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openActivityForm({ activity: byId(b.dataset.edit), farms: lookups.farms, crops: lookups.crops, onSuccess: reload })));
  ctx.el.querySelectorAll('[data-delete]').forEach((b) => b.addEventListener('click', () => confirmDelete({ what: 'activity', url: `/activities/${b.dataset.delete}`, onDone: reload })));
  ctx.el.querySelectorAll('[data-crop]').forEach((b) => b.addEventListener('click', () => { window.location.hash = `#/crops/${b.dataset.crop}`; }));
  ctx.el.querySelectorAll('[data-activity]').forEach((b) => b.addEventListener('click', async () => {
    if (ctx.access === 'officer') { window.location.hash = '#/activities?view=list&status=all'; return; } // view only
    const all = await api.get('/activities?status=');
    const a = all.find((x) => x.id === Number(b.dataset.activity));
    if (a) openActivityForm({ activity: a, farms: lookups.farms, crops: lookups.crops, onSuccess: reload });
  }));
  if (q.new) { history.replaceState(null, '', '#/activities'); add(q.crop_id ? { crop_id: q.crop_id, farm_id: lookups.crops.find((c) => String(c.id) === q.crop_id)?.farm_id } : {}); }
}
