'use strict';

class HttpError extends Error {
  /**
   * @param {number} status HTTP status code
   * @param {string} message user-facing message
   * @param {object} [fields] per-field validation messages
   */
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

const badRequest = (msg, fields) => new HttpError(400, msg, fields);
const notFound = (what = 'Record') => new HttpError(404, `${what} not found.`);

module.exports = { HttpError, badRequest, notFound };
