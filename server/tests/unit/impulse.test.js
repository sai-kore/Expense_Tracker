const { purchaseTimeTriggers } = require('../../services/impulse.service');

describe('impulse purchase-time signals', () => {
  const timezone = 'Asia/Kolkata';

  test('ignores creation time when deciding whether a purchase was on a weekend', () => {
    expect(purchaseTimeTriggers({
      date: new Date('2026-03-09T06:00:00.000Z'),
      createdAt: new Date('2026-03-07T17:30:00.000Z'),
    }, timezone))
      .toEqual([]);
    expect(purchaseTimeTriggers({ date: new Date('2026-03-07T06:00:00.000Z') }, timezone))
      .toEqual(['weekend_purchase']);
  });

  test('does not treat a date-only transaction midnight as a late-night purchase', () => {
    expect(purchaseTimeTriggers({ date: new Date('2026-03-06T18:30:00.000Z'), hasPurchaseTime: false }, timezone))
      .toEqual(['weekend_purchase']);
  });

  test('detects late-night purchases when the transaction date includes a time', () => {
    expect(purchaseTimeTriggers({ date: new Date('2026-03-07T17:30:00.000Z'), hasPurchaseTime: true }, timezone))
      .toEqual(['weekend_purchase', 'late_night_entry']);
  });

  test('uses the historical event date and does not infer a purchase time from import creation time', () => {
    expect(purchaseTimeTriggers({
      date: new Date('2026-10-10T18:30:00.000Z'),
      createdAt: new Date('2026-12-10T10:00:00.000Z'),
      hasPurchaseTime: false,
    }, timezone)).toEqual(['weekend_purchase']);
  });
});
