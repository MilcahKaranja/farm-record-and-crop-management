'use strict';
/** Consistent success response: { success: true, data } */
function ok(res, data, status = 200) {
  return res.status(status).json({ success: true, data });
}
module.exports = { ok };
