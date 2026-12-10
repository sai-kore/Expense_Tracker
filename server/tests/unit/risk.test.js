const { calculateRiskAssessment } = require('../../services/risk.service');

describe('student risk-profile calculation', () => {
  test('combines income regularity, essential burden, savings runway, horizon, and loss comfort', () => {
    const result = calculateRiskAssessment({
      monthlyAllowancePaise: 1000000,
      monthlyStipendPaise: 0,
      monthlyOtherIncomePaise: 0,
      riskTolerance: 'high',
      riskAssessment: {
        incomeRegularity: 'irregular',
        monthlyEssentialExpensesPaise: 600000,
        existingSavingsPaise: 1800000,
        investmentHorizonMonths: 36,
        lossComfort: 'high',
      },
    });

    expect(result).toMatchObject({
      status: 'assessed',
      score: 65,
      level: 'balanced',
      components: {
        incomeRegularity: 0,
        essentialExpenseBurden: 15,
        savingsRunway: 15,
        investmentHorizon: 15,
        lossComfort: 20,
      },
    });
    expect(result.methodology).toContain('essential-expense burden');
  });

  test('does not present self-declared comfort as a completed assessment', () => {
    expect(calculateRiskAssessment({ riskTolerance: 'high' })).toMatchObject({
      status: 'unassessed',
      score: null,
      level: null,
    });
  });
});
