const service = require('../services/transactions.service');
const csvService = require('../services/csv.service');
const documentExtractService = require('../services/documentExtract.service');
const { sendSuccess } = require('../utils/response');

const create = async (req, res, next) => {
  try { return sendSuccess(res, await service.createTransaction(req.user.id, req.body), { status: 201 }); }
  catch (err) { return next(err); }
};

const list = async (req, res, next) => {
  try {
    const result = await service.listTransactions(req.user.id, req.query);
    return res.status(200).json({ success: true, data: result.items, pagination: result.pagination });
  } catch (err) { return next(err); }
};

const get = async (req, res, next) => {
  try { return sendSuccess(res, await service.getTransaction(req.user.id, req.params.id)); }
  catch (err) { return next(err); }
};

const update = async (req, res, next) => {
  try { return sendSuccess(res, await service.updateTransaction(req.user.id, req.params.id, req.body)); }
  catch (err) { return next(err); }
};

const remove = async (req, res, next) => {
  try { return sendSuccess(res, await service.deleteTransaction(req.user.id, req.params.id)); }
  catch (err) { return next(err); }
};

const importCsv = async (req, res, next) => {
  try {
    const result = await csvService.importCsv(req.user.id, req.file, req.body || {});
    return sendSuccess(res, result, { status: 201 });
  } catch (err) { return next(err); }
};

const previewCsv = async (req, res, next) => {
  try {
    const result = await csvService.previewCsv(req.file, req.body || {}, req.user?.id || null);
    return sendSuccess(res, result);
  } catch (err) { return next(err); }
};

const extractDocument = async (req, res, next) => {
  try {
    const result = await documentExtractService.extractDocument(req.user.id, req.file);
    return sendSuccess(res, result);
  } catch (err) { return next(err); }
};

const confirmImport = async (req, res, next) => {
  try {
    const result = await csvService.confirmWizardImport(req.user.id, req.body || {});
    return sendSuccess(res, result, { status: 201 });
  } catch (err) { return next(err); }
};

module.exports = { create, list, get, update, remove, importCsv, previewCsv, extractDocument, confirmImport };
