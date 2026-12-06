const { HttpError } = require('../utils/errors');

function validate(schemas = {}) {
  return (req, res, next) => {
    const parsed = {};
    const issues = [];
    for (const key of ['params', 'query', 'body']) {
      if (!schemas[key]) continue;
      const result = schemas[key].safeParse(req[key] || {});
      if (!result.success) {
        issues.push(...result.error.issues.map((issue) => ({
          field: [key, ...issue.path].join('.'),
          message: issue.message,
        })));
      } else parsed[key] = result.data;
    }
    if (issues.length) return next(new HttpError(422, 'VALIDATION_ERROR', 'Request validation failed', issues));
    for (const [key, value] of Object.entries(parsed)) {
      Object.defineProperty(req, key, { value, writable: true, configurable: true, enumerable: true });
    }
    return next();
  };
}

module.exports = { validate };
