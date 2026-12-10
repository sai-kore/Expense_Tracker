const { buildDecisionSupport, evaluateOptionSuitability } = require('../../services/investmentRecommendation.service');
const { OPTION_BY_ID } = require('../../constants/investmentOptions');

function baseLiquidity(overrides = {}) {
  return {
    actualCash: 40000,
    reservedSavings: 5000,
    upcomingEssentialExpenses: 4000,
    upcomingPlannedBills: 5000,
    availableToSpend: 30000,
    requiredLiquidityReserve: 12000,
    maxSafeMonthlyInvestment: 18000,
    riskReserveMonths: 2,
    runwayDays: 45,
    recommendation: 'proceed',
    riskAssessment: {
      status: 'assessed',
      score: 75,
      level: 'growth_oriented',
      essentialExpenseRatio: 0.35,
      runwayMonths: 6,
    },
    ...overrides,
  };
}

function baseProfile(overrides = {}) {
  return {
    savingsTargetPaise: 200000, // ₹2,000/mo
    riskTolerance: 'high',
    riskAssessment: {
      incomeRegularity: 'regular',
      monthlyEssentialExpensesPaise: 600000,
      existingSavingsPaise: 3600000,
      investmentHorizonMonths: 60,
      lossComfort: 'high',
    },
    ...overrides,
  };
}

describe('explainable investment decision-support system', () => {
  test('recommends proceeding when all 6 factors are favorable', () => {
    const result = buildDecisionSupport({
      proposedMonthlyAmount: 2000,
      durationMonths: 60,
      selectedOptionId: 'index_fund',
      selectedScenario: 'moderate',
      worstCaseGain: 25000,
      liquidity: baseLiquidity(),
      profile: baseProfile(),
      savingsRule: null,
      exposure: { overexposed: false, volatileExposurePercent: 20 },
    });

    expect(result.verdict).toBe('suitable_to_proceed');
    expect(result.recommendation).toBe('proceed');
    expect(result.recommendedMonthlyAmount).toBe(16000); // 18000 - 2000 savings commitment
    expect(result.monthlySavingsCommitment).toBe(2000);
    expect(result.factors).toHaveLength(6);
    expect(result.factors.map((f) => f.key)).toEqual([
      'risk_profile',
      'emergency_cash',
      'essential_expenses',
      'savings_commitments',
      'investment_duration',
      'loss_tolerance',
    ]);
    expect(result.factors.every((f) => f.status === 'favorable' && f.explanation.length > 10)).toBe(true);
  });

  test('protects monthly savings commitments (including weekly rule) and recommends reducing amount', () => {
    const result = buildDecisionSupport({
      proposedMonthlyAmount: 17000,
      durationMonths: 36,
      selectedOptionId: 'liquid_fund',
      selectedScenario: 'moderate',
      worstCaseGain: 25000,
      liquidity: baseLiquidity({ maxSafeMonthlyInvestment: 18000 }),
      profile: baseProfile({ savingsTargetPaise: 300000 }), // ₹3,000/mo
      savingsRule: { weeklyContributionEnabled: true, weeklyContributionAmountPaise: 100000 }, // ₹4,000/mo
      exposure: { overexposed: false },
    });

    expect(result.verdict).toBe('reduce_amount');
    expect(result.recommendation).toBe('reduce');
    expect(result.monthlySavingsCommitment).toBe(4000);
    expect(result.recommendedMonthlyAmount).toBe(14000);
    const savingsFactor = result.factors.find((f) => f.key === 'savings_commitments');
    expect(savingsFactor.status).toBe('caution');
    expect(savingsFactor.explanation).toContain('4,000');
  });

  test('defers when emergency cash is missing or critically low', () => {
    const missingCash = buildDecisionSupport({
      proposedMonthlyAmount: 1000,
      durationMonths: 24,
      selectedOptionId: 'liquid_fund',
      selectedScenario: 'moderate',
      worstCaseGain: 1000,
      liquidity: baseLiquidity({ actualCash: null, maxSafeMonthlyInvestment: null, recommendation: 'defer' }),
      profile: baseProfile(),
      savingsRule: null,
      exposure: null,
    });
    expect(missingCash.verdict).toBe('defer_and_build_buffer');
    expect(missingCash.recommendation).toBe('defer');
    expect(missingCash.factors.find((f) => f.key === 'emergency_cash').status).toBe('unknown');

    const lowRunway = buildDecisionSupport({
      proposedMonthlyAmount: 1000,
      durationMonths: 24,
      selectedOptionId: 'liquid_fund',
      selectedScenario: 'moderate',
      worstCaseGain: 1000,
      liquidity: baseLiquidity({ actualCash: 1500, runwayDays: 4, maxSafeMonthlyInvestment: 0, recommendation: 'defer' }),
      profile: baseProfile(),
      savingsRule: null,
      exposure: null,
    });
    expect(lowRunway.verdict).toBe('defer_and_build_buffer');
    expect(lowRunway.factors.find((f) => f.key === 'emergency_cash').status).toBe('blocker');
  });

  test('flags short duration and low loss tolerance for volatile options and suggests liquid fund', () => {
    const result = buildDecisionSupport({
      proposedMonthlyAmount: 1000,
      durationMonths: 6,
      selectedOptionId: 'digital_gold',
      selectedScenario: 'optimistic',
      worstCaseGain: -150,
      liquidity: baseLiquidity({
        riskAssessment: { status: 'assessed', score: 35, level: 'conservative', essentialExpenseRatio: 0.5, runwayMonths: 4 },
      }),
      profile: baseProfile({
        riskTolerance: 'low',
        riskAssessment: {
          incomeRegularity: 'variable',
          monthlyEssentialExpensesPaise: 500000,
          existingSavingsPaise: 2000000,
          investmentHorizonMonths: 6,
          lossComfort: 'low',
        },
      }),
      savingsRule: null,
      exposure: { overexposed: false },
    });

    expect(result.verdict).toBe('proceed_with_caution');
    expect(result.recommendation).toBe('reduce');
    expect(result.recommendedOption.optionId).toBe('liquid_fund');
    expect(result.factors.find((f) => f.key === 'investment_duration').status).toBe('blocker');
    expect(result.factors.find((f) => f.key === 'loss_tolerance').status).toBe('blocker');
    expect(result.nextSteps.some((s) => s.includes('Liquid fund'))).toBe(true);
  });

  test('evaluateOptionSuitability differentiates liquid_fund vs index_fund vs digital_gold', () => {
    const liquid = evaluateOptionSuitability({
      option: OPTION_BY_ID.get('liquid_fund'),
      durationMonths: 6,
      riskAssessment: { status: 'assessed', level: 'conservative' },
      lossComfort: { level: 'low', source: 'risk_assessment' },
      profileRiskTolerance: 'low',
    });
    const index = evaluateOptionSuitability({
      option: OPTION_BY_ID.get('index_fund'),
      durationMonths: 6,
      riskAssessment: { status: 'assessed', level: 'conservative' },
      lossComfort: { level: 'low', source: 'risk_assessment' },
      profileRiskTolerance: 'low',
    });
    expect(liquid.suitability).toBe('good_fit');
    expect(index.suitability).toBe('not_recommended');
  });
});
