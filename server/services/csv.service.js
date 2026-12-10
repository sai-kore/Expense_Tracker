const crypto = require('crypto');
const path = require('path');
const { Readable } = require('stream');
const csv = require('csv-parser');
const Transaction = require('../models/Transaction');
const ImportBatch = require('../models/ImportBatch');
const Profile = require('../models/Profile');
const SavingsRule = require('../models/SavingsRule');
const { rupeesToPaise, paiseToRupees } = require('../utils/money');
const { dateRangeForLocalDay, calendarDateInTimezone, DEFAULT_TIMEZONE } = require('../utils/date');
const { transactionFingerprint, transactionDedupKey, normalizeReference } = require('../utils/fingerprint');
const { HttpError } = require('../utils/errors');
const { suggestCategory } = require('./categoryClassifier.service');
const { annotateDuplicates } = require('./dedup.service');
const expensesService = require('./expenses.service');

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 10_000;
const MAX_REPORTED_ERRORS = 500;
const REQUIRED_BASE_FIELDS = ['date', 'description'];
const OPTIONAL_FIELDS = ['amount', 'type', 'debit', 'credit', 'reference', 'category'];
const ALLOWED_MAPPING_FIELDS = new Set([...REQUIRED_BASE_FIELDS, ...OPTIONAL_FIELDS]);

const ALIASES = {
  date: ['date', 'transactiondate', 'postingdate', 'transdate', 'txndate', 'valuedate', 'bookingdate', 'statementdate'],
  description: ['description', 'narration', 'details', 'memo', 'merchant', 'payee', 'particulars', 'remarks', 'transactiondetails', 'transactionremarks'],
  amount: ['amount', 'transactionamount', 'txnamount', 'amt', 'value'],
  debit: ['debit', 'debitamount', 'withdrawal', 'withdrawalamt', 'dr', 'paidout', 'debitinr'],
  credit: ['credit', 'creditamount', 'deposit', 'depositamt', 'cr', 'paidin', 'creditinr'],
  type: ['type', 'transactiontype', 'direction', 'drcr', 'crdr'],
  reference: ['reference', 'referencenumber', 'refno', 'utr', 'utrnumber', 'chequeno', 'chqrefno', 'transactionid', 'txnid', 'ref'],
  category: ['category', 'cat'],
};

const DATE_FORMATS = new Set(['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY', 'DD-MM-YYYY', 'MM-DD-YYYY']);
const MONTH_NAMES = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function normalizeHeader(value) {
  return String(value || '').replace(/^\uFEFF/, '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function countDelimiterOutsideQuotes(line, delimiter) {
  let inQuotes = false;
  let count = 0;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { i += 1; continue; }
      inQuotes = !inQuotes;
    } else if (ch === delimiter && !inQuotes) {
      count += 1;
    }
  }
  return count;
}

function detectDelimiter(buffer) {
  const sample = buffer.toString('utf8', 0, Math.min(buffer.length, 8192)).replace(/^\uFEFF/, '');
  const lines = sample.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 5);
  if (lines.length === 0) return ',';
  const candidates = [',', ';', '\t', '|'];
  let best = ',';
  let bestScore = -1;
  for (const delim of candidates) {
    const counts = lines.map((line) => countDelimiterOutsideQuotes(line, delim));
    const headerCount = counts[0] || 0;
    if (headerCount === 0) continue;
    const consistent = counts.slice(1).filter((c) => c === headerCount).length;
    const score = headerCount + consistent * 10;
    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }
  return best;
}

function parseCsv(buffer, options = {}) {
  const delimiter = options.delimiter || detectDelimiter(buffer);
  return new Promise((resolve, reject) => {
    const rows = [];
    let headers = [];
    const parser = csv({
      separator: delimiter,
      mapHeaders: ({ header }) => header.replace(/^\uFEFF/, '').trim(),
    });
    parser.on('headers', (value) => { headers = value; });
    parser.on('data', (row) => {
      rows.push(row);
      if (rows.length > MAX_ROWS) parser.destroy(new HttpError(413, 'FILE_TOO_LARGE', `CSV cannot exceed ${MAX_ROWS} data rows`));
    });
    parser.on('error', reject);
    parser.on('end', () => resolve({ headers, rows, delimiter }));
    Readable.from([buffer]).pipe(parser);
  });
}

function parseSuppliedMapping(supplied) {
  if (supplied === undefined || supplied === '') return {};
  let mapping;
  try { mapping = typeof supplied === 'string' ? JSON.parse(supplied) : supplied; }
  catch { throw new HttpError(422, 'VALIDATION_ERROR', 'CSV mapping must be valid JSON'); }
  if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) throw new HttpError(422, 'VALIDATION_ERROR', 'CSV mapping must be an object');
  if (Object.keys(mapping).some((key) => !ALLOWED_MAPPING_FIELDS.has(key))) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'CSV mapping contains an unsupported field');
  }
  return mapping;
}

function detectMappingBestEffort(headers, supplied) {
  const mapping = parseSuppliedMapping(supplied);
  const headerLookup = new Map(headers.map((header) => [normalizeHeader(header), header]));
  const resolved = {};
  const issues = [];

  for (const field of ALLOWED_MAPPING_FIELDS) {
    if (mapping[field] !== undefined && mapping[field] !== '') {
      const wanted = normalizeHeader(mapping[field]);
      const match = headers.find((header) => normalizeHeader(header) === wanted);
      if (!match) issues.push({ field, type: 'not_found', message: `CSV mapping header for ${field} was not found` });
      else resolved[field] = match;
      continue;
    }
    const candidates = (ALIASES[field] || []).map((alias) => headerLookup.get(alias)).filter(Boolean);
    const uniqueCandidates = [...new Set(candidates)];
    if (uniqueCandidates.length > 1) {
      issues.push({ field, type: 'ambiguous', message: `CSV columns for ${field} are ambiguous; provide mapping`, candidates: uniqueCandidates });
    } else if (uniqueCandidates.length === 1) {
      resolved[field] = uniqueCandidates[0];
    }
  }

  for (const field of REQUIRED_BASE_FIELDS) {
    if (!resolved[field] && !issues.some((i) => i.field === field)) {
      issues.push({ field, type: 'missing', message: `CSV column for ${field} could not be detected; provide mapping` });
    }
  }

  const hasDebitCredit = Boolean(resolved.debit || resolved.credit);
  const hasAmountType = Boolean(resolved.amount && resolved.type);
  if (!hasDebitCredit && !hasAmountType) {
    if (!resolved.amount && !issues.some((i) => i.field === 'amount')) {
      issues.push({ field: 'amount', type: 'missing', message: 'CSV column for amount (or debit/credit) could not be detected; provide mapping' });
    }
    if (!resolved.type && !issues.some((i) => i.field === 'type')) {
      issues.push({ field: 'type', type: 'missing', message: 'CSV column for type (or debit/credit) could not be detected; provide mapping' });
    }
  }

  return { mapping: resolved, issues, isComplete: issues.length === 0 };
}

function resolveMapping(headers, supplied) {
  const { mapping, issues } = detectMappingBestEffort(headers, supplied);
  if (issues.length > 0) {
    throw new HttpError(422, 'VALIDATION_ERROR', issues[0].message);
  }
  return mapping;
}

function parseCsvEventDate(value, dateFormat, timezone = DEFAULT_TIMEZONE) {
  const raw = String(value || '').trim();
  if (!raw) throw new Error('Date is required');
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return { date: dateRangeForLocalDay(raw, timezone).start, hasPurchaseTime: false };
  if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(raw)) {
    const instant = new Date(raw);
    if (Number.isFinite(instant.getTime())) return { date: instant, hasPurchaseTime: true };
  }

  // Named month formats: "10 Dec", "10 Dec 2026", "10-Dec-2026"
  const namedMatch = raw.match(/^(\d{1,2})[\s\-/]+([A-Za-z]{3,9})(?:[\s\-/,]+(\d{2,4}))?$/);
  if (namedMatch) {
    const day = Number(namedMatch[1]);
    const month = MONTH_NAMES[namedMatch[2].toLowerCase().slice(0, 3)] || MONTH_NAMES[namedMatch[2].toLowerCase()];
    if (!month) throw new Error('Invalid month name in date');
    let year = namedMatch[3] ? Number(namedMatch[3]) : new Date().getUTCFullYear();
    if (year < 100) year += 2000;
    const canonical = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return { date: dateRangeForLocalDay(canonical, timezone).start, hasPurchaseTime: false };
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

function suggestDateFormat(rows, dateHeader) {
  if (!dateHeader || !rows.length) return { dateFormatNeeded: false, dateFormatAmbiguous: false, suggestedDateFormat: null };
  let needsFormat = false;
  let slashOrDashSep = null;
  let firstGt12 = false;
  let secondGt12 = false;
  for (const row of rows.slice(0, 25)) {
    const raw = String(row[dateHeader] ?? '').trim();
    if (!raw || /^\d{4}-\d{2}-\d{2}/.test(raw) || /^[0-9]{1,2}[\s\-/]+[A-Za-z]{3,9}/.test(raw)) continue;
    const sepMatch = raw.match(/^(\d{1,2})([/\-])(\d{1,2})\2(\d{4})$/);
    if (sepMatch) {
      needsFormat = true;
      slashOrDashSep = sepMatch[2];
      if (Number(sepMatch[1]) > 12) firstGt12 = true;
      if (Number(sepMatch[3]) > 12) secondGt12 = true;
    }
  }
  if (!needsFormat) return { dateFormatNeeded: false, dateFormatAmbiguous: false, suggestedDateFormat: null };
  const sep = slashOrDashSep || '/';
  if (firstGt12 && !secondGt12) return { dateFormatNeeded: true, dateFormatAmbiguous: false, suggestedDateFormat: `DD${sep}MM${sep}YYYY` };
  if (secondGt12 && !firstGt12) return { dateFormatNeeded: true, dateFormatAmbiguous: false, suggestedDateFormat: `MM${sep}DD${sep}YYYY` };
  return { dateFormatNeeded: true, dateFormatAmbiguous: true, suggestedDateFormat: null };
}

function cleanMoneyText(value) {
  let raw = String(value ?? '').trim();
  if (!raw) return null;
  const lowered = raw.toLowerCase();
  if (['-', '—', '–', 'na', 'n/a', 'nil', 'null'].includes(lowered)) return null;
  let negative = false;
  if (/^\(.*\)$/.test(raw)) {
    negative = true;
    raw = raw.slice(1, -1).trim();
  }
  raw = raw.replace(/^(?:rs\.?|inr|₹)\s*/i, '').replace(/₹/g, '').replace(/,/g, '').trim();
  if (!raw || ['-', '—', '–'].includes(raw)) return null;
  if (negative && !raw.startsWith('-')) raw = `-${raw}`;
  return raw;
}

function normalizeType(value) {
  const type = String(value || '').trim().toLowerCase();
  if (['income', 'credit', 'cr', 'deposit', 'received'].includes(type)) return 'income';
  if (['expense', 'debit', 'dr', 'withdrawal', 'spent', 'paid'].includes(type)) return 'expense';
  throw new Error('Type must be income or expense');
}

function extractAmountAndType(row, mapping) {
  if (mapping.debit || mapping.credit) {
    const debitText = mapping.debit ? cleanMoneyText(rowValue(row, mapping.debit)) : null;
    const creditText = mapping.credit ? cleanMoneyText(rowValue(row, mapping.credit)) : null;
    let debitPaise = 0;
    let creditPaise = 0;
    if (debitText !== null) {
      try { debitPaise = rupeesToPaise(debitText, { allowZero: true }); }
      catch (err) { err.field = 'debit'; throw err; }
    }
    if (creditText !== null) {
      try { creditPaise = rupeesToPaise(creditText, { allowZero: true }); }
      catch (err) { err.field = 'credit'; throw err; }
    }
    if (debitPaise > 0 && creditPaise > 0) {
      throw Object.assign(new Error('Row cannot have both debit and credit amounts'), { field: 'amount' });
    }
    if (debitPaise > 0) return { amountPaise: debitPaise, type: 'expense' };
    if (creditPaise > 0) return { amountPaise: creditPaise, type: 'income' };
    throw Object.assign(new Error('Debit or credit amount must be greater than zero'), { field: 'amount' });
  }

  const amountText = cleanMoneyText(rowValue(row, mapping.amount));
  if (amountText === null) throw Object.assign(new Error('Amount is required'), { field: 'amount' });
  let amountPaise;
  try {
    const unsigned = amountText.replace(/^[+-]/, '');
    amountPaise = rupeesToPaise(unsigned);
  } catch (error) {
    error.field = 'amount';
    throw error;
  }

  let type;
  if (mapping.type && rowValue(row, mapping.type)) {
    try { type = normalizeType(rowValue(row, mapping.type)); }
    catch (error) { error.field = 'type'; throw error; }
  } else if (amountText.startsWith('-')) {
    type = 'expense';
  } else if (amountText.startsWith('+')) {
    type = 'income';
  } else {
    try { type = normalizeType(rowValue(row, mapping.type)); }
    catch (error) { error.field = 'type'; throw error; }
  }

  return { amountPaise, type };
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

async function previewCsv(file, form = {}, userId = null) {
  validateCsvFile(file);
  const dateFormat = form.dateFormat || undefined;
  if (dateFormat && !DATE_FORMATS.has(dateFormat)) throw new HttpError(422, 'VALIDATION_ERROR', 'Unsupported dateFormat');
  const delimiterOption = form.delimiter && [',', ';', '\t', '|'].includes(form.delimiter) ? form.delimiter : undefined;
  const parsed = await parseCsv(file.buffer, { delimiter: delimiterOption });
  if (!parsed.headers.length || !parsed.rows.length) throw new HttpError(422, 'VALIDATION_ERROR', 'CSV must contain a header and at least one data row');

  const { mapping, issues, isComplete } = detectMappingBestEffort(parsed.headers, form.mapping);
  const dateHint = suggestDateFormat(parsed.rows, mapping.date);
  const effectiveDateFormat = dateFormat || dateHint.suggestedDateFormat || undefined;
  const profile = userId ? await Profile.findOne({ userId }).select('timezone').lean() : null;
  const timezone = profile?.timezone || DEFAULT_TIMEZONE;

  const extractedRows = parsed.rows.map((row, index) => {
    const rowNumber = index + 2;
    const description = mapping.description ? rowValue(row, mapping.description) : '';
    const rawDate = mapping.date ? rowValue(row, mapping.date) : '';
    const reference = mapping.reference ? normalizeReference(rowValue(row, mapping.reference)) : '';
    const existingCategory = mapping.category ? rowValue(row, mapping.category).toLowerCase() : '';
    const suggestion = !existingCategory && description ? suggestCategory(description) : null;

    let amount = null;
    let amountPaise = null;
    let type = null;
    let calendarDate = null;
    const rowErrors = [];

    if (mapping.amount || mapping.debit || mapping.credit) {
      try {
        const extracted = extractAmountAndType(row, mapping);
        amountPaise = extracted.amountPaise;
        amount = paiseToRupees(amountPaise);
        type = extracted.type;
      } catch (err) {
        rowErrors.push(err.message);
      }
    }

    if (mapping.date && rawDate) {
      try {
        const event = parseCsvEventDate(rawDate, effectiveDateFormat, timezone);
        calendarDate = calendarDateInTimezone(event.date, timezone);
      } catch (err) {
        rowErrors.push(err.message);
      }
    } else if (mapping.date) {
      rowErrors.push('Date is required');
    }

    if (mapping.description && !description) {
      rowErrors.push('Description is required');
    }

    return {
      rowNumber,
      date: calendarDate || rawDate,
      calendarDate,
      rawDate,
      description,
      amount,
      amountPaise,
      type: type || 'expense',
      reference,
      category: existingCategory || suggestion?.category || 'other',
      suggestedCategory: suggestion?.category || null,
      confidence: suggestion?.confidence ?? null,
      suggestionReason: suggestion?.reason || null,
      parseError: rowErrors.length ? rowErrors.join('; ') : null,
    };
  });

  const rowsWithDuplicates = userId
    ? await annotateDuplicates(userId, extractedRows, timezone)
    : extractedRows.map((r) => ({ ...r, duplicateStatus: 'none', duplicateReason: null, duplicateMatches: [], defaultInclude: true }));

  return {
    headers: parsed.headers,
    delimiter: parsed.delimiter,
    sampleRows: parsed.rows.slice(0, 5),
    detectedMapping: mapping,
    mappingIssues: issues,
    mappingComplete: isComplete,
    dateFormatNeeded: dateHint.dateFormatNeeded,
    dateFormatAmbiguous: dateHint.dateFormatAmbiguous,
    suggestedDateFormat: effectiveDateFormat || null,
    rows: rowsWithDuplicates,
    rowsNeedingReview: rowsWithDuplicates.length,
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

async function applyRoundUpsForBatch(userId, batchId, timezone) {
  try {
    const savingsRule = await SavingsRule.findOne({ userId }).select('roundUpEnabled').lean();
    if (!savingsRule?.roundUpEnabled) return undefined;
    const today = expensesService.localDateString(new Date(), timezone);
    const earliest = expensesService.addDays(today, -7);
    const { start } = dateRangeForLocalDay(earliest, timezone);
    const { endExclusive } = dateRangeForLocalDay(today, timezone);
    const sameDayImports = await Transaction.find({
      userId, importId: batchId, type: 'expense', date: { $gte: start, $lt: endExclusive },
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
        skipped += 1;
      }
    }
    return { allocated, skipped };
  } catch (_error) {
    return { allocated: 0, skipped: 0, unavailable: true };
  }
}

async function importCsv(userId, file, form = {}) {
  validateCsvFile(file);
  const dateFormat = form.dateFormat || undefined;
  if (dateFormat && !DATE_FORMATS.has(dateFormat)) throw new HttpError(422, 'VALIDATION_ERROR', 'Unsupported dateFormat');
  const categoryOverrides = parseCategoryOverrides(form.categories);

  const delimiterOption = form.delimiter && [',', ';', '\t', '|'].includes(form.delimiter) ? form.delimiter : undefined;
  const parsed = await parseCsv(file.buffer, { delimiter: delimiterOption });
  if (!parsed.headers.length || !parsed.rows.length) throw new HttpError(422, 'VALIDATION_ERROR', 'CSV must contain a header and at least one data row');
  const mapping = resolveMapping(parsed.headers, form.mapping);
  const profile = await Profile.findOne({ userId }).select('timezone').lean();
  const timezone = profile?.timezone || DEFAULT_TIMEZONE;
  const originalFilename = path.basename(String(file.originalname).replace(/\\/g, '/')).slice(0, 255) || 'import.csv';
  const contentSha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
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
  const fingerprintCounts = new Map();

  try {
    for (let index = 0; index < parsed.rows.length; index += 1) {
      const row = parsed.rows[index];
      const rowNumber = index + 2;
      try {
        const description = rowValue(row, mapping.description);
        if (!description || description.length > 160) throw Object.assign(new Error('Description is required and must be at most 160 characters'), { field: 'description' });
        const { amountPaise, type } = extractAmountAndType(row, mapping);
        const providedCategory = categoryOverrides[String(rowNumber)] || rowValue(row, mapping.category);
        const suggestion = providedCategory ? null : suggestCategory(description);
        const category = String(providedCategory || (suggestion?.confidence >= 0.5 ? suggestion.category : null) || 'other').toLowerCase();
        const categorySource = providedCategory ? 'user' : 'auto';
        const autoCategorisedRow = !providedCategory;
        if (category.length > 40) throw Object.assign(new Error('Category must be at most 40 characters'), { field: 'category' });
        let eventDate;
        try { eventDate = parseCsvEventDate(rowValue(row, mapping.date), dateFormat, timezone); }
        catch (error) { error.field = 'date'; throw error; }
        const reference = mapping.reference ? normalizeReference(rowValue(row, mapping.reference)) : '';
        const calendarDate = calendarDateInTimezone(eventDate.date, timezone);
        const transaction = {
          userId,
          description,
          amountPaise,
          type,
          category,
          categorySource,
          ...eventDate,
          notes: '',
          reference,
          source: 'csv',
          importId: batch._id,
          dedupKey: transactionDedupKey({ calendarDate, amountPaise, type, description }),
        };
        const fingerprint = transactionFingerprint(transaction);
        const duplicateOrdinal = transaction.reference ? 0 : (fingerprintCounts.get(fingerprint) || 0);
        fingerprintCounts.set(fingerprint, duplicateOrdinal + 1);
        transaction.fingerprint = transactionFingerprint({ ...transaction, duplicateOrdinal });
        pendingTransactions.push({ transaction, rowNumber });
        if (autoCategorisedRow) autoCategorised += 1;
      } catch (err) {
        if (err.statusCode) throw err;
        failed += 1;
        if (errors.length < MAX_REPORTED_ERRORS) errors.push({ row: rowNumber, field: err.field || 'row', message: err.message || 'Invalid row' });
      }
    }

    const existingMatches = await annotateDuplicates(userId, pendingTransactions.map(({ transaction, rowNumber }) => ({
      rowNumber,
      date: transaction.date,
      calendarDate: calendarDateInTimezone(transaction.date, timezone),
      amountPaise: transaction.amountPaise,
      type: transaction.type,
      description: transaction.description,
      reference: transaction.reference,
    })), timezone, { includeWithinBatch: false });
    const existingDuplicateIndexes = new Set(existingMatches
      .map((candidate, candidateIndex) => candidate.duplicateStatus === 'exact_match' || candidate.duplicateStatus === 'potential_duplicate' ? candidateIndex : -1)
      .filter((candidateIndex) => candidateIndex >= 0));
    duplicates += existingDuplicateIndexes.size;
    const insertableTransactions = pendingTransactions.filter((_, candidateIndex) => !existingDuplicateIndexes.has(candidateIndex));

    const chunkSize = 500;
    for (let offset = 0; offset < insertableTransactions.length; offset += chunkSize) {
      const chunk = insertableTransactions.slice(offset, offset + chunkSize);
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

  const automaticRoundUps = await applyRoundUpsForBatch(userId, batch._id, timezone);
  return { imported, duplicates, failed, autoCategorised, errors, ...(automaticRoundUps ? { automaticRoundUps } : {}) };
}

/**
 * Persists user-confirmed transactions from the Smart Import Wizard (CSV, PDF, or OCR).
 */
async function confirmWizardImport(userId, payload = {}) {
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (items.length === 0) throw new HttpError(422, 'VALIDATION_ERROR', 'At least one transaction must be confirmed for import');
  if (items.length > MAX_ROWS) throw new HttpError(413, 'FILE_TOO_LARGE', `Cannot import more than ${MAX_ROWS} transactions at once`);

  const source = ['csv', 'pdf', 'ocr'].includes(payload.source) ? payload.source : 'csv';
  const originalFilename = path.basename(String(payload.originalFilename || `wizard.${source}`).replace(/\\/g, '/')).slice(0, 255) || `wizard.${source}`;
  if (payload.dateFormat && !DATE_FORMATS.has(payload.dateFormat)) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Unsupported dateFormat');
  }
  if (source === 'csv' && !payload.dateFormat && items.some((item) => /^\d{1,2}([/-])\d{1,2}\1\d{4}$/.test(String(item?.rawDate || '').trim()))) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Confirm the CSV date format before importing ambiguous dates');
  }
  const contentSha256 = crypto.createHash('sha256').update(JSON.stringify({ source, originalFilename, dateFormat: payload.dateFormat || null, items })).digest('hex');
  const importKey = payload.clientRequestId
    ? crypto.createHash('sha256').update(JSON.stringify({ contentSha256, clientRequestId: String(payload.clientRequestId) })).digest('hex')
    : contentSha256;

  const previousBatch = await ImportBatch.findOne({ userId, importKey }).lean();
  if (previousBatch && ['completed', 'partial'].includes(previousBatch.status)) {
    return {
      batchId: String(previousBatch._id),
      imported: 0,
      duplicates: previousBatch.importedCount + previousBatch.duplicateCount,
      failed: previousBatch.failedCount,
      autoCategorised: previousBatch.autoCategorisedCount || 0,
      errors: previousBatch.rowErrors || [],
    };
  }
  if (previousBatch?.status === 'processing') throw new HttpError(409, 'CONFLICT', 'This import is already being processed');
  if (previousBatch?.status === 'failed') await ImportBatch.deleteOne({ _id: previousBatch._id, userId });

  const profile = await Profile.findOne({ userId }).select('timezone').lean();
  const timezone = profile?.timezone || DEFAULT_TIMEZONE;

  const batch = await ImportBatch.create({
    userId,
    originalFilename,
    contentSha256,
    importKey,
    status: 'processing',
  });

  let imported = 0;
  let duplicates = 0;
  let failed = 0;
  let autoCategorised = 0;
  const errors = [];
  const pendingTransactions = [];
  const fingerprintCounts = new Map();

  try {
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index] || {};
      const rowNumber = Number.isSafeInteger(item.rowNumber) ? item.rowNumber : index + 1;
      try {
        const description = String(item.description || '').trim();
        if (!description || description.length > 160) {
          throw Object.assign(new Error('Description is required and must be at most 160 characters'), { field: 'description' });
        }
        let amountPaise;
        try {
          const cleaned = cleanMoneyText(item.amount);
          amountPaise = rupeesToPaise(cleaned !== null ? cleaned : item.amount);
        } catch (err) {
          err.field = 'amount';
          throw err;
        }
        let type;
        try { type = normalizeType(item.type || 'expense'); }
        catch (err) { err.field = 'type'; throw err; }

        const rawCategory = String(item.category || '').trim().toLowerCase();
        const suggestion = rawCategory ? null : suggestCategory(description);
        const category = rawCategory || (suggestion?.confidence >= 0.5 ? suggestion.category : null) || 'other';
        if (category.length > 40) throw Object.assign(new Error('Category must be at most 40 characters'), { field: 'category' });
        const categorySource = rawCategory ? 'user' : 'auto';
        if (!rawCategory) autoCategorised += 1;

        let eventDate;
        try { eventDate = parseCsvEventDate(item.date, payload.dateFormat, timezone); }
        catch (err) { err.field = 'date'; throw err; }

        const reference = normalizeReference(item.reference || '');
        const notes = String(item.notes || '').trim().slice(0, 500);
        const calendarDate = calendarDateInTimezone(eventDate.date, timezone);

        const transaction = {
          userId,
          description,
          amountPaise,
          type,
          category,
          categorySource,
          ...eventDate,
          notes,
          reference,
          source,
          importId: batch._id,
          dedupKey: transactionDedupKey({ calendarDate, amountPaise, type, description }),
        };
        const fingerprint = transactionFingerprint(transaction);
        const duplicateOrdinal = transaction.reference ? 0 : (fingerprintCounts.get(fingerprint) || 0);
        fingerprintCounts.set(fingerprint, duplicateOrdinal + 1);
        transaction.fingerprint = transactionFingerprint({ ...transaction, duplicateOrdinal });
        pendingTransactions.push({ transaction, rowNumber });
      } catch (err) {
        failed += 1;
        if (errors.length < MAX_REPORTED_ERRORS) {
          errors.push({ row: rowNumber, field: err.field || 'row', message: err.message || 'Invalid row' });
        }
      }
    }

    const candidates = pendingTransactions.map(({ transaction, rowNumber }) => ({
      rowNumber,
      date: transaction.date,
      calendarDate: calendarDateInTimezone(transaction.date, timezone),
      amountPaise: transaction.amountPaise,
      type: transaction.type,
      description: transaction.description,
      reference: transaction.reference,
    }));
    const annotated = await annotateDuplicates(userId, candidates, timezone);
    const duplicateIndexes = new Set(annotated
      .map((candidate, candidateIndex) => candidate.duplicateStatus === 'exact_match' || candidate.duplicateStatus === 'potential_duplicate' ? candidateIndex : -1)
      .filter((candidateIndex) => candidateIndex >= 0));
    duplicates += duplicateIndexes.size;
    const insertable = pendingTransactions.filter((_, candidateIndex) => !duplicateIndexes.has(candidateIndex));

    const chunkSize = 500;
    for (let offset = 0; offset < insertable.length; offset += chunkSize) {
      const chunk = insertable.slice(offset, offset + chunkSize);
      try {
        const inserted = await Transaction.insertMany(chunk.map(({ transaction }) => transaction), { ordered: false });
        imported += inserted.length;
      } catch (err) {
        const writeErrors = err.writeErrors || err.result?.getWriteErrors?.() || [];
        if (!writeErrors.length) throw err;
        imported += Math.max(0, chunk.length - writeErrors.length);
        for (const writeError of writeErrors) {
          const idx = writeError.index ?? writeError.err?.index;
          const src = chunk[idx];
          if (writeError.code === 11000 || writeError.err?.code === 11000) {
            duplicates += 1;
          } else {
            failed += 1;
            if (errors.length < MAX_REPORTED_ERRORS) {
              errors.push({ row: src?.rowNumber ?? 0, field: 'row', message: 'Transaction row failed validation' });
            }
          }
        }
      }
    }

    batch.rowCount = items.length;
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

  const automaticRoundUps = await applyRoundUpsForBatch(userId, batch._id, timezone);
  return {
    batchId: String(batch._id),
    imported,
    duplicates,
    failed,
    autoCategorised,
    errors,
    ...(automaticRoundUps ? { automaticRoundUps } : {}),
  };
}

module.exports = {
  importCsv,
  previewCsv,
  confirmWizardImport,
  parseCsv,
  detectDelimiter,
  detectMappingBestEffort,
  resolveMapping,
  parseCsvDate,
  parseCsvEventDate,
  extractAmountAndType,
  cleanMoneyText,
  MAX_FILE_BYTES,
  MAX_ROWS,
};
