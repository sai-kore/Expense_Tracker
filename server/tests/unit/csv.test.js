const { parseCsv, resolveMapping, parseCsvDate, parseCsvEventDate } = require('../../services/csv.service');
const { transactionFingerprint } = require('../../utils/fingerprint');

describe('CSV import helpers', () => {
  test('parses headers and rows and detects common bank statement columns', async () => {
    const parsed = await parseCsv(Buffer.from('Transaction Date,Narration,Amount,Type\n2026-12-01,Coffee,45.50,expense\n'));
    expect(parsed.headers).toEqual(['Transaction Date', 'Narration', 'Amount', 'Type']);
    expect(resolveMapping(parsed.headers)).toEqual({ date: 'Transaction Date', description: 'Narration', amount: 'Amount', type: 'Type' });
    expect(parsed.rows).toHaveLength(1);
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

  test('fingerprint normalizes text but distinguishes separate source rows', () => {
    const shared = { date: new Date('2026-12-01T00:00:00.000Z'), amountPaise: 4550, type: 'expense' };
    expect(transactionFingerprint({ ...shared, description: 'Coffee  Shop' })).toBe(transactionFingerprint({ ...shared, description: ' coffee shop ' }));
    expect(transactionFingerprint({ ...shared, description: 'Coffee Shop', sourceIdentity: 'batch-a:2' }))
      .not.toBe(transactionFingerprint({ ...shared, description: 'Coffee Shop', sourceIdentity: 'batch-a:3' }));
  });
});
