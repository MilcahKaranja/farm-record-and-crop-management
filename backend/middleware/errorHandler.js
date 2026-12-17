'use strict';
const { HttpError } = require('../utils/httpError');

function notFoundHandler(req, _res, next) {
  next(new HttpError(404, `No API endpoint at ${req.method} ${req.originalUrl}.`));
}

/** Converts errors into a consistent JSON shape: { success:false, error:{ message, fields? } }. */
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, _next) {
  let status = err.status || err.statusCode || 500;
  let message = err.message;
  let fields = err.fields;

  if (err.type === 'entity.parse.failed') { status = 400; message = 'The request body is not valid JSON.'; }
  else if (err.type === 'entity.too.large') { status = 413; message = 'The request is too large.'; }
  else if (err.code === 'ERR_SQLITE_ERROR' && /UNIQUE constraint failed/.test(err.message)) {
    status = 409; message = 'A record with these details already exists.';
  } else if (err.code === 'ERR_SQLITE_ERROR' && /constraint failed/.test(err.message)) {
    status = 400; message = 'The record could not be saved because some values are not allowed.';
  } else if (err.code === 'ER_DUP_ENTRY') {
    // MySQL/MariaDB equivalents of the SQLite constraint errors above.
    status = 409; message = 'A record with these details already exists.';
  } else if (['ER_CHECK_CONSTRAINT_VIOLATED', 'ER_CONSTRAINT_FAILED', 'ER_NO_REFERENCED_ROW_2', 'ER_ROW_IS_REFERENCED_2',
    'ER_DATA_TOO_LONG', 'ER_BAD_NULL_ERROR'].includes(err.code)) {
    status = 400; message = 'The record could not be saved because some values are not allowed.';
  } else if (!(err instanceof HttpError) && status === 500) {
    console.error('[error]', req.method, req.originalUrl, err);
    message = 'Something went wrong on the server. Please try again.';
    fields = undefined;
  }

  res.status(status).json({ success: false, error: { message, ...(fields ? { fields } : {}) } });
}

module.exports = { notFoundHandler, errorHandler };
