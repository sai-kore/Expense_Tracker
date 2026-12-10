const express = require('express');
const multer = require('multer');
const { createAuthMiddleware } = require('../middleware/auth');
const { createCsrfProtect } = require('../middleware/csrfProtect');
const { validate } = require('../middleware/validate');
const validators = require('../validators/transaction.validator');
const controller = require('../controllers/transactions.controller');
const categoryController = require('../controllers/category.controller');
const categoryValidator = require('../validators/category.validator');
const { HttpError } = require('../utils/errors');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 4, parts: 6 },
  fileFilter: (req, file, callback) => {
    if (!file.originalname.toLowerCase().endsWith('.csv')) return callback(new HttpError(422, 'VALIDATION_ERROR', 'Only .csv files are accepted'));
    callback(null, true);
  },
});

function csvUpload(req, res, next) {
  upload.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, 'FILE_TOO_LARGE', 'CSV file cannot exceed 5 MB'));
    if (err instanceof multer.MulterError) return next(new HttpError(422, 'VALIDATION_ERROR', err.message));
    return next(err);
  });
}

const docUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 4, parts: 6 },
  fileFilter: (req, file, callback) => {
    const name = (file.originalname || '').toLowerCase();
    if (!/\.(jpg|jpeg|png|webp|pdf)$/i.test(name)) {
      return callback(new HttpError(422, 'VALIDATION_ERROR', 'Only JPG, PNG, WebP, or PDF files are accepted'));
    }
    return callback(null, true);
  },
});

function documentUpload(req, res, next) {
  docUpload.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, 'FILE_TOO_LARGE', 'Document file cannot exceed 10 MB'));
    if (err instanceof multer.MulterError) return next(new HttpError(422, 'VALIDATION_ERROR', err.message));
    return next(err);
  });
}

function createTransactionRoutes({ env }) {
  const router = express.Router();
  const auth = createAuthMiddleware({ env });
  const csrf = createCsrfProtect(env.FRONTEND_ORIGINS);
  router.post('/category-suggestion', auth, csrf, validate(categoryValidator.suggest), categoryController);
  router.post('/import/preview', auth, csrf, csvUpload, controller.previewCsv);
  router.post('/import/extract', auth, csrf, documentUpload, controller.extractDocument);
  router.post('/import/confirm', auth, csrf, controller.confirmImport);
  router.post('/import', auth, csrf, csvUpload, controller.importCsv);
  router.post('/', auth, csrf, validate(validators.create), controller.create);
  router.get('/', auth, validate(validators.list), controller.list);
  router.get('/:id', auth, validate(validators.get), controller.get);
  router.patch('/:id', auth, csrf, validate(validators.update), controller.update);
  router.delete('/:id', auth, csrf, validate(validators.remove), controller.remove);
  return router;
}

module.exports = createTransactionRoutes;
