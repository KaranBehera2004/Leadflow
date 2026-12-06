const BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5051/api/v1').replace(/\/$/, '');

let token = localStorage.getItem('flowdesk_token') || '';
let businessId = localStorage.getItem('flowdesk_business') || '';
const expiredListeners = new Set();

export class ApiError extends Error {
  constructor(message, status, data = {}) {
    super(message);
    this.status = status;
    this.data = data;
    this.code = data.code;
  }
}

export const hasToken = () => Boolean(token);
export const tz = () => new Date().getTimezoneOffset();
export const onSessionExpired = (listener) => { expiredListeners.add(listener); return () => expiredListeners.delete(listener); };

export function setToken(value) {
  token = value || '';
  if (token) localStorage.setItem('flowdesk_token', token);
  else localStorage.removeItem('flowdesk_token');
}

// The business a Super Admin is working in (everyone else always works in their own).
export function setBusinessId(value) {
  businessId = value || '';
  if (businessId) localStorage.setItem('flowdesk_business', businessId);
  else localStorage.removeItem('flowdesk_business');
}
export const getBusinessId = () => businessId;

const queryString = (query) => {
  const pairs = Object.entries(query || {}).filter(([, value]) => value !== undefined && value !== null && value !== '');
  return pairs.length ? `?${new URLSearchParams(pairs)}` : '';
};

async function request(path, { method = 'GET', body, query, business, raw } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const workspace = business || businessId;
  if (workspace) headers['X-Business-Id'] = workspace;
  let response;
  try {
    response = await fetch(`${BASE}${path}${queryString(query)}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError('Cannot reach the server. Check that the API is running, then try again.', 0);
  }
  if (raw && response.ok) return response;
  const data = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && token) expiredListeners.forEach((listener) => listener(data.message));
    throw new ApiError(data.message || `The request failed (${response.status}).`, response.status, data);
  }
  return data;
}

const get = (path, query, options) => request(path, { query, ...options });
const send = (method) => (path, body, options) => request(path, { method, body, ...options });
const post = send('POST');
const patch = send('PATCH');
const put = send('PUT');
const del = (path, options) => request(path, { method: 'DELETE', ...options });

async function download(path, query, fallbackName) {
  const response = await request(path, { query, raw: true });
  const blob = await response.blob();
  const name = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') || '')?.[1] || fallbackName;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const api = {
  setupStatus: () => get('/auth/setup-status'),
  bootstrap: (body) => post('/auth/bootstrap', body),
  login: (email, password) => post('/auth/login', { email, password }),
  me: () => get('/auth/me'),
  updateMe: (body) => patch('/auth/me', body),
  changePassword: (body) => post('/auth/password', body),

  platform: {
    get: () => get('/platform'),
    update: (body) => patch('/platform', body),
    testGst: (gstin) => post('/platform/gst-test', { gstin }),
    overview: () => get('/dashboard/platform', { tz: tz() }),
  },
  businesses: {
    list: () => get('/businesses'),
    create: (body) => post('/businesses', body),
    get: (id) => get(`/businesses/${id}`),
    update: (id, body) => patch(`/businesses/${id}`, body),
  },
  settings: {
    get: (business) => get('/settings', undefined, { business }),
    update: (body, business) => patch('/settings', body, { business }),
  },
  users: {
    list: (business) => get('/users', undefined, { business }),
    create: (body, business) => post('/users', body, { business }),
    update: (id, body, business) => patch(`/users/${id}`, body, { business }),
  },
  catalog: {
    get: (all = false) => get('/catalog', all ? { all: 1 } : undefined),
    create: (body) => post('/catalog/products', body),
    update: (id, body) => put(`/catalog/products/${id}`, body),
    setVisible: (id, isActive) => patch(`/catalog/products/${id}`, { isActive }),
    remove: (id) => del(`/catalog/products/${id}`),
    reorder: (ids) => post('/catalog/reorder', { ids }),
    loadTemplate: (replace = false) => post('/catalog/template', { template: 'justconnect', replace }),
  },
  customers: {
    list: (query) => get('/customers', query),
    get: (id) => get(`/customers/${id}`),
    create: (body) => post('/customers', body),
    update: (id, body) => patch(`/customers/${id}`, body),
    remove: (id) => del(`/customers/${id}`),
  },
  gst: (gstin) => get(`/gst/${encodeURIComponent(gstin)}`),
  leads: {
    list: (query) => get('/leads', { tz: tz(), ...query }),
    get: (id) => get(`/leads/${id}`),
    create: (body) => post('/leads', body),
    update: (id, body) => patch(`/leads/${id}`, body),
    log: (id, body) => post(`/leads/${id}/activities`, body),
    remove: (id) => del(`/leads/${id}`),
    exportCsv: (query) => download('/leads/export', { tz: tz(), ...query }, 'leads.csv'),
  },
  dashboard: () => get('/dashboard', { tz: tz() }),
  reports: (query) => get('/dashboard/reports', { tz: tz(), ...query }),
};
