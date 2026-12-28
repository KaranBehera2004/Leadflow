export function notFound(req, res) {
  return res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
}

export function errorHandler(error, req, res, next) { // eslint-disable-line no-unused-vars
  if (error.name === 'VersionError') return res.status(409).json({ message: 'This lead changed while you were working. Reload it and try again.' });
  if (error.name === 'ValidationError') {
    const details = Object.values(error.errors).map((item) => item.message);
    return res.status(400).json({ message: details[0] || 'Some details are not valid.', details });
  }
  if (error.name === 'CastError') return res.status(400).json({ message: `"${error.value}" is not a valid value for ${error.path}.` });
  if (error.code === 11000) {
    const field = Object.keys(error.keyPattern || error.keyValue || {}).find((key) => key !== 'business') || 'value';
    const label = { email: 'email address', gstin: 'GST number', slug: 'business name', number: 'lead number' }[field] || field;
    return res.status(409).json({ message: `That ${label} is already in use.` });
  }
  if (error.type === 'entity.parse.failed') return res.status(400).json({ message: 'The request was not valid JSON.' });
  if (error.type === 'entity.too.large') return res.status(413).json({ message: 'This is too large to send. Use smaller files.' });
  const status = error.statusCode || 500;
  if (status >= 500) console.error(error);
  return res.status(status).json({ message: status >= 500 ? 'Something went wrong on the server. Please try again.' : error.message, ...(error.extra || {}) });
}
