const { parseCsv, resolveMapping, parseCsvDate, parseCsvEventDate, detectDelimiter, previewCsv } = require('../../services/csv.service');
const { transactionFingerprint, transactionDedupKey, normalizeReference } = require('../../utils/fingerprint');
const { detectFileKind, parseReceiptText, parsePdfStatementLines, selectDocumentRows } = require('../../services/documentExtract.service');

describe('CSV import helpers', () => {
  test('parses headers and rows and detects common bank statement columns', async () => {
    const parsed = await parseCsv(Buffer.from('Transaction Date,Narration,Amount,Type\n2026-12-01,Coffee,45.50,expense\n'));
    expect(parsed.headers).toEqual(['Transaction Date', 'Narration', 'Amount', 'Type']);
    expect(resolveMapping(parsed.headers)).toEqual({ date: 'Transaction Date', description: 'Narration', amount: 'Amount', type: 'Type' });
    expect(parsed.rows).toHaveLength(1);
  });

  test('does not assume a date format when slash dates are ambiguous', async () => {
    const preview = await previewCsv({
      originalname: 'ambiguous-dates.csv',
      buffer: Buffer.from('Date,Description,Amount,Type\n01/02/2026,Coffee,45,expense\n'),
    });
    expect(preview).toMatchObject({
      dateFormatNeeded: true,
      dateFormatAmbiguous: true,
      suggestedDateFormat: null,
    });
    expect(preview.rows[0].calendarDate).toBeNull();
    expect(preview.rows[0].parseError).toMatch(/Ambiguous date/);
  });

  test('requires explicit mapping for ambiguous aliases and explicit format for slash dates', () => {
    expect(() => resolveMapping(['Date', 'Transaction Date', 'Description', 'Amount', 'Type'])).toThrow(/ambiguous/i);
    expect(() => parseCsvDate('01/02/2026', undefined, 'Asia/Kolkata')).toThrow(/Ambiguous/);
    expect(parseCsvDate('01/02/2026', 'DD/MM/YYYY', 'Asia/Kolkata').toISOString()).toBe('2026-01-31T18:30:00.000Z');
  });

  test('preserves purchase-time precision without fabricating a time for calendar dates', () => {
    expect(parseCsvEventDate('2026-10-10', undefined, 'Asia/Kolkata')).toMatchObject({ hasPurchaseTime: false });
    expect(parseCsvEventDate('2026-10-10T17:30:00.000Z', undefined, 'Asia/Kolkata')).toMatchObject({
      date: new Date('2026-10-10T17:30:00.000Z'), hasPurchaseTime: true,
    });
  });

  test('fingerprints are stable across imports and distinguish repeated rows within one import', () => {
    const shared = { date: new Date('2026-12-01T00:00:00.000Z'), amountPaise: 4550, type: 'expense' };
    expect(transactionFingerprint({ ...shared, description: 'Coffee  Shop' })).toBe(transactionFingerprint({ ...shared, description: ' coffee shop ' }));
    expect(transactionFingerprint({ ...shared, description: 'Coffee Shop' }))
      .toBe(transactionFingerprint({ ...shared, description: 'Coffee Shop' }));
    expect(transactionFingerprint({ ...shared, description: 'Coffee Shop', duplicateOrdinal: 1 }))
      .not.toBe(transactionFingerprint({ ...shared, description: 'Coffee Shop' }));
    expect(transactionFingerprint({ ...shared, description: 'Lunch', reference: 'UTR 1234' }))
      .toBe(transactionFingerprint({ ...shared, description: 'Different details', reference: 'UTR1234' }));
  });

  test('detects semicolon/tab/pipe delimiters and supports separate Debit/Credit columns with ₹ formatting', async () => {
    const tsv = 'Date\tDescription\tDebit\tCredit\tUTR\n10 Dec\tCollege fees\t₹2,000\t—\tUTR12345\n11 Dec\tInternship stipend\t—\t₹10,000\tUTR67890\n';
    expect(detectDelimiter(Buffer.from(tsv))).toBe('\t');
    const preview = await previewCsv({
      originalname: 'indian-bank.csv',
      buffer: Buffer.from(tsv),
    });
    expect(preview.delimiter).toBe('\t');
    expect(preview.mappingComplete).toBe(true);
    expect(preview.rows).toHaveLength(2);
    expect(preview.rows[0]).toMatchObject({
      description: 'College fees',
      amount: 2000,
      type: 'expense',
      reference: 'UTR12345',
    });
    expect(preview.rows[1]).toMatchObject({
      description: 'Internship stipend',
      amount: 10000,
      type: 'income',
      reference: 'UTR67890',
    });
  });

  test('computes stable cross-import dedupKey and normalizes references', () => {
    const k1 = transactionDedupKey({ calendarDate: '2026-12-10', amountPaise: 200000, type: 'expense', description: 'College  Fees' });
    const k2 = transactionDedupKey({ calendarDate: '2026-12-10', amountPaise: 200000, type: 'expense', description: 'college fees' });
    expect(k1).toBe(k2);
    expect(normalizeReference(' utr 1234 56 ')).toBe('UTR123456');
  });

  test('validates document magic bytes and extracts receipt & PDF statement drafts', () => {
    expect(() => detectFileKind({
      originalname: 'fake.pdf',
      mimetype: 'application/pdf',
      buffer: Buffer.from('not a pdf'),
    })).toThrow(/Invalid PDF/);

    expect(detectFileKind({
      originalname: 'receipt.png',
      mimetype: 'image/png',
      buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    })).toBe('image');

    const receiptRows = parseReceiptText('Campus Bookstore\nDate: 10 Dec 2026\nTotal: ₹450.00\nUTR: UPI998877\n', 0.9, 'Asia/Kolkata');
    expect(receiptRows).toHaveLength(1);
    expect(receiptRows[0]).toMatchObject({
      description: 'Campus Bookstore',
      amount: 450,
      date: '2026-12-10',
      type: 'expense',
      reference: 'UPI998877',
      isDraft: true,
    });

    const pdfRows = parsePdfStatementLines('10/12/2026 Zomato Order Dr 250.00\n11/12/2026 Stipend Credit Cr 10,000.00\n', 'Asia/Kolkata');
    expect(pdfRows).toHaveLength(2);
    expect(pdfRows[0]).toMatchObject({ date: '2026-12-10', description: 'Zomato Order', amount: 250, type: 'expense' });
    expect(pdfRows[1]).toMatchObject({ date: '2026-12-11', description: 'Stipend Credit', amount: 10000, type: 'income' });
  });

  test('does not invent today date for receipts missing a date and returns a validation error', () => {
    const noDateRows = parseReceiptText('Campus Bookstore\nTotal: ₹450.00\n', 0.9, 'Asia/Kolkata');
    expect(noDateRows).toHaveLength(1);
    expect(noDateRows[0]).toMatchObject({
      date: '',
      calendarDate: null,
      rawDate: '',
      amount: 450,
      description: 'Campus Bookstore',
    });
    expect(noDateRows[0].parseError).toMatch(/date/i);

    const noDateOrAmountRows = parseReceiptText('Campus Bookstore\nThank you for visiting\n', 0.9, 'Asia/Kolkata');
    expect(noDateOrAmountRows).toHaveLength(1);
    expect(noDateOrAmountRows[0]).toMatchObject({
      date: '',
      calendarDate: null,
      amount: '',
    });
    expect(noDateOrAmountRows[0].parseError).toMatch(/date/i);
    expect(noDateOrAmountRows[0].parseError).toMatch(/amount/i);
  });

  test('preserves a valid single-row bank statement instead of routing it to receipt parsing', () => {
    const singleStatement = [
      'HDFC Bank - Account Statement',
      'Date       Narration         Amount',
      '10/12/2026 Zomato Order Dr 250.00',
    ].join('\n');
    const rows = selectDocumentRows(singleStatement, 0.9, 'Asia/Kolkata');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      date: '2026-12-10',
      description: 'Zomato Order',
      amount: 250,
      type: 'expense',
      parseError: null,
    });

    const receiptWithDateLine = [
      'Campus Cafe',
      'Tax Invoice',
      '10/12/2026 Coffee 150.00',
      'Total: ₹150.00',
    ].join('\n');
    const receiptRows = selectDocumentRows(receiptWithDateLine, 0.9, 'Asia/Kolkata');
    expect(receiptRows).toHaveLength(1);
    expect(receiptRows[0]).toMatchObject({
      description: 'Campus Cafe',
      amount: 150,
      date: '2026-12-10',
    });
  });
});
