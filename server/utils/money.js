const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

function rupeesToPaise(value, { allowZero = false } = {}) {
  if (typeof value !== 'number' && typeof value !== 'string') throw new TypeError('Money must be a number or decimal string');
  const raw = String(value).trim();
  const match = raw.match(/^([+-]?)(\d+)(?:\.(\d*))?(?:e([+-]?\d+))?$/i);
  if (!match) throw new TypeError('Money must be a finite decimal amount');

  const [, sign, whole, fraction = '', exponentText = '0'] = match;
  const exponent = Number(exponentText);
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 100) throw new RangeError('Money amount is out of range');
  const digits = BigInt(`${whole}${fraction}`);
  const scale = fraction.length - exponent;
  let paise;
  if (scale <= 2) {
    paise = digits * (10n ** BigInt(2 - scale));
  } else {
    const divisor = 10n ** BigInt(scale - 2);
    if (digits % divisor !== 0n) throw new RangeError('Money must have no more than two decimal places');
    paise = digits / divisor;
  }

  if (sign === '-') paise = -paise;
  if (paise > MAX_SAFE || paise < -MAX_SAFE) throw new RangeError('Money amount exceeds the safe integer range');
  const result = Number(paise);
  if (result < 0 || (!allowZero && result === 0)) throw new RangeError(allowZero ? 'Money cannot be negative' : 'Money must be greater than zero');
  return result;
}

function paiseToRupees(value) {
  if (!Number.isSafeInteger(value)) throw new TypeError('Paise must be a safe integer');
  return Number((value / 100).toFixed(2));
}

function assertPaise(value, { allowZero = false, signed = false } = {}) {
  if (!Number.isSafeInteger(value)) throw new TypeError('Paise must be a safe integer');
  if (!signed && value < 0) throw new RangeError('Paise cannot be negative');
  if (!allowZero && value === 0) throw new RangeError('Paise must be greater than zero');
  return value;
}

module.exports = { rupeesToPaise, paiseToRupees, assertPaise };
