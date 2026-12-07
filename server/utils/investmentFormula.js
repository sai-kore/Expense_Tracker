const FORMULA_VERSION = 'monthly-effective-rate-v1';
const MAX_SAFE = Number.MAX_SAFE_INTEGER;

function futureValueOfMonthlyContributions({ monthlyAmountPaise, durationMonths, annualReturnBps, contributionTiming = 'end' }) {
  if (!Number.isSafeInteger(monthlyAmountPaise) || monthlyAmountPaise <= 0) throw new TypeError('monthlyAmountPaise must be a positive safe integer');
  if (!Number.isInteger(durationMonths) || durationMonths < 1 || durationMonths > 600) throw new RangeError('durationMonths must be an integer from 1 to 600');
  if (!Number.isInteger(annualReturnBps) || annualReturnBps <= -10000) throw new RangeError('annualReturnBps must be an integer greater than -10000');
  if (!['beginning', 'end'].includes(contributionTiming)) throw new TypeError('contributionTiming must be beginning or end');

  const investedAmountPaise = monthlyAmountPaise * durationMonths;
  if (!Number.isSafeInteger(investedAmountPaise)) throw new RangeError('Total contributions exceed the supported money range');

  const annualRate = annualReturnBps / 10000;
  const monthlyRate = ((1 + annualRate) ** (1 / 12)) - 1;
  let factor;
  if (Math.abs(monthlyRate) < 1e-12) factor = durationMonths;
  else factor = (((1 + monthlyRate) ** durationMonths) - 1) / monthlyRate;
  if (contributionTiming === 'beginning') factor *= (1 + monthlyRate);

  const rawValue = monthlyAmountPaise * factor;
  if (!Number.isFinite(rawValue) || rawValue < 0 || rawValue > MAX_SAFE) throw new RangeError('Estimated value exceeds the supported money range');
  const estimatedValuePaise = Math.round(rawValue);
  const estimatedGainPaise = estimatedValuePaise - investedAmountPaise;
  if (!Number.isSafeInteger(estimatedValuePaise) || !Number.isSafeInteger(estimatedGainPaise)) {
    throw new RangeError('Estimated value exceeds the supported money range');
  }
  return { monthlyRate, investedAmountPaise, estimatedValuePaise, estimatedGainPaise };
}

module.exports = { FORMULA_VERSION, futureValueOfMonthlyContributions };
