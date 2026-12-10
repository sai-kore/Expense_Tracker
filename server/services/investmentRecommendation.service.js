const { DISCLAIMER, OPTION_BY_ID, listInvestmentOptions } = require('../constants/investmentOptions');

const VERDICT_LABELS = Object.freeze({
  suitable_to_proceed: 'Good fit to explore',
  proceed_with_caution: 'Proceed with caution',
  reduce_amount: 'Consider a smaller amount',
  defer_and_build_buffer: 'Pause and build your safety buffer first',
});

function roundMoney(value) {
  return Math.round(Number(value) * 100) / 100;
}

function formatInr(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return 'unknown';
  return `₹${num.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function resolveLossComfort(profile, riskAssessment) {
  const assessed = profile?.riskAssessment?.lossComfort;
  if (assessed === 'low' || assessed === 'moderate' || assessed === 'high') {
    return { level: assessed, source: 'risk_assessment' };
  }
  const fallback = profile?.riskTolerance;
  if (fallback === 'low' || fallback === 'moderate' || fallback === 'high') {
    return { level: fallback, source: 'profile_tolerance' };
  }
  return { level: 'low', source: 'conservative_default' };
}

function resolveMonthlySavingsCommitment(profile, savingsRule) {
  const targetRupees = profile?.savingsTargetPaise ? roundMoney(profile.savingsTargetPaise / 100) : 0;
  const weeklyRupees = savingsRule?.weeklyContributionEnabled && savingsRule?.weeklyContributionAmountPaise
    ? roundMoney((savingsRule.weeklyContributionAmountPaise * 4) / 100)
    : 0;
  const effectiveRupees = Math.max(targetRupees, weeklyRupees);
  return {
    monthlyTarget: targetRupees,
    weeklyRuleMonthlyEquivalent: weeklyRupees,
    effectiveCommitment: effectiveRupees,
  };
}

function evaluateOptionSuitability({ option, durationMonths, riskAssessment, lossComfort, profileRiskTolerance }) {
  const reasons = [];
  let status = 'good_fit';
  const downgrade = (next) => {
    if (next === 'not_recommended') status = 'not_recommended';
    else if (next === 'caution' && status === 'good_fit') status = 'caution';
  };

  const profileLevel = riskAssessment?.status === 'assessed'
    ? riskAssessment.level
    : (profileRiskTolerance === 'high' ? 'growth_oriented' : profileRiskTolerance === 'moderate' ? 'balanced' : 'conservative');

  // 1. Risk profile fit
  if (option.riskLevel === 'high') {
    if (profileLevel === 'conservative') {
      downgrade('not_recommended');
      reasons.push(`${option.label} carries high market volatility, which is above a conservative risk profile.`);
    } else if (profileLevel === 'balanced') {
      downgrade('caution');
      reasons.push(`${option.label} has higher volatility than a balanced profile typically targets; keep allocation modest.`);
    } else {
      reasons.push(`${option.label} aligns with a growth-oriented risk profile.`);
    }
  } else {
    reasons.push(`${option.label} is lower-volatility and beginner-friendly across risk profiles.`);
  }

  // 2. Investment duration fit
  if (option.riskLevel === 'high') {
    if (durationMonths < 12) {
      downgrade('not_recommended');
      reasons.push(`A ${durationMonths}-month duration is too short for high-volatility options; short-term dips may not recover in time.`);
    } else if (durationMonths < 36) {
      downgrade('caution');
      reasons.push(`A ${durationMonths}-month duration is medium-short for high-volatility options; 36+ months gives market swings more time to smooth out.`);
    } else {
      reasons.push(`A ${durationMonths}-month duration gives market-linked investments time to ride out short-term fluctuations.`);
    }
  } else if (durationMonths < 24) {
    reasons.push(`A ${durationMonths}-month duration is well suited to a lower-volatility liquid fund.`);
  }

  // 3. Ability to tolerate losses (lossComfort + conservative scenario downside)
  const conservativeReturn = option.annualReturnScenarios?.conservative ?? 0;
  if (conservativeReturn < 0) {
    if (lossComfort.level === 'low') {
      downgrade('not_recommended');
      reasons.push(`Conservative scenario assumes ${conservativeReturn}% p.a., meaning you could lose principal—unsuitable for low loss tolerance.`);
    } else if (lossComfort.level === 'moderate') {
      downgrade('caution');
      reasons.push(`Conservative scenario assumes ${conservativeReturn}% p.a., so temporary or actual losses are possible.`);
    } else {
      downgrade('caution');
      reasons.push(`Even with higher loss comfort, the conservative scenario assumes ${conservativeReturn}% p.a.; treat this only as a small diversifier.`);
    }
  } else if (option.riskLevel === 'high') {
    if (lossComfort.level === 'low') {
      downgrade('not_recommended');
      reasons.push('With low loss comfort, equity-like swings can feel stressful; a lower-volatility option is safer for starting out.');
    } else if (lossComfort.level === 'moderate') {
      downgrade('caution');
      reasons.push('Moderate loss comfort can handle some ups and downs, provided you stay invested through the full duration.');
    }
  } else if (lossComfort.level === 'low') {
    reasons.push('Lower-volatility debt exposure matches a preference for avoiding sharp drops.');
  }

  return {
    optionId: option.id,
    optionLabel: option.label,
    riskLevel: option.riskLevel,
    suitability: status,
    reasons,
  };
}

function pickBestBeginnerOption({ durationMonths, riskAssessment, lossComfort, profileRiskTolerance }) {
  const catalog = listInvestmentOptions();
  const evaluations = catalog.map((option) => evaluateOptionSuitability({
    option,
    durationMonths,
    riskAssessment,
    lossComfort,
    profileRiskTolerance,
  }));
  const rank = { good_fit: 0, caution: 1, not_recommended: 2 };
  const sorted = [...evaluations].sort((a, b) => {
    const diff = rank[a.suitability] - rank[b.suitability];
    if (diff !== 0) return diff;
    // Prefer lower risk for beginners when tied
    if (a.riskLevel !== b.riskLevel) return a.riskLevel === 'low' ? -1 : 1;
    return 0;
  });
  return { best: sorted[0], evaluations };
}

function buildDecisionSupport({
  proposedMonthlyAmount,
  durationMonths,
  selectedOptionId,
  selectedScenario,
  worstCaseGain,
  liquidity,
  profile,
  savingsRule,
  exposure,
}) {
  const riskAssessment = liquidity?.riskAssessment || { status: 'unassessed', score: null, level: null };
  const lossComfort = resolveLossComfort(profile, riskAssessment);
  const savingsCommitment = resolveMonthlySavingsCommitment(profile, savingsRule);
  const option = selectedOptionId ? OPTION_BY_ID.get(selectedOptionId) : null;

  const actualCash = liquidity?.actualCash ?? null;
  const requiredReserve = liquidity?.requiredLiquidityReserve ?? 0;
  const upcomingEssentials = liquidity?.upcomingEssentialExpenses ?? 0;
  const maxSafeBeforeSavings = liquidity?.maxSafeMonthlyInvestment ?? null;
  const safeAfterSavings = maxSafeBeforeSavings === null
    ? null
    : roundMoney(Math.max(0, maxSafeBeforeSavings - savingsCommitment.effectiveCommitment));

  const factors = [];

  // Factor 1: Risk profile
  if (riskAssessment.status === 'assessed') {
    const levelLabel = riskAssessment.level.replace('_', '-');
    const isMismatch = option?.riskLevel === 'high' && riskAssessment.level !== 'growth_oriented';
    factors.push({
      key: 'risk_profile',
      label: 'Risk profile',
      status: isMismatch ? 'caution' : 'favorable',
      valueSummary: `${levelLabel} (${riskAssessment.score}/100)`,
      explanation: isMismatch
        ? `Your assessed profile is ${levelLabel} (${riskAssessment.score}/100), while ${option.label} is high-risk. Consider a lower-volatility option or smaller allocation.`
        : `Your assessed profile is ${levelLabel} (${riskAssessment.score}/100), which is consistent with ${option ? option.label : 'this comparison'}.`,
    });
  } else {
    factors.push({
      key: 'risk_profile',
      label: 'Risk profile',
      status: 'unknown',
      valueSummary: `Unassessed (fallback: ${profile?.riskTolerance || 'low'})`,
      explanation: 'Complete the 5-factor risk assessment in Settings so recommendations can tailor volatility to your income, savings runway, and horizon.',
    });
  }

  // Factor 2: Available emergency cash
  let cashStatus = 'favorable';
  let cashSummary = '';
  let cashExplanation = '';
  if (actualCash === null) {
    cashStatus = 'unknown';
    cashSummary = 'Opening balance not set';
    cashExplanation = 'Set your opening balance in Settings so we can verify your emergency cash buffer before you commit monthly money.';
  } else if (liquidity?.runwayDays !== null && liquidity?.runwayDays < 7) {
    cashStatus = 'blocker';
    cashSummary = `${formatInr(actualCash)} (${liquidity.runwayDays} days after planned bills)`;
    cashExplanation = `Cash after upcoming planned bills covers only ${liquidity.runwayDays} days of spending. Build at least a 7–30 day emergency cushion before investing.`;
  } else if (actualCash < requiredReserve + (liquidity?.reservedSavings || 0)) {
    cashStatus = 'caution';
    cashSummary = `${formatInr(actualCash)} vs ${formatInr(requiredReserve)} reserve target`;
    cashExplanation = `Your cash buffer is below the recommended ${liquidity?.riskReserveMonths || 1}-month emergency reserve (${formatInr(requiredReserve)}). Keep new investments small until your buffer is full.`;
  } else {
    cashStatus = 'favorable';
    cashSummary = `${formatInr(actualCash)} (covers ${formatInr(requiredReserve)} reserve)`;
    cashExplanation = `Available cash covers your ${formatInr(requiredReserve)} emergency liquidity reserve.`;
  }
  factors.push({
    key: 'emergency_cash',
    label: 'Available emergency cash',
    status: cashStatus,
    valueSummary: cashSummary,
    explanation: cashExplanation,
  });

  // Factor 3: Essential expenses
  const essentialRatio = riskAssessment.essentialExpenseRatio;
  let essentialStatus = 'favorable';
  let essentialExplanation = `Upcoming 30-day essential bills are ${formatInr(upcomingEssentials)}.`;
  if (actualCash !== null && liquidity?.availableToSpend === 0 && upcomingEssentials > 0) {
    essentialStatus = 'blocker';
    essentialExplanation = `Your current cash is fully needed for reserved savings and ${formatInr(upcomingEssentials)} in upcoming essential expenses.`;
  } else if (essentialRatio !== null && essentialRatio !== undefined && essentialRatio > 0.7) {
    essentialStatus = 'caution';
    essentialExplanation = `Essential expenses take ~${Math.round(essentialRatio * 100)}% of planned monthly income, leaving a thin margin for market risk.`;
  } else if (upcomingEssentials > 0) {
    essentialExplanation = `Upcoming essential expenses (${formatInr(upcomingEssentials)}) are accounted for before calculating investable cash.`;
  }
  factors.push({
    key: 'essential_expenses',
    label: 'Essential expenses',
    status: essentialStatus,
    valueSummary: `${formatInr(upcomingEssentials)} due in 30d`,
    explanation: essentialExplanation,
  });

  // Factor 4: Monthly savings commitments
  let savingsStatus = 'favorable';
  let savingsSummary = savingsCommitment.effectiveCommitment > 0
    ? `${formatInr(savingsCommitment.effectiveCommitment)}/mo committed`
    : 'No monthly target set';
  let savingsExplanation = '';
  if (savingsCommitment.effectiveCommitment === 0) {
    savingsExplanation = 'No monthly savings commitment is configured; setting a monthly savings target helps protect your goals before investing.';
  } else if (safeAfterSavings !== null && proposedMonthlyAmount > safeAfterSavings) {
    savingsStatus = safeAfterSavings === 0 ? 'blocker' : 'caution';
    savingsExplanation = `After keeping ${formatInr(savingsCommitment.effectiveCommitment)}/mo for your savings commitment and covering essentials/reserves, ${formatInr(safeAfterSavings)}/mo remains for investing (vs ${formatInr(proposedMonthlyAmount)}/mo proposed).`;
  } else {
    savingsExplanation = `Your ${formatInr(proposedMonthlyAmount)}/mo simulation fits alongside your ${formatInr(savingsCommitment.effectiveCommitment)}/mo savings commitment.`;
  }
  factors.push({
    key: 'savings_commitments',
    label: 'Monthly savings commitments',
    status: savingsStatus,
    valueSummary: savingsSummary,
    explanation: savingsExplanation,
  });

  // Factor 5: Investment duration
  let durationStatus = 'favorable';
  let durationExplanation = '';
  if (option?.riskLevel === 'high' && durationMonths < 12) {
    durationStatus = 'blocker';
    durationExplanation = `${durationMonths} months is too short for ${option.label}; short-term market drops can leave you with less than you put in.`;
  } else if (option?.riskLevel === 'high' && durationMonths < 36) {
    durationStatus = 'caution';
    durationExplanation = `${durationMonths} months is a short-to-medium window for ${option.label}. Beginners generally see steadier outcomes over 36+ months.`;
  } else if (durationMonths < 12) {
    durationExplanation = `${durationMonths} months is a short horizon, which suits low-volatility liquid options best.`;
  } else {
    durationExplanation = `A ${durationMonths}-month horizon supports steady monthly compounding.`;
  }
  factors.push({
    key: 'investment_duration',
    label: 'Investment duration',
    status: durationStatus,
    valueSummary: `${durationMonths} month${durationMonths === 1 ? '' : 's'}`,
    explanation: durationExplanation,
  });

  // Factor 6: Ability to tolerate losses
  let lossStatus = 'favorable';
  let lossExplanation = '';
  const hasNegativeWorstCase = worstCaseGain !== null && worstCaseGain !== undefined && worstCaseGain < 0;
  if (lossComfort.level === 'low' && (option?.riskLevel === 'high' || hasNegativeWorstCase)) {
    lossStatus = 'blocker';
    lossExplanation = `Your loss comfort is low, and ${option ? option.label : 'high-risk options'} can decline in value${hasNegativeWorstCase ? ' (the conservative scenario projects a loss)' : ''}. Start with a lower-volatility option instead.`;
  } else if (hasNegativeWorstCase) {
    lossStatus = 'caution';
    lossExplanation = `The conservative scenario shows a potential loss (${formatInr(worstCaseGain)}). Only proceed if you are comfortable holding through declines.`;
  } else if (lossComfort.level === 'moderate' && option?.riskLevel === 'high') {
    lossStatus = 'caution';
    lossExplanation = 'With moderate loss comfort, expect periodic dips in value and avoid investing money you might need soon.';
  } else {
    lossExplanation = `Your loss comfort (${lossComfort.level}) aligns with the selected option's risk characteristics.`;
  }
  factors.push({
    key: 'loss_tolerance',
    label: 'Ability to tolerate losses',
    status: lossStatus,
    valueSummary: `${lossComfort.level} (${lossComfort.source.replace(/_/g, ' ')})`,
    explanation: lossExplanation,
  });

  const { best, evaluations } = pickBestBeginnerOption({
    durationMonths,
    riskAssessment,
    lossComfort,
    profileRiskTolerance: profile?.riskTolerance,
  });

  // Determine overall verdict and legacy recommendation ('proceed' | 'reduce' | 'defer')
  const hasCashBlocker = actualCash === null || liquidity?.recommendation === 'defer' || safeAfterSavings === 0;
  const needsAmountReduction = !hasCashBlocker && safeAfterSavings !== null && proposedMonthlyAmount > safeAfterSavings;
  const selectedEval = evaluations.find((item) => item.optionId === selectedOptionId);
  const hasSuitabilityIssue = selectedEval && selectedEval.suitability !== 'good_fit';
  const hasOverexposure = Boolean(option?.riskLevel === 'high' && exposure?.overexposed);

  let verdict = 'suitable_to_proceed';
  let recommendation = liquidity?.recommendation || 'proceed';
  if (hasCashBlocker) {
    verdict = 'defer_and_build_buffer';
    recommendation = 'defer';
  } else if (needsAmountReduction) {
    verdict = 'reduce_amount';
    recommendation = 'reduce';
  } else if (hasSuitabilityIssue || hasOverexposure || cashStatus === 'caution' || essentialStatus === 'caution') {
    verdict = 'proceed_with_caution';
    if (recommendation === 'proceed' && (selectedEval?.suitability === 'not_recommended' || hasOverexposure)) {
      recommendation = 'reduce';
    }
  }

  let summary = '';
  if (verdict === 'defer_and_build_buffer') {
    summary = actualCash === null
      ? 'Set your opening balance first so we can check your emergency buffer before recommending an investment amount.'
      : `Pause new investments for now and protect your emergency buffer, essential bills (${formatInr(upcomingEssentials)}), and ${formatInr(savingsCommitment.effectiveCommitment)}/mo savings commitment.`;
  } else if (verdict === 'reduce_amount') {
    summary = `Keep your monthly investment within ${formatInr(safeAfterSavings)}/mo so your essential expenses, emergency reserve, and ${formatInr(savingsCommitment.effectiveCommitment)}/mo savings commitment stay covered.`;
  } else if (verdict === 'proceed_with_caution') {
    summary = `${formatInr(proposedMonthlyAmount)}/mo fits your cash flow, but ${selectedEval?.suitability === 'not_recommended' ? `${option?.label || 'this option'} may be too volatile for your current horizon or loss comfort—consider ${best.optionLabel} instead.` : 'review the caution factors below before deciding.'}`;
  } else {
    summary = `${formatInr(proposedMonthlyAmount)}/mo in ${option?.label || best.optionLabel} fits your cash buffer, savings commitment, ${durationMonths}-month horizon, and loss comfort.`;
  }

  const nextSteps = [];
  if (actualCash === null) nextSteps.push('Add your opening cash balance in Settings to unlock personalized affordability checks.');
  if (riskAssessment.status !== 'assessed') nextSteps.push('Complete the 5-question risk assessment in Settings for tailored option matching.');
  if (verdict === 'defer_and_build_buffer' && actualCash !== null) {
    nextSteps.push('Keep cash in a safe liquid account until you cover upcoming essentials and at least 1 month of expenses.');
  }
  if (verdict === 'reduce_amount' && safeAfterSavings !== null) {
    nextSteps.push(`Try simulating ${formatInr(safeAfterSavings)}/mo or less to stay aligned with your savings commitment.`);
  }
  if (selectedEval && selectedEval.suitability !== 'good_fit' && best.optionId !== selectedOptionId) {
    nextSteps.push(`Compare ${best.optionLabel}, which is a stronger beginner fit for a ${durationMonths}-month horizon and ${lossComfort.level} loss comfort.`);
  }
  if (hasOverexposure) {
    nextSteps.push('Your existing holdings already have high volatile exposure; consider balancing with lower-risk debt/liquid options.');
  }
  if (nextSteps.length === 0) {
    nextSteps.push(`Review the conservative (${selectedScenario === 'conservative' ? 'selected' : 'worst-case'}) projection to make sure you are comfortable with lower-end outcomes.`);
  }

  return {
    verdict,
    verdictLabel: VERDICT_LABELS[verdict],
    recommendation,
    summary,
    recommendedMonthlyAmount: safeAfterSavings,
    monthlySavingsCommitment: savingsCommitment.effectiveCommitment,
    recommendedOption: {
      optionId: best.optionId,
      optionLabel: best.optionLabel,
      suitability: best.suitability,
      reason: best.reasons[0],
    },
    factors,
    optionSuitabilityById: Object.fromEntries(evaluations.map((item) => [item.optionId, item])),
    nextSteps: nextSteps.slice(0, 3),
    disclaimer: DISCLAIMER,
  };
}

module.exports = {
  VERDICT_LABELS,
  resolveLossComfort,
  resolveMonthlySavingsCommitment,
  evaluateOptionSuitability,
  pickBestBeginnerOption,
  buildDecisionSupport,
};
