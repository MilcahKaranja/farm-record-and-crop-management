// Thin wrapper around fetch for the JSON REST API.
export class ApiError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields || {};
  }
}

// Farm supervisors and extension officers work on one farmer's records at a time.
// The chosen farmer is sent with every request; the server checks it was shared with them.
let farmerId = null;
export function setFarmer(id) { farmerId = id ? Number(id) : null; }
export const currentFarmer = () => farmerId;

async function request(method, url, body) {
  const opts = { method, headers: { Accept: 'application/json' }, credentials: 'same-origin' };
  if (farmerId) opts.headers['X-Farmer-Id'] = String(farmerId);
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(`/api${url}`, opts);
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.');
  }
  let payload = null;
  try { payload = await res.json(); } catch { /* non-JSON response */ }

  if (res.status === 401 && !url.startsWith('/auth/login')) {
    window.location.href = '/login?expired=1';
    throw new ApiError(401, 'Your session has ended. Please log in again.');
  }
  if (!res.ok || !payload || payload.success === false) {
    const err = payload && payload.error ? payload.error : {};
    throw new ApiError(res.status, err.message || 'Something went wrong. Please try again.', err.fields);
  }
  return payload.data;
}

/** Build a query string, skipping empty values. */
export function qs(params = {}) {
  const s = new URLSearchParams();
  if (params.format === 'csv' && farmerId) s.set('farmer_id', farmerId); // download links cannot send headers
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') s.set(k, v);
  const str = s.toString();
  return str ? `?${str}` : '';
}

export const api = {
  get: (url) => request('GET', url),
  post: (url, body) => request('POST', url, body ?? {}),
  put: (url, body) => request('PUT', url, body ?? {}),
  patch: (url, body) => request('PATCH', url, body ?? {}),
  del: (url) => request('DELETE', url),
};
