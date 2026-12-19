import mongoose from 'mongoose';

export function httpError(statusCode, message, extra = {}) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.extra = extra;
  return error;
}

export const badRequest = (message, extra) => httpError(400, message, extra);
export const forbidden = (message = 'You do not have permission to do this.', extra) => httpError(403, message, extra);
export const notFound = (message = 'Not found.') => httpError(404, message);

export const str = (value, max = 200) => String(value ?? '').trim().slice(0, max);
export const isId = (value) => mongoose.isValidObjectId(value) && String(value).length === 24;
export const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// '' / null / not a number → null; otherwise clamped to [min, max].
export function num(value, { min = 0, max = 1e12 } = {}) {
  if (value === '' || value === null || value === undefined) return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return Math.min(Math.max(parsed, min), max);
}

export function dateOrNull(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export const cleanList = (values, { max = 40, length = 60 } = {}) => [...new Set((Array.isArray(values) ? values : [])
  .map((value) => str(value, length)).filter(Boolean))].slice(0, max);

export const slugKey = (value = '') => String(value).toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/(^_|_$)/g, '').slice(0, 40) || 'stage';

// The client says how far its clock is from UTC (Date#getTimezoneOffset), so "today" means its today.
export function dayRange(tzOffset, date = new Date()) {
  const offset = Number.isFinite(Number(tzOffset)) ? Number(tzOffset) : 0;
  const local = new Date(date.getTime() - offset * 60000);
  const start = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + offset * 60000;
  return { start: new Date(start), end: new Date(start + 86400000) };
}

export function monthStart(tzOffset, date = new Date()) {
  const offset = Number.isFinite(Number(tzOffset)) ? Number(tzOffset) : 0;
  const local = new Date(date.getTime() - offset * 60000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) + offset * 60000);
}

export const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
