// Login and registration pages.
import { api, ApiError } from './api.js';
import { icon } from './icons.js';
import { esc } from './utils.js';

document.querySelectorAll('[data-icon]').forEach((el) => { el.innerHTML = icon(el.dataset.icon); });

document.querySelectorAll('[data-toggle]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const input = document.getElementById(btn.dataset.toggle);
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.textContent = show ? 'Hide' : 'Show';
    btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  });
});

const notice = document.getElementById('notice');
const params = new URLSearchParams(window.location.search);
if (params.get('expired')) notice.innerHTML = '<div class="form-alert info">Your session ended. Please log in again.</div>';
if (params.get('loggedout')) notice.innerHTML = '<div class="form-alert info">You have been logged out.</div>';

function showErrors(form, message, fields = {}) {
  form.querySelectorAll('.error-text').forEach((e) => { e.textContent = ''; });
  form.querySelectorAll('[aria-invalid]').forEach((e) => e.removeAttribute('aria-invalid'));
  notice.innerHTML = '';
  let first = null;
  for (const [name, msg] of Object.entries(fields)) {
    const err = document.getElementById(`f-${name}-err`);
    const input = form.elements[name];
    if (err) err.textContent = msg;
    if (input) { input.setAttribute('aria-invalid', 'true'); first = first || input; }
  }
  if (message && !Object.keys(fields).length) notice.innerHTML = `<div class="form-alert error" role="alert">${esc(message)}</div>`;
  if (first) first.focus();
}

function required(form, names, labels) {
  const errors = {};
  for (const n of names) if (!form.elements[n].value.trim()) errors[n] = `${labels[n]} is required.`;
  return errors;
}

async function submit(form, url, body, btnText) {
  const btn = form.querySelector('button[type=submit]');
  btn.disabled = true;
  btn.textContent = 'Please wait…';
  try {
    await api.post(url, body);
    window.location.href = '/';
  } catch (err) {
    btn.disabled = false;
    btn.textContent = btnText;
    showErrors(form, err.message, err instanceof ApiError ? err.fields : {});
  }
}

const loginForm = document.getElementById('login-form');
if (loginForm) {
  loginForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const errors = required(loginForm, ['email', 'password'], { email: 'Email address', password: 'Password' });
    if (Object.keys(errors).length) return showErrors(loginForm, '', errors);
    submit(loginForm, '/auth/login', { email: loginForm.elements.email.value.trim(), password: loginForm.elements.password.value }, 'Log in');
  });
}

const regForm = document.getElementById('register-form');
if (regForm) {
  regForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const labels = { full_name: 'Full name', email: 'Email address', phone: 'Phone number', location: 'Location', password: 'Password' };
    const errors = required(regForm, Object.keys(labels), labels);
    const pw = regForm.elements.password.value;
    if (!errors.password && (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw))) {
      errors.password = 'Password must be at least 8 characters and include a letter and a number.';
    }
    if (Object.keys(errors).length) return showErrors(regForm, '', errors);
    const body = {};
    for (const n of ['full_name', 'email', 'phone', 'location', 'role']) body[n] = regForm.elements[n].value.trim();
    body.password = pw;
    submit(regForm, '/auth/register', body, 'Create account');
  });
}
