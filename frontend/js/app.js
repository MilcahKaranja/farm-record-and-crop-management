// Application shell: navigation, routing, the logged-in user and (for staff) the chosen farmer.
import { api, setFarmer } from './api.js';
import { icon } from './icons.js';
import { esc, initials, label, parseHash } from './utils.js';
import { closeModal, emptyHtml, errorHtml, loadingHtml, toast } from './ui.js';
import * as dashboard from './pages/dashboard.js';
import * as farms from './pages/farms.js';
import * as crops from './pages/crops.js';
import * as activities from './pages/activities.js';
import * as inputs from './pages/inputs.js';
import * as expenses from './pages/expenses.js';
import * as harvests from './pages/harvests.js';
import * as reports from './pages/reports.js';
import * as profile from './pages/profile.js';
import * as advice from './pages/advice.js';
import * as sharing from './pages/sharing.js';
import * as overview from './pages/overview.js';

// workspace: the page shows one farmer's records (the user's own, or a farmer who shared them).
const PAGES = {
  overview: { page: overview, icon: 'home', workspace: false },
  dashboard: { page: dashboard, icon: 'dashboard', workspace: true },
  farms: { page: farms, icon: 'farm', workspace: true },
  crops: { page: crops, icon: 'crop', workspace: true },
  activities: { page: activities, icon: 'calendar', workspace: true },
  inputs: { page: inputs, icon: 'input', workspace: true },
  expenses: { page: expenses, icon: 'wallet', workspace: true },
  harvests: { page: harvests, icon: 'harvest', workspace: true },
  reports: { page: reports, icon: 'report', workspace: true },
  advice: { page: advice, icon: 'message', workspace: true },
  sharing: { page: sharing, icon: 'users', workspace: false },
  profile: { page: profile, icon: 'user', workspace: false },
};

const FARMER_NAV = [['dashboard', 'Dashboard'], ['farms', 'My Farms'], ['crops', 'Crop Management'], ['activities', 'Farm Activities'],
  ['inputs', 'Input Records'], ['expenses', 'Expenses'], ['harvests', 'Harvest Records'], ['reports', 'Reports'],
  ['advice', 'Advice'], ['sharing', 'Sharing'], ['profile', 'My Profile']];
const STAFF_NAV = [['dashboard', 'Farmer Dashboard'], ['farms', 'Farms'], ['crops', 'Crop Management'], ['activities', 'Farm Activities'],
  ['inputs', 'Input Records'], ['expenses', 'Expenses'], ['harvests', 'Harvest Records'], ['reports', 'Reports'], ['advice', 'Advice']];
const ACCESS_BY_ROLE = { farmer: 'owner', supervisor: 'supervisor', extension_officer: 'officer' };

// Pages whose "?new=1" form a role may not open (the server refuses the save anyway).
const NO_CREATE = { supervisor: ['farms', 'crops', 'advice'], officer: ['farms', 'crops', 'activities', 'inputs', 'expenses', 'harvests'], owner: ['advice'] };

const appEl = document.getElementById('app');
const content = document.getElementById('content');
const bar = document.getElementById('workspace-bar');
const state = { user: null, farmers: [], farmer: null, titles: {} };

const isStaff = () => state.user && state.user.role !== 'farmer';
const access = () => ACCESS_BY_ROLE[state.user.role];
const storeKey = () => `shamba.farmer.${state.user.id}`;

document.querySelectorAll('[data-icon]').forEach((el) => { el.innerHTML = icon(el.dataset.icon); });

const navLink = ([path, text]) => `<li><a href="#/${path}" data-path="${path}">${icon(PAGES[path].icon)}<span>${text}</span></a></li>`;

function renderNav() {
  const nav = document.getElementById('nav');
  const list = isStaff() ? STAFF_NAV : FARMER_NAV;
  state.titles = Object.fromEntries([...list, ['overview', 'My Dashboard'], ['profile', 'My Profile'], ['sharing', 'Sharing']]);
  if (!isStaff()) { nav.innerHTML = FARMER_NAV.map(navLink).join(''); return; }
  const choose = state.farmers.length
    ? `<select class="input" id="farmer-select" aria-label="Farmer whose records you are working on">
        ${state.farmer ? '' : '<option value="">Choose a farmer…</option>'}
        ${state.farmers.map((f) => `<option value="${f.user_id}" ${state.farmer && state.farmer.user_id === f.user_id ? 'selected' : ''}>${esc(f.full_name)}</option>`).join('')}
      </select>`
    : '<p class="nav-note">No farmer has shared records with you yet.</p>';
  nav.innerHTML = `${navLink(['overview', 'My Dashboard'])}
    <li class="nav-section"><label for="farmer-select">Farmer records</label>${choose}</li>
    ${state.farmer ? STAFF_NAV.map(navLink).join('') : ''}
    <li class="nav-divider" role="separator"></li>${navLink(['profile', 'My Profile'])}`;
  const sel = document.getElementById('farmer-select');
  if (sel) sel.addEventListener('change', () => chooseFarmer(sel.value, true));
}

/** Staff: switch to another farmer's records. */
function chooseFarmer(id, go, hash = '#/dashboard') {
  state.farmer = state.farmers.find((f) => String(f.user_id) === String(id)) || null;
  setFarmer(state.farmer ? state.farmer.user_id : null);
  if (state.farmer) localStorage.setItem(storeKey(), String(state.farmer.user_id)); else localStorage.removeItem(storeKey());
  renderNav();
  if (go) {
    if (window.location.hash === hash) route(); else window.location.hash = hash;
  }
}

async function loadFarmers() {
  state.farmers = await api.get('/access');
  const saved = state.farmer ? state.farmer.user_id : localStorage.getItem(storeKey());
  chooseFarmer(state.farmers.some((f) => String(f.user_id) === String(saved)) ? saved : null, false);
}

function renderUser() {
  const u = state.user;
  document.getElementById('user-chip').innerHTML = `<span class="avatar" aria-hidden="true">${esc(initials(u.full_name))}</span>
    <span><span class="name">${esc(u.full_name)}</span><br><span class="role">${esc(label('role', u.role))}</span></span>`;
}

function renderBar(base) {
  const show = isStaff() && state.farmer && PAGES[base].workspace;
  bar.hidden = !show;
  if (!show) { bar.innerHTML = ''; return; }
  bar.innerHTML = `${icon(access() === 'officer' ? 'eye' : 'users')}
    <span><strong>${esc(state.farmer.full_name)}'s records</strong> (${esc(state.farmer.location)}) · ${esc(label('access', access()))}</span>`;
}

function setMenu(open) {
  appEl.classList.toggle('nav-open', open);
  document.getElementById('menu-btn').setAttribute('aria-expanded', String(open));
}
document.getElementById('menu-btn').addEventListener('click', () => setMenu(!appEl.classList.contains('nav-open')));
document.getElementById('sidebar-backdrop').addEventListener('click', () => setMenu(false));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });

document.getElementById('logout-btn').addEventListener('click', async () => {
  try { await api.post('/auth/logout'); } catch { /* ignore */ }
  window.location.href = '/login?loggedout=1';
});

function chooseFarmerHtml() {
  return emptyHtml({
    iconName: 'users',
    title: state.farmers.length ? 'Choose a farmer first' : 'No farmer has shared records with you yet',
    text: state.farmers.length
      ? 'Pick a farmer in the menu, or open one from your dashboard, to see their records.'
      : `Ask a farmer to open Sharing in their account and add your email (${state.user.email}).`,
    action: '<a class="btn btn-secondary btn-sm" href="#/overview">Go to my dashboard</a>',
  });
}

let renderToken = 0;
async function route() {
  closeModal();
  setMenu(false);
  const { path, query } = parseHash();
  const home = isStaff() ? 'overview' : 'dashboard';
  const base = path[0] || home;
  const def = PAGES[base];
  const allowed = def && state.titles[base] && (base !== 'overview' || isStaff());
  if (!allowed) { window.location.hash = `#/${home}`; return; }

  const level = access();
  if (query.new && (NO_CREATE[level] || []).includes(base)) delete query.new;
  document.body.dataset.access = level;
  document.body.dataset.page = base;

  document.querySelectorAll('#nav a').forEach((a) => {
    if (a.dataset.path === base) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  const title = state.titles[base];
  document.getElementById('crumb').textContent = isStaff() && state.farmer && def.workspace ? `${state.farmer.full_name} · ${title}` : title;
  document.title = `${title} · Shamba Records`;
  renderBar(base);

  const token = ++renderToken;
  if (isStaff() && def.workspace && !state.farmer) {
    content.innerHTML = chooseFarmerHtml();
    return;
  }
  content.innerHTML = loadingHtml();
  const ctx = {
    el: content,
    params: path.slice(1),
    query,
    user: state.user,
    access: level,
    // The farmer whose records are shown: the user, or the farmer a staff member chose.
    farmer: isStaff() ? (state.farmer && { id: state.farmer.user_id, full_name: state.farmer.full_name, location: state.farmer.location }) : state.user,
    farmers: state.farmers,
    openFarmer: (id, hash) => chooseFarmer(id, true, hash || undefined),
    reloadFarmers: async () => { await loadFarmers(); },
    setUser: (u) => { state.user = u; renderUser(); },
    refresh: () => route(),
    isCurrent: () => token === renderToken,
  };
  try {
    await def.page.render(ctx);
  } catch (err) {
    if (token !== renderToken) return;
    console.error(err);
    content.innerHTML = errorHtml(err.message || 'Unexpected error.');
    const retry = content.querySelector('[data-retry]');
    if (retry) retry.addEventListener('click', route);
  }
  if (token === renderToken) content.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

async function start() {
  try {
    const { user } = await api.get('/auth/me');
    state.user = user;
    renderUser();
    if (isStaff()) await loadFarmers(); else renderNav();
  } catch (err) {
    if (err && err.status !== 401) toast(err.message, 'error');
    return; // api.js redirects to /login on 401
  }
  document.querySelector('.brand').setAttribute('href', isStaff() ? '#/overview' : '#/dashboard');
  if (!window.location.hash) window.location.hash = isStaff() ? '#/overview' : '#/dashboard';
  window.addEventListener('hashchange', route);
  route();
}

window.addEventListener('unhandledrejection', (e) => {
  if (e.reason && e.reason.message) toast(e.reason.message, 'error');
});

start();
