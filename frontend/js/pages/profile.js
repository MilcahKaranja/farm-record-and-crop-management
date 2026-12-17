// My Profile: update personal details and change password.
import { api, ApiError } from '../api.js';
import { icon } from '../icons.js';
import { esc, fmt, initials, label } from '../utils.js';
import { fieldHtml, formValues, showErrors, clearErrors, toast } from '../ui.js';

const PROFILE_FIELDS = [
  { name: 'full_name', label: 'Full name', required: true, full: true, autocomplete: 'name' },
  { name: 'email', label: 'Email address', type: 'email', required: true, autocomplete: 'email' },
  { name: 'phone', label: 'Phone number', type: 'tel', required: true, autocomplete: 'tel', placeholder: 'e.g. 0712 345 678' },
  { name: 'location', label: 'Location', required: true, placeholder: 'e.g. Nakuru, Kenya' },
];
const PASSWORD_FIELDS = [
  { name: 'current_password', label: 'Current password', type: 'password', required: true, full: true, autocomplete: 'current-password' },
  { name: 'new_password', label: 'New password', type: 'password', required: true, full: true, autocomplete: 'new-password', hint: 'At least 8 characters, with a letter and a number.' },
];

function bindForm(form, fields, submit) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(form);
    const values = formValues(form);
    const missing = Object.fromEntries(fields.filter((f) => f.required && !values[f.name]).map((f) => [f.name, `${f.label} is required.`]));
    if (Object.keys(missing).length) return showErrors(form, '', missing);
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try { await submit(values); } catch (err) {
      showErrors(form, err.message, err instanceof ApiError ? err.fields : {});
    } finally { btn.disabled = false; }
  });
}

export async function render(ctx) {
  const u = ctx.user;
  ctx.el.innerHTML = `
    <div class="page-header"><div><h1>My Profile</h1><p>${u.role === 'farmer' ? 'Your account details. Your farm records are private unless you share them (see Sharing).' : 'Your account details.'}</p></div></div>
    <div class="grid-3-1">
      <div class="stack">
        <section class="card"><div class="card-header"><h2>Personal details</h2></div>
          <form class="card-body" data-profile novalidate><div class="form-grid">${PROFILE_FIELDS.map((f) => fieldHtml(f, u[f.name])).join('')}
            <div class="field"><span class="label">Account type</span><p style="margin:.35rem 0 0"><strong>${esc(label('role', u.role))}</strong></p>
            <span class="hint">Set when you registered. It decides what you can do with shared records.</span></div></div>
          <div class="form-actions"><button class="btn btn-primary" type="submit">${icon('check')} Save changes</button></div></form></section>
        <section class="card"><div class="card-header"><h2>Change password</h2></div>
          <form class="card-body" data-password novalidate><div class="form-grid">${PASSWORD_FIELDS.map((f) => fieldHtml(f)).join('')}</div>
          <div class="form-actions"><button class="btn btn-primary" type="submit">${icon('lock')} Change password</button></div></form></section>
      </div>
      <aside class="card card-body" style="align-self:start;text-align:center">
        <span class="avatar" style="width:72px;height:72px;font-size:1.5rem;margin:0 auto .75rem" aria-hidden="true">${esc(initials(u.full_name))}</span>
        <h2 style="margin:0">${esc(u.full_name)}</h2>
        <p class="muted" style="margin:.25rem 0 1rem">${esc(label('role', u.role))}</p>
        <p class="small muted" style="margin:0">${icon('pin')} ${esc(u.location)}</p>
        <p class="small muted">Member since ${fmt.date(u.created_at)}</p>
        <button class="btn btn-secondary btn-block" data-logout>${icon('logout')} Log out</button>
      </aside>
    </div>`;

  bindForm(ctx.el.querySelector('[data-profile]'), PROFILE_FIELDS, async (v) => {
    const { user } = await api.put('/auth/profile', v);
    ctx.setUser(user);
    toast('Profile updated.');
    ctx.refresh();
  });
  const pw = ctx.el.querySelector('[data-password]');
  bindForm(pw, PASSWORD_FIELDS, async (v) => {
    await api.put('/auth/password', v);
    pw.reset();
    toast('Password changed. Other devices have been logged out.');
  });
  ctx.el.querySelector('[data-logout]').addEventListener('click', () => document.getElementById('logout-btn').click());
}
