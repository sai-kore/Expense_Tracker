function sendSuccess(res, data, { status = 200, message } = {}) {
  const body = { success: true, data };
  if (message) body.message = message;
  return res.status(status).json(body);
}

function errorBody(code, message, details) {
  const error = { code, message };
  if (details && details.length) error.details = details;
  return { success: false, error };
}

module.exports = { sendSuccess, errorBody };
