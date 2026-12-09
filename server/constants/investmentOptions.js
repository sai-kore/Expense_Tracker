const DISCLAIMER = 'Illustrative educational estimate only. Returns are assumptions, not guarantees or personalized financial advice. Values exclude taxes, fees, inflation, and market volatility; actual outcomes can be lower or negative.';

const OPTIONS = Object.freeze([
  Object.freeze({
    id: 'index_fund', label: 'Broad index fund SIP',
    annualReturnScenarios: Object.freeze({ conservative: 4, moderate: 8, optimistic: 12 }),
    riskLevel: 'high',
    description: 'Illustrative diversified equity index exposure with market risk.',
    disclaimer: DISCLAIMER,
  }),
  Object.freeze({
    id: 'liquid_fund', label: 'Liquid fund SIP',
    annualReturnScenarios: Object.freeze({ conservative: 3, moderate: 5, optimistic: 7 }),
    riskLevel: 'low',
    description: 'Illustrative short-duration debt exposure; returns and principal are not guaranteed.',
    disclaimer: DISCLAIMER,
  }),
  Object.freeze({
    id: 'digital_gold', label: 'Digital gold SIP',
    annualReturnScenarios: Object.freeze({ conservative: -5, moderate: 5, optimistic: 15 }),
    riskLevel: 'high',
    description: 'Illustrative gold-price exposure with price, spread, and platform risks.',
    disclaimer: DISCLAIMER,
  }),
]);

const OPTION_BY_ID = new Map(OPTIONS.map((option) => [option.id, option]));

function listInvestmentOptions() {
  return OPTIONS.map((option) => ({
    id: option.id,
    label: option.label,
    annualReturnScenarios: { ...option.annualReturnScenarios },
    riskLevel: option.riskLevel,
    description: option.description,
    disclaimer: option.disclaimer,
  }));
}

module.exports = { DISCLAIMER, OPTIONS, OPTION_BY_ID, listInvestmentOptions };
