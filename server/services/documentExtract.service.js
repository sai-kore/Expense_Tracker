const path = require('path');
const sharp = require('sharp');
const { createWorker } = require('tesseract.js');
const { PDFParse } = require('pdf-parse');
const Profile = require('../models/Profile');
const { DEFAULT_TIMEZONE, calendarDateInTimezone } = require('../utils/date');
const { HttpError } = require('../utils/errors');
const { suggestCategory } = require('./categoryClassifier.service');
const { annotateDuplicates } = require('./dedup.service');
const { parseCsvEventDate, cleanMoneyText } = require('./csv.service');

const MAX_DOC_BYTES = 10 * 1024 * 1024;
const MAX_OCR_PAGES = 20;
const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const ALLOWED_PDF_EXTS = new Set(['.pdf']);

function detectFileKind(file) {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'A non-empty receipt image or PDF file is required');
  }
  if (file.buffer.length > MAX_DOC_BYTES) {
    throw new HttpError(413, 'FILE_TOO_LARGE', 'File cannot exceed 10 MB');
  }

  const ext = path.extname(file.originalname || '').toLowerCase();
  const buf = file.buffer;

  const isPdfMagic = buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-';
  const isJpegMagic = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPngMagic = buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isWebpMagic = buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';

  if (ALLOWED_PDF_EXTS.has(ext) || file.mimetype === 'application/pdf') {
    if (!isPdfMagic) throw new HttpError(422, 'VALIDATION_ERROR', 'Invalid PDF file content');
    return 'pdf';
  }

  if (ALLOWED_IMAGE_EXTS.has(ext) || ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
    if (!isJpegMagic && !isPngMagic && !isWebpMagic) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'Invalid image file content; upload a valid JPG, PNG, or WebP');
    }
    return 'image';
  }

  throw new HttpError(422, 'VALIDATION_ERROR', 'Only JPG, PNG, WebP, or PDF files are supported');
}

async function preprocessImageForOcr(buffer) {
  return sharp(buffer)
    .rotate()
    .resize({ width: 2000, withoutEnlargement: true })
    .greyscale()
    .normalize()
    .sharpen()
    .png()
    .toBuffer();
}

async function runOcrOnBuffer(buffer) {
  const preprocessed = await preprocessImageForOcr(buffer);
  const worker = await createWorker('eng');
  try {
    const result = await worker.recognize(preprocessed);
    const text = result?.data?.text || '';
    const rawConfidence = typeof result?.data?.confidence === 'number' ? result.data.confidence : 0;
    const confidence = Math.max(0, Math.min(1, rawConfidence / 100));
    return { text, confidence };
  } finally {
    await worker.terminate();
  }
}

function tryNormalizeDate(rawDate, timezone = DEFAULT_TIMEZONE) {
  if (!rawDate) return null;
  const trimmed = rawDate.trim();
  const formatsToTry = [undefined, 'DD/MM/YYYY', 'DD-MM-YYYY', 'MM/DD/YYYY', 'MM-DD-YYYY'];
  for (const fmt of formatsToTry) {
    try {
      const event = parseCsvEventDate(trimmed, fmt, timezone);
      return calendarDateInTimezone(event.date, timezone);
    } catch {
      // try next format
    }
  }
  return null;
}

function extractDateFromText(text, timezone = DEFAULT_TIMEZONE) {
  const patterns = [
    /\b(\d{4}-\d{2}-\d{2})\b/,
    /\b(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*(?:\s+\d{2,4})?)\b/i,
    /\b(\d{1,2}[-/](?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*[-/]\d{2,4})\b/i,
    /\b(\d{1,2}[/-]\d{1,2}[/-]\d{4})\b/,
  ];
  for (const regex of patterns) {
    const match = text.match(regex);
    if (match) {
      const normalized = tryNormalizeDate(match[1], timezone);
      if (normalized) return normalized;
    }
  }
  return null;
}

function extractAmountFromReceiptText(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const totalLabelRegex = /(?:grand\s*total|net\s*amount|total\s*amount|amount\s*paid|amount\s*payable|total\s*payable|bill\s*total|\btotal\b|paid)/i;
  const amountRegex = /(?:₹|rs\.?|inr)?\s*([0-9]{1,3}(?:,[0-9]{2,3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/gi;

  const labeledAmounts = [];
  const allAmounts = [];

  for (const line of lines) {
    // Skip lines that look like phone numbers, GSTIN, dates, or invoice IDs without currency
    if (/(?:gstin|phone|tel|mob|pin|zip|invoice\s*no|bill\s*no)/i.test(line) && !/(?:₹|rs\.?|inr|total|amount)/i.test(line)) {
      continue;
    }
    let match;
    amountRegex.lastIndex = 0;
    while ((match = amountRegex.exec(line)) !== null) {
      const cleaned = cleanMoneyText(match[1]);
      if (!cleaned) continue;
      const num = Number(cleaned);
      if (!Number.isFinite(num) || num <= 0 || num > 10_000_000) continue;
      // Skip 4-digit years like 2025, 2026 unless preceded by currency symbol
      const hasCurrency = /(?:₹|rs\.?|inr)/i.test(match[0]);
      if (!hasCurrency && Number.isInteger(num) && num >= 1900 && num <= 2100) continue;
      allAmounts.push(num);
      if (totalLabelRegex.test(line)) labeledAmounts.push(num);
    }
  }

  if (labeledAmounts.length > 0) {
    return { amount: labeledAmounts[labeledAmounts.length - 1], highConfidence: true };
  }
  if (allAmounts.length > 0) {
    return { amount: Math.max(...allAmounts), highConfidence: false };
  }
  return { amount: null, highConfidence: false };
}

function extractReferenceFromText(text) {
  const match = text.match(/(?:utr|upi\s*ref|ref(?:\s*no)?|txn\s*id|transaction\s*id|invoice\s*no|receipt\s*no|bill\s*no)\s*[:#\-]?\s*([A-Z0-9\-/]{4,40})/i);
  return match ? match[1].trim().toUpperCase() : '';
}

function extractMerchantFromText(text) {
  const paidToMatch = text.match(/(?:paid\s+to|merchant|payee|biller)\s*[:\-]\s*([^\n]{2,80})/i);
  if (paidToMatch) return paidToMatch[1].trim().slice(0, 160);

  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const noiseRegex = /^(?:tax\s*invoice|cash\s*memo|receipt|payment\s*receipt|bill|gstin|date|time|tel|phone|www\.|http)/i;
  for (const line of lines.slice(0, 8)) {
    if (noiseRegex.test(line)) continue;
    if (/^[\d\s\-/:.+₹,]+$/.test(line)) continue;
    if (line.length >= 3) return line.slice(0, 160);
  }
  return 'Receipt purchase';
}

function parseReceiptText(text, ocrConfidence = 0.85, timezone = DEFAULT_TIMEZONE) {
  const description = extractMerchantFromText(text);
  const { amount, highConfidence: amountHighConf } = extractAmountFromReceiptText(text);
  const extractedDate = extractDateFromText(text, timezone);
  const dateFound = Boolean(extractedDate);
  const date = extractedDate || '';
  const reference = extractReferenceFromText(text);
  const isIncome = /\b(?:stipend|salary|refund|credited|cashback|received\s+from)\b/i.test(text);
  const type = isIncome ? 'income' : 'expense';
  const suggestion = suggestCategory(description);

  let fieldScore = 0.25;
  if (amount !== null) fieldScore += amountHighConf ? 0.35 : 0.2;
  if (dateFound) fieldScore += 0.25;
  if (description && description !== 'Receipt purchase') fieldScore += 0.15;

  const confidence = Number((Math.max(0.1, Math.min(0.99, (ocrConfidence * 0.5) + (fieldScore * 0.5)))).toFixed(2));

  const parseErrors = [];
  if (!dateFound) {
    parseErrors.push('Date could not be detected automatically — please enter it');
  }
  if (amount === null) {
    parseErrors.push('Amount could not be detected automatically — please enter it');
  }

  return [{
    rowNumber: 1,
    date,
    calendarDate: extractedDate || null,
    rawDate: date,
    description,
    amount: amount ?? '',
    type,
    reference,
    category: suggestion?.category || 'other',
    suggestedCategory: suggestion?.category || null,
    confidence,
    suggestionReason: suggestion?.reason || 'Extracted from document',
    isDraft: true,
    parseError: parseErrors.length ? parseErrors.join('; ') : null,
  }];
}

function parsePdfStatementLines(text, timezone = DEFAULT_TIMEZONE) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const linePattern = /^(\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*(?:\s+\d{2,4})?)\s+(.+?)\s+(?:(Dr|Cr|Debit|Credit)\s+)?(?:₹|Rs\.?|INR)?\s*([0-9]{1,3}(?:,[0-9]{2,3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)(?:\s+(Dr|Cr|Debit|Credit))?$/i;

  const rows = [];
  for (const line of lines) {
    const match = line.match(linePattern);
    if (!match) continue;
    const [, rawDate, rawDesc, prefixDir, rawAmount, suffixDir] = match;
    const calendarDate = tryNormalizeDate(rawDate, timezone);
    if (!calendarDate) continue;
    const cleanedAmount = cleanMoneyText(rawAmount);
    const amount = cleanedAmount ? Number(cleanedAmount) : null;
    if (!amount || amount <= 0) continue;

    const dirToken = (suffixDir || prefixDir || '').toLowerCase();
    let type = 'expense';
    if (['cr', 'credit'].includes(dirToken)) type = 'income';
    else if (['dr', 'debit'].includes(dirToken)) type = 'expense';
    else if (/\b(?:credit|cr|deposit|stipend|salary|refund)\b/i.test(rawDesc)) type = 'income';

    const description = rawDesc.trim().slice(0, 160);
    const suggestion = suggestCategory(description);
    rows.push({
      rowNumber: rows.length + 1,
      date: calendarDate,
      calendarDate,
      rawDate,
      description,
      amount,
      type,
      reference: extractReferenceFromText(line),
      category: suggestion?.category || 'other',
      suggestedCategory: suggestion?.category || null,
      confidence: 0.85,
      suggestionReason: suggestion?.reason || 'Extracted from PDF statement',
      isDraft: true,
      parseError: null,
    });
  }
  return rows;
}

function hasStatementStructure(text) {
  return /\b(?:account\s+statement|bank\s+statement|statement\s+of\s+account|statement\s+period|opening\s+balance|closing\s+balance|available\s+balance|ledger\s+balance|narration|particulars|withdrawal|deposit|debit|credit|ifsc|account\s*no|a\/c\s*no|transaction\s+history)\b/i.test(text);
}

function hasReceiptStructure(text) {
  return /\b(?:tax\s*invoice|cash\s*memo|payment\s*receipt|receipt|gstin|cgst|sgst|igst|subtotal|grand\s*total|net\s*amount|total\s*amount|amount\s*paid|bill\s*total|\btotal\b)\b/i.test(text);
}

function selectDocumentRows(text, ocrConfidence = 0.85, timezone = DEFAULT_TIMEZONE) {
  const statementRows = parsePdfStatementLines(text, timezone);
  if (statementRows.length >= 2) {
    return statementRows;
  }
  if (statementRows.length === 1) {
    if (hasStatementStructure(text) || !hasReceiptStructure(text)) {
      return statementRows;
    }
  }
  return parseReceiptText(text, ocrConfidence, timezone);
}

async function extractDocument(userId, file) {
  const kind = detectFileKind(file);
  const profile = userId ? await Profile.findOne({ userId }).select('timezone').lean() : null;
  const timezone = profile?.timezone || DEFAULT_TIMEZONE;
  const originalFilename = path.basename(String(file.originalname || `upload.${kind}`).replace(/\\/g, '/')).slice(0, 255);

  let text = '';
  let ocrConfidence = 0.9;
  let extractionMethod = 'pdf_text';
  let rows = [];
  let ocrPagesProcessed = null;

  if (kind === 'image') {
    extractionMethod = 'image_ocr';
    try {
      const ocr = await runOcrOnBuffer(file.buffer);
      text = ocr.text;
      ocrConfidence = ocr.confidence;
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(422, 'VALIDATION_ERROR', 'Could not read the uploaded image. Try a clearer JPG, PNG, or WebP.');
    }
    rows = parseReceiptText(text, ocrConfidence, timezone);
  } else {
    const parser = new PDFParse({ data: file.buffer });
    try {
      const parsed = await parser.getText();
      text = parsed?.text || '';
      if (text.trim().length < 30) {
        extractionMethod = 'pdf_ocr_fallback';
        const screenshot = await parser.getScreenshot({ first: MAX_OCR_PAGES });
        const pages = screenshot?.pages || [];
        ocrPagesProcessed = pages.length;
        const ocrTexts = [];
        let confSum = 0;
        for (const page of pages) {
          if (!page?.data) continue;
          const ocr = await runOcrOnBuffer(Buffer.from(page.data));
          ocrTexts.push(ocr.text);
          confSum += ocr.confidence;
        }
        text = ocrTexts.join('\n');
        ocrConfidence = pages.length ? confSum / pages.length : 0.5;
      }
    } catch (err) {
      if (err instanceof HttpError) throw err;
      const msg = String(err?.name || err?.message || '').toLowerCase();
      if (msg.includes('password')) {
        throw new HttpError(422, 'VALIDATION_ERROR', 'Password-protected PDFs are not supported. Upload an unlocked PDF.');
      }
      throw new HttpError(422, 'VALIDATION_ERROR', 'Could not parse the uploaded PDF. Ensure it is a valid, uncorrupted PDF.');
    } finally {
      await parser.destroy().catch(() => {});
    }

    rows = selectDocumentRows(text, ocrConfidence, timezone);
  }

  const annotatedRows = userId
    ? await annotateDuplicates(userId, rows, timezone)
    : rows.map((r) => ({ ...r, duplicateStatus: 'none', duplicateReason: null, duplicateMatches: [], defaultInclude: true }));

  return {
    source: kind === 'image' ? 'ocr' : 'pdf',
    originalFilename,
    extractionMethod,
    ocrPagesProcessed,
    ocrPageLimit: extractionMethod === 'pdf_ocr_fallback' ? MAX_OCR_PAGES : null,
    ocrConfidence: Number(ocrConfidence.toFixed(2)),
    rawTextPreview: text.trim().slice(0, 600),
    isDraft: true,
    rows: annotatedRows,
  };
}

module.exports = {
  extractDocument,
  detectFileKind,
  preprocessImageForOcr,
  parseReceiptText,
  parsePdfStatementLines,
  selectDocumentRows,
  extractDateFromText,
  extractAmountFromReceiptText,
  MAX_DOC_BYTES,
  MAX_OCR_PAGES,
};
