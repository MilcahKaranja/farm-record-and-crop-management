// Advice: extension officers write recommendations for a farmer; the farmer reads them.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { esc, fmt } from '../utils.js';
import { confirmDelete, cropOptions, emptyHtml, formModal, getLookups } from '../ui.js';

function openAdviceForm({ item, crops, onSuccess }) {
  formModal({
    title: item ? 'Edit advice' : 'Give advice',
    submitLabel: item ? 'Save changes' : 'Send advice',
    successMessage: item ? 'Advice updated. The farmer will see it as new.' : 'Advice sent to the farmer.',
    values: item || {},
    intro: 'Advice is shown on the farmer’s dashboard until they mark it as read.',
    fields: [
      { name: 'title', label: 'Subject', required: true, full: true, maxLength: 120, placeholder: 'e.g. Top-dress the maize now' },
      { name: 'crop_id', label: 'About which crop?', type: 'select', options: cropOptions(crops), placeholder: 'General advice (no crop)', full: true },
      { name: 'message', label: 'Advice', type: 'textarea', required: true, full: true, maxLength: 2000, placeholder: 'What should the farmer do, and why?' },
    ],
    onSubmit: (v) => (item ? api.put(`/advice/${item.id}`, v) : api.post('/advice', v)),
    onSuccess,
  });
}

export async function render(ctx) {
  const officer = ctx.access === 'officer';
  const owner = ctx.access === 'owner';
  const [data, lookups] = await Promise.all([api.get('/advice'), officer ? getLookups() : Promise.resolve({ crops: [] })]);
  if (!ctx.isCurrent()) return;
  const rows = data.rows;

  const card = (a) => {
    const mine = officer && a.officer_id === ctx.user.id;
    const unread = !Number(a.is_read);
    return `<article class="card card-body advice ${unread ? 'unread' : ''}">
      <div class="advice-head">
        <span class="dot-icon gold">${icon('message')}</span>
        <div class="grow"><h2>${esc(a.title)}</h2>
          <p class="meta">From ${esc(a.officer_name)}${a.officer_phone ? ` (${esc(a.officer_phone)})` : ''} · ${fmt.date(String(a.created_at).slice(0, 10))}
          ${a.crop_name ? ` · About <a href="#/crops/${a.crop_id}">${esc(a.crop_name)}</a>${a.farm_name ? ` on ${esc(a.farm_name)}` : ''}` : ''}</p></div>
        ${unread ? '<span class="badge badge-gold">New</span>' : '<span class="badge badge-grey">Read</span>'}
      </div>
      <p class="advice-text">${esc(a.message)}</p>
      <div class="btn-group">
        ${owner ? `<button class="btn btn-secondary btn-sm" data-read="${a.id}" data-value="${unread ? 'true' : 'false'}">${icon(unread ? 'check' : 'undo')} ${unread ? 'Mark as read' : 'Mark as unread'}</button>` : ''}
        ${mine ? `<button class="btn btn-ghost btn-sm" data-edit-advice="${a.id}">${icon('edit')} Edit</button>
          <button class="btn btn-ghost btn-sm" data-del-advice="${a.id}" style="color:var(--danger)">${icon('trash')} Delete</button>` : ''}
      </div></article>`;
  };

  const intro = owner ? 'Recommendations from the extension officers you share your records with.'
    : officer ? `Your recommendations for ${esc(ctx.farmer.full_name)}, based on their records.`
      : `Advice that extension officers gave ${esc(ctx.farmer.full_name)}. Use it to plan farm work.`;

  ctx.el.innerHTML = `
    <div class="page-header"><div><h1>Advice</h1><p>${intro}</p></div>
      ${officer ? `<button class="btn btn-primary" data-new-advice>${icon('plus')} Give advice</button>` : ''}</div>
    <div class="stack">
      ${owner && data.unread ? `<div class="notice success">${icon('bell')}<span>You have ${data.unread} unread piece${data.unread === 1 ? '' : 's'} of advice.</span></div>` : ''}
      ${rows.length ? rows.map(card).join('') : `<section class="card">${emptyHtml({
    iconName: 'message', title: 'No advice yet',
    text: owner ? 'Share your records with an extension officer (see Sharing) to receive advice here.'
      : officer ? 'Review the farmer’s crops, costs and harvests, then send your recommendations.' : 'Advice from extension officers will appear here.',
    action: owner ? '<a class="btn btn-secondary btn-sm" href="#/sharing">Open Sharing</a>' : '',
  })}</section>`}
    </div>`;

  const byId = (id) => rows.find((r) => r.id === Number(id));
  const newBtn = ctx.el.querySelector('[data-new-advice]');
  if (newBtn) newBtn.addEventListener('click', () => openAdviceForm({ crops: lookups.crops, onSuccess: ctx.refresh }));
  ctx.el.querySelectorAll('[data-edit-advice]').forEach((b) => b.addEventListener('click', () => openAdviceForm({ item: byId(b.dataset.editAdvice), crops: lookups.crops, onSuccess: ctx.refresh })));
  ctx.el.querySelectorAll('[data-del-advice]').forEach((b) => b.addEventListener('click', () => confirmDelete({ what: 'advice', url: `/advice/${b.dataset.delAdvice}`, onDone: ctx.refresh })));
  ctx.el.querySelectorAll('[data-read]').forEach((b) => b.addEventListener('click', async () => {
    await api.patch(`/advice/${b.dataset.read}/read`, { is_read: b.dataset.value === 'true' });
    ctx.refresh();
  }));
}
