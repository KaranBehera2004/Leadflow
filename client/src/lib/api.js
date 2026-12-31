const BASE = (import.meta.env.VITE_API_URL || 'https://leadflow-api-z5do.onrender.com/api/v1').replace(/\/$/, '');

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
/** Where a person's profile photo is shown from (`photo`, as the API gives it with the person). */
export const photoUrl = (photo) => `${BASE}/shared/photo/${photo}`;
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

// keepalive: the request still goes when the page is closing (a call hangs up as the tab closes).
async function request(path, { method = 'GET', body, query, business, raw, file, keepalive } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (file) headers['Content-Type'] = file.type;
  if (token) headers.Authorization = `Bearer ${token}`;
  const workspace = business || businessId;
  if (workspace) headers['X-Business-Id'] = workspace;
  let response;
  // A dropped connection is tried again for reads (twice, after 1 s and 3 s); a change is never sent twice.
  for (let attempt = 0; ; attempt += 1) {
    try {
      response = await fetch(`${BASE}${path}${queryString(query)}`, { method, headers, body: file || (body === undefined ? undefined : JSON.stringify(body)), ...(keepalive ? { keepalive: true } : {}) });
      break;
    } catch {
      if (method !== 'GET' || attempt >= 2) throw new ApiError('Could not connect to the server. Check your internet connection and try again.', 0);
      await new Promise((resolve) => { setTimeout(resolve, attempt ? 3000 : 1000); });
    }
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

/** The file name a response suggests: the UTF-8 one when given (filename*), else the plain one. */
function fileNameOf(response, fallbackName) {
  const header = response.headers.get('Content-Disposition') || '';
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1];
  if (utf8) {
    try { return decodeURIComponent(utf8); } catch { /* fall back to the plain name */ }
  }
  return /filename="([^"]+)"/.exec(header)?.[1] || fallbackName;
}

async function download(path, query, fallbackName) {
  const response = await request(path, { query, raw: true });
  const blob = await response.blob();
  const name = fileNameOf(response, fallbackName);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A PDF from the API as a Blob (for the previews), sent `body` with POST, else a GET. */
async function pdfBlob(path, body) {
  const response = await request(path, body === undefined ? { raw: true } : { method: 'POST', body, raw: true });
  return response.blob();
}

/** An image the business uploaded, as an object URL (or null when there is none). */
async function imageUrl(path) {
  try {
    const response = await request(path, { raw: true });
    return URL.createObjectURL(await response.blob());
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}

export const api = {
  setupStatus: () => get('/auth/setup-status'),
  bootstrap: (body) => post('/auth/bootstrap', body),
  login: (email, password) => post('/auth/login', { email, password }),
  forgotPassword: (email) => post('/auth/forgot-password', { email }),
  openResetLink: (token) => post('/auth/reset-password/check', { token }),
  resetPassword: (token, password) => post('/auth/reset-password', { token, password }),
  me: () => get('/auth/me'),
  updateMe: (body) => patch('/auth/me', body),
  changePassword: (body) => post('/auth/password', body),

  platform: {
    get: () => get('/platform'),
    update: (body) => patch('/platform', body),
    testGst: (gstin) => post('/platform/gst-test', { gstin }),
    // Where the links of "Forgot password?" come from. chosen: { business, sender }, or null for each business's own.
    passwordEmail: () => get('/platform/password-email'),
    choosePasswordEmail: (chosen) => put('/platform/password-email', { chosen }),
    testPasswordEmail: (chosen) => post('/platform/password-email/test', { chosen }),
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
    handover: (id, business) => get(`/users/${id}/handover`, undefined, { business }),
    remove: (id, body, business) => request(`/users/${id}`, { method: 'DELETE', body, business }),
  },
  // Profile photos added in LeadFlow, as a picture file (lib/photo.js): the person's own, or a team member's.
  photos: {
    saveMine: (file) => request('/auth/me/photo', { method: 'PUT', file }),
    removeMine: () => del('/auth/me/photo'),
    save: (id, file, business) => request(`/users/${id}/photo`, { method: 'PUT', file, business }),
    remove: (id, business) => del(`/users/${id}/photo`, { business }),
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
    remove: (id, reason) => request(`/leads/${id}`, { method: 'DELETE', body: { reason } }),
    exportCsv: (query) => download('/leads/export', { tz: tz(), ...query }, 'leads.csv'),
  },
  discounts: {
    list: (query) => get('/discounts', query),
    summary: () => get('/discounts/summary'),
    review: (id, action, note = '') => post(`/discounts/lead/${id}/${action}`, { note }),
  },
  quotations: {
    list: (query) => get('/quotations', query),
    summary: () => get('/quotations/summary'),
    start: (leadId) => post(`/quotations/lead/${leadId}`),
    update: (leadId, body) => patch(`/quotations/lead/${leadId}`, body),
    submit: (leadId, note) => post(`/quotations/lead/${leadId}/submit`, { note }),
    approve: (leadId, note) => post(`/quotations/lead/${leadId}/approve`, { note }),
    sendBack: (leadId, note) => post(`/quotations/lead/${leadId}/changes`, { note }),
    withdraw: (leadId) => post(`/quotations/lead/${leadId}/withdraw`),
    revise: (leadId) => post(`/quotations/lead/${leadId}/revise`),
    preview: (leadId, draft) => pdfBlob(`/quotations/lead/${leadId}/preview`, draft || {}),
    download: (leadId, revision) => download(`/quotations/lead/${leadId}/pdf`, revision === undefined ? undefined : { revision }, 'quotation.pdf'),
    designPreview: (design, catalog) => pdfBlob('/quotations/design-preview', { design, catalog }),
    asset: (kind) => imageUrl(`/quotations/assets/${kind}`),
    uploadAsset: (kind, file) => request(`/quotations/assets/${kind}`, { method: 'PUT', file }),
    removeAsset: (kind) => del(`/quotations/assets/${kind}`),
  },
  whatsapp: {
    get: () => get('/whatsapp'),
    connect: (apiKey) => post('/whatsapp/connect', { apiKey }),
    check: () => post('/whatsapp/check'),
    update: (body) => patch('/whatsapp', body),
    disconnect: () => del('/whatsapp'),
    templates: (purpose) => get('/whatsapp/templates', purpose ? { for: purpose } : undefined),
    send: (leadId, body) => post(`/whatsapp/lead/${leadId}/send`, body),
    saveFields: (templateId, body) => put(`/whatsapp/templates/${encodeURIComponent(templateId)}/fields`, body),
    team: () => get('/whatsapp/team'),
    // WhatsApp calls from a lead or a customer (kind: 'lead' | 'customer'), components/WhatsAppCall.jsx.
    call: {
      setup: (kind, id, to) => get(`/whatsapp/call/${kind}/${id}`, to ? { to } : undefined),
      ask: (kind, id, body) => post(`/whatsapp/call/${kind}/${id}/permission`, body),
      start: (kind, id, body) => post(`/whatsapp/call/${kind}/${id}/start`, body),
      follow: (kind, id, callId, key, to) => get(`/whatsapp/call/${kind}/${id}/${callId}`, { key, to }),
      end: (kind, id, callId, body, options) => post(`/whatsapp/call/${kind}/${id}/${callId}/end`, body, options),
    },
  },
  email: {
    get: () => get('/email'),
    connect: (body) => post('/email/connect', body),
    check: () => post('/email/check'),
    update: (body) => patch('/email', body),
    disconnect: () => del('/email'),
    senders: () => get('/email/senders'),
    saveTemplates: (templates) => put('/email/templates', { templates }),
    // A PNG, or { link, width, height } (lib/logo.js).
    saveLogo: (logo) => (logo instanceof Blob ? request('/email/logo', { method: 'PUT', file: logo }) : put('/email/logo', logo)),
    removeLogo: () => del('/email/logo'),
    logoUrl: (logo) => logo.link || `${BASE}/shared/email-logo/${logo.id}.png`,
    test: (body) => post('/email/test', body),
    newLeadExample: () => get('/email/new-lead'),
    // kind: 'lead' | 'customer'.
    send: (kind, id, body) => post(`/email/${kind}/${id}/send`, body),
    message: (id, check) => get(`/email/messages/${id}`, check ? { check: 1 } : undefined),
    forCustomer: (id) => get(`/email/customer/${id}`),
  },
  // The key HRMS reads this business with (Settings → HRMS). create answers with the key itself, once.
  hrms: {
    get: () => get('/hrms/key'),
    create: () => post('/hrms/key'),
    remove: () => del('/hrms/key'),
  },
  deletedLeads: {
    list: (query) => get('/deleted-leads', query),
    count: () => get('/deleted-leads/count'),
    get: (id) => get(`/deleted-leads/${id}`),
    restore: (ids) => post('/deleted-leads/restore', { ids }),
    purge: (ids) => post('/deleted-leads/purge', { ids }),
  },
  dashboard: (period) => get('/dashboard', { tz: tz(), period }),
  reports: (query) => get('/dashboard/reports', { tz: tz(), ...query }),
};
