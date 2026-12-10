const crypto = require('crypto');
const path = require('path');
const { Readable } = require('stream');
const csv = require('csv-parser');
const Transaction = require('../models/Transaction');
const ImportBatch = require('../models/ImportBatch');
const Profile = require('../models/Profile');
const SavingsRule = require('../models/SavingsRule');
const { rupeesToPaise } = require('../utils/money');
const { dateRangeForLocalDay, DEFAULT_TIMEZONE } = require('../utils/date');
const { transactionFingerprint } = require('../utils/fingerprint');
const { HttpError } = require('../utils/errors');
const { suggestCategory } = require('./categoryClassifier.service');
const expensesService = require('./expenses.service');

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 10_000;
const MAX_REPORTED_ERRORS = 500;
const REQUIRED_FIELDS = ['date', 'description', 'amount', 'type'];
const ALIASES = {
  date: ['date', 'transactiondate', 'postingdate', 'transdate'],
  description: ['description', 'narration', 'details', 'memo', 'merchant', 'payee'],
  amount: ['amount', 'transactionamount'],
  type: ['type', 'transactiontype', 'direction', 'drcr'],
  category: ['category'],
};
const DATE_FORMATS = new Set(['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY', 'DD-MM-YYYY', 'MM-DD-YYYY']);

function normalizeHeader(value) {
  return String(value || '').replace(/^\uFEFF/, '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function parseCsv(buffer) {
  return new Promise((resolve, reject) => {
    const rows = [];
    let headers = [];
    const parser = csv({ mapHeaders: ({ header }) => header.replace(/^\uFEFF/, '').trim() });
    parser.on('headers', (value) => { headers = value; });
    parser.on('data', (row) => {
      rows.push(row);
      if (rows.length > MAX_ROWS) parser.destroy(new HttpError(413, 'FILE_TOO_LARGE', `CSV cannot exceed ${MAX_ROWS} data rows`));
    });
    parser.on('error', reject);
    parser.on('end', () => resolve({ headers, rows }));
    Readable.from([buffer]).pipe(parser);
  });
}

function resolveMapping(headers, supplied) {
  let mapping = {};
  if (supplied !== undefined && supplied !== '') {
    try { mapping = typeof supplied === 'string' ? JSON.parse(supplied) : supplied; }
    catch { throw new HttpError(422, 'VALIDATION_ERROR', 'CSV mapping must be valid JSON'); }
    if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) throw new HttpError(422, 'VALIDATION_ERROR', 'CSV mapping must be an object');
    const allowed = new Set(['date', 'description', 'amount', 'type', 'category']);
    if (Object.keys(mapping).some((key) => !allowed.has(key))) throw new HttpError(422, 'VALIDATION_ERROR', 'CSV mapping contains an unsupported field');
  }
  const headerLookup = new Map(headers.map((header) => [normalizeHeader(header), header]));
  const resolved = {};
  for (const field of [...REQUIRED_FIELDS, 'category']) {
    if (mapping[field] !== undefined) {
      const wanted = normalizeHeader(mapping[field]);
      const match = headers.find((header) => normalizeHeader(header) === wanted);
      if (!match) throw new HttpError(422, 'VALIDATION_ERROR', `CSV mapping header for ${field} was not found`);
      resolved[field] = match;
      continue;
    }
    const candidates = ALIASES[field].map((alias) => headerLookup.get(alias)).filter(Boolean);
    if (candidates.length > 1) throw new HttpError(422, 'VALIDATION_ERROR', `CSV columns for ${field} are ambiguous; provide mapping`);
    if (candidates.length === 1) resolved[field] = candidates[0];
    else if (REQUIRED_FIELDS.includes(field)) throw new HttpError(422, 'VALIDATION_ERROR', `CSV column for ${field} could not be detected; provide mapping`);
  }
  return resolved;
}

function parseCsvEventDate(value, dateFormat, timezone) {
  const raw = String(value || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return { date: dateRangeForLocalDay(raw, timezone).start, hasPurchaseTime: false };
  if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(raw)) {
    const instant = new Date(raw);
    if (Number.isFinite(instant.getTime())) return { date: instant, hasPurchaseTime: true };
  }
  if (!dateFormat || !DATE_FORMATS.has(dateFormat)) throw new Error('Ambiguous date; supply dateFormat');
  const separator = dateFormat.includes('/') ? '/' : '-';
  const parts = raw.split(separator);
  if (parts.length !== 3) throw new Error('Invalid date');
  const formatParts = dateFormat.split(separator);
  const values = Object.fromEntries(formatParts.map((part, index) => [part, Number(parts[index])]));
  if (!Object.values(values).every(Number.isInteger)) throw new Error('Invalid date');
  const year = values['YYYY'];
  const month = values['MM'];
  const day = values['DD'];
  const canonical = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { date: dateRangeForLocalDay(canonical, timezone).start, hasPurchaseTime: false };
}

function parseCsvDate(value, dateFormat, timezone) {
  return parseCsvEventDate(value, dateFormat, timezone).date;
}

function normalizeType(value) {
  const type = String(value || '').trim().toLowerCase();
  if (type === 'income' || type === 'credit') return 'income';
  if (type === 'expense' || type === 'debit') return 'expense';
  throw new Error('Type must be income or expense');
}

function rowValue(row, header) {
  return header === undefined ? '' : String(row[header] ?? '').trim();
}

function validateCsvFile(file) {
  if (!file) throw new HttpError(422, 'VALIDATION_ERROR', 'A CSV file is required in the file field');
  if (!Buffer.isBuffer(file.buffer) || file.buffer.length === 0) throw new HttpError(422, 'VALIDATION_ERROR', 'CSV file is empty');
  if (file.buffer.length > MAX_FILE_BYTES) throw new HttpError(413, 'FILE_TOO_LARGE', 'CSV file cannot exceed 5 MB');
  if (path.extname(file.originalname || '').toLowerCase() !== '.csv') throw new HttpError(422, 'VALIDATION_ERROR', 'Only .csv files are accepted');
}

async function previewCsv(file, form = {}) {
  validateCsvFile(file);
  const dateFormat = form.dateFormat || undefined;
  if (dateFormat && !DATE_FORMATS.has(dateFormat)) throw new HttpError(422, 'VALIDATION_ERROR', 'Unsupported dateFormat');
  const parsed = await parseCsv(file.buffer);
  if (!parsed.headers.length || !parsed.rows.length) throw new HttpError(422, 'VALIDATION_ERROR', 'CSV must contain a header and at least one data row');
  const mapping = resolveMapping(parsed.headers, form.mapping);
  return {
    rows: parsed.rows.map((row, index) => {
      const description = rowValue(row, mapping.description);
      const existingCategory = rowValue(row, mapping.category).toLowerCase();
      const suggestion = !existingCategory && description ? suggestCategory(description) : null;
      return {
        rowNumber: index + 2,
        description,
        category: existingCategory || suggestion?.category || '',
        suggestedCategory: suggestion?.category || null,
        confidence: suggestion?.confidence ?? null,
        suggestionReason: suggestion?.reason || null,
      };
    }),
    rowsNeedingReview: parsed.rows.length,
    trainingData: 'synthetic_student_examples',
  };
}

function parseCategoryOverrides(value) {
  if (value === undefined || value === '') return {};
  let overrides;
  try { overrides = typeof value === 'string' ? JSON.parse(value) : value; }
  catch { throw new HttpError(422, 'VALIDATION_ERROR', 'Category overrides must be valid JSON'); }
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) throw new HttpError(422, 'VALIDATION_ERROR', 'Category overrides must be an object');
  for (const [rowNumber, category] of Object.entries(overrides)) {
    if (!/^\d+$/.test(rowNumber) || typeof category !== 'string' || !category.trim() || category.trim().length > 40) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'Each category override must have a row number and a category of at most 40 characters');
    }
  }
  return Object.fromEntries(Object.entries(overrides).map(([rowNumber, category]) => [rowNumber, category.trim().toLowerCase()]));
}

async function importCsv(userId, file, form = {}) {
  validateCsvFile(file);
  const dateFormat = form.dateFormat || undefined;
  if (dateFormat && !DATE_FORMATS.has(dateFormat)) throw new HttpError(422, 'VALIDATION_ERROR', 'Unsupported dateFormat');
  const categoryOverrides = parseCategoryOverrides(form.categories);

  const parsed = await parseCsv(file.buffer);
  if (!parsed.headers.length || !parsed.rows.length) throw new HttpError(422, 'VALIDATION_ERROR', 'CSV must contain a header and at least one data row');
  const mapping = resolveMapping(parsed.headers, form.mapping);
  const profile = await Profile.findOne({ userId }).select('timezone').lean();
  const timezone = profile?.timezone || DEFAULT_TIMEZONE;
  const originalFilename = path.basename(String(file.originalname).replace(/\\/g, '/')).slice(0, 255) || 'import.csv';
  const contentSha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
  // Keep idempotency tied to the source file and mapping so label edits cannot
  // cause an identical statement to be imported twice.
  const importKey = crypto.createHash('sha256').update(JSON.stringify({ contentSha256, dateFormat: dateFormat || null, mapping })).digest('hex');
  const previousBatch = await ImportBatch.findOne({ userId, importKey }).lean();
  if (previousBatch && ['completed', 'partial'].includes(previousBatch.status)) {
    return {
      imported: 0,
      duplicates: previousBatch.importedCount + previousBatch.duplicateCount,
      failed: previousBatch.failedCount,
      autoCategorised: previousBatch.autoCategorisedCount || 0,
      errors: previousBatch.rowErrors || [],
    };
  }
  if (previousBatch?.status === 'processing') throw new HttpError(409, 'CONFLICT', 'This statement is already being imported');
  if (previousBatch?.status === 'failed') await ImportBatch.deleteOne({ _id: previousBatch._id, userId });
  let batch;
  try {
    batch = await ImportBatch.create({ userId, originalFilename, contentSha256, importKey, status: 'processing' });
  } catch (err) {
    if (err.code !== 11000) throw err;
    const concurrentBatch = await ImportBatch.findOne({ userId, importKey }).lean();
    if (concurrentBatch && ['completed', 'partial'].includes(concurrentBatch.status)) {
      return { imported: 0, duplicates: concurrentBatch.importedCount + concurrentBatch.duplicateCount, failed: concurrentBatch.failedCount, autoCategorised: concurrentBatch.autoCategorisedCount || 0, errors: concurrentBatch.rowErrors || [] };
    }
    throw new HttpError(409, 'CONFLICT', 'This statement is already being imported');
  }
  let imported = 0;
  let duplicates = 0;
  let failed = 0;
  let autoCategorised = 0;
  const errors = [];
  const pendingTransactions = [];

  try {
    for (let index = 0; index < parsed.rows.length; index += 1) {
      const row = parsed.rows[index];
      const rowNumber = index + 2;
      try {
        const description = rowValue(row, mapping.description);
        if (!description || description.length > 160) throw Object.assign(new Error('Description is required and must be at most 160 characters'), { field: 'description' });
        const amountText = rowValue(row, mapping.amount).replace(/,/g, '');
        let amountPaise;
        try { amountPaise = rupeesToPaise(amountText); }
        catch (error) { error.field = 'amount'; throw error; }
        let type;
        try { type = normalizeType(rowValue(row, mapping.type)); }
        catch (error) { error.field = 'type'; throw error; }
        const providedCategory = categoryOverrides[String(rowNumber)] || rowValue(row, mapping.category);
        const suggestion = providedCategory ? null : suggestCategory(description);
        const category = String(providedCategory || (suggestion?.confidence >= 0.5 ? suggestion.category : null) || 'other').toLowerCase();
        const categorySource = providedCategory ? 'user' : 'auto';
        const autoCategorisedRow = !providedCategory;
        if (category.length > 40) throw Object.assign(new Error('Category must be at most 40 characters'), { field: 'category' });
        let eventDate;
        try { eventDate = parseCsvEventDate(rowValue(row, mapping.date), dateFormat, timezone); }
        catch (error) { error.field = 'date'; throw error; }
        const transaction = {
          userId,
          description,
          amountPaise,
          type,
          category,
          categorySource,
          ...eventDate,
          notes: '',
          source: 'csv',
          importId: batch._id,
        };
        transaction.fingerprint = transactionFingerprint({ ...transaction, sourceIdentity: `${batch._id}:${rowNumber}` });
        pendingTransactions.push({ transaction, rowNumber });
        if (autoCategorisedRow) autoCategorised += 1;
      } catch (err) {
        if (err.statusCode) throw err;
        failed += 1;
        if (errors.length < MAX_REPORTED_ERRORS) errors.push({ row: rowNumber, field: err.field || 'row', message: err.message || 'Invalid row' });
      }
    }
    // Validate all rows first, then persist bounded batches instead of one network round-trip per row.
    const chunkSize = 500;
    for (let offset = 0; offset < pendingTransactions.length; offset += chunkSize) {
      const chunk = pendingTransactions.slice(offset, offset + chunkSize);
      try {
        const inserted = await Transaction.insertMany(chunk.map(({ transaction }) => transaction), { ordered: false });
        imported += inserted.length;
      } catch (err) {
        const writeErrors = err.writeErrors || err.result?.getWriteErrors?.() || [];
        if (!writeErrors.length) throw err;
        imported += Math.max(0, chunk.length - writeErrors.length);
        for (const writeError of writeErrors) {
          const index = writeError.index ?? writeError.err?.index;
          const source = chunk[index];
          if (writeError.code === 11000 || writeError.err?.code === 11000) {
            duplicates += 1;
          } else {
            failed += 1;
            if (errors.length < MAX_REPORTED_ERRORS) errors.push({
              row: source?.rowNumber ?? 0,
              field: 'row',
              message: 'Transaction row failed validation',
            });
          }
        }
      }
    }

    batch.rowCount = parsed.rows.length;
    batch.importedCount = imported;
    batch.autoCategorisedCount = autoCategorised;
    batch.duplicateCount = duplicates;
    batch.failedCount = failed;
    batch.rowErrors = errors;
    batch.status = failed ? 'partial' : 'completed';
    await batch.save();
  } catch (err) {
    await Transaction.deleteMany({ userId, importId: batch._id });
    batch.status = 'failed';
    batch.rowCount = 0;
    batch.importedCount = 0;
    batch.autoCategorisedCount = 0;
    batch.duplicateCount = 0;
    batch.failedCount = 0;
    batch.rowErrors = [];
    await batch.save().catch(() => {});
    throw err;
  }

  let automaticRoundUps;
  try {
    const savingsRule = await SavingsRule.findOne({ userId }).select('roundUpEnabled').lean();
    if (savingsRule?.roundUpEnabled) {
      const today = expensesService.localDateString(new Date(), timezone);
      const earliest = expensesService.addDays(today, -7);
      const { start } = dateRangeForLocalDay(earliest, timezone);
      const { endExclusive } = dateRangeForLocalDay(today, timezone);
      const sameDayImports = await Transaction.find({
        userId, importId: batch._id, type: 'expense', date: { $gte: start, $lt: endExclusive },
      }).sort({ date: 1, createdAt: 1, _id: 1 }).lean();
      let allocated = 0;
      let skipped = 0;
      const savingsService = require('./savings.service');
      for (let index = 0; index < sameDayImports.length; index += 1) {
        try {
          const result = await savingsService.autoRoundUpForTransaction(userId, sameDayImports[index]);
          if (result?.status === 'allocated') allocated += 1;
          else if (result?.status === 'skipped') skipped += 1;
          if (result?.reason === 'daily_limit') {
            skipped += sameDayImports.length - index - 1;
            break;
          }
        } catch (_error) {
          // Import has already committed; an optional savings automation failure must not undo it.
          skipped += 1;
        }
      }
      automaticRoundUps = { allocated, skipped };
    }
  } catch (_error) {
    automaticRoundUps = { allocated: 0, skipped: 0, unavailable: true };
  }
  return { imported, duplicates, failed, autoCategorised, errors, ...(automaticRoundUps ? { automaticRoundUps } : {}) };
}

module.exports = { importCsv, previewCsv, parseCsv, resolveMapping, parseCsvDate, parseCsvEventDate, MAX_FILE_BYTES, MAX_ROWS };
