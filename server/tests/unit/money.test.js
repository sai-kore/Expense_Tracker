const { rupeesToPaise, paiseToRupees, assertPaise } = require('../../utils/money');

describe('money conversion', () => {
  test('converts decimal rupees to integer paise without float drift', () => {
    expect(rupeesToPaise(120.5)).toBe(12050);
    expect(rupeesToPaise('0.10')).toBe(10);
    expect(paiseToRupees(12050)).toBe(120.5);
  });

  test('rejects excess precision, negative values, and unsafe paise', () => {
    expect(() => rupeesToPaise(1.001)).toThrow();
    expect(() => rupeesToPaise(-1)).toThrow();
    expect(() => paiseToRupees(Number.MAX_SAFE_INTEGER + 1)).toThrow();
    expect(() => assertPaise(-1)).toThrow();
  });
});
