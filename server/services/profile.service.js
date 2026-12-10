const Profile = require('../models/Profile');
const Transaction = require('../models/Transaction');
const { rupeesToPaise, paiseToRupees } = require('../utils/money');
const { utcCalendarDate } = require('../utils/date');
const { HttpError } = require('../utils/errors');
const { calculateRiskAssessment } = require('./risk.service');

function dateOnly(value) {
  return value ? new Date(value).toISOString().slice(0, 10) : null;
}

function toProfileDto(profile) {
  const riskProfile = calculateRiskAssessment(profile);
  return {
    id: String(profile._id),
    monthlyAllowance: paiseToRupees(profile.monthlyAllowancePaise),
    monthlyStipend: paiseToRupees(profile.monthlyStipendPaise),
    monthlyOtherIncome: paiseToRupees(profile.monthlyOtherIncomePaise),
    openingBalance: profile.openingBalancePaise === undefined ? null : paiseToRupees(profile.openingBalancePaise),
    openingBalanceAsOf: dateOnly(profile.openingBalanceAsOf),
    currency: profile.currency,
    timezone: profile.timezone,
    riskTolerance: profile.riskTolerance,
    savingsTarget: paiseToRupees(profile.savingsTargetPaise),
    riskAssessment: riskProfile.status === 'assessed' ? {
      incomeRegularity: profile.riskAssessment.incomeRegularity,
      monthlyEssentialExpenses: paiseToRupees(profile.riskAssessment.monthlyEssentialExpensesPaise),
      existingSavings: paiseToRupees(profile.riskAssessment.existingSavingsPaise),
      investmentHorizonMonths: profile.riskAssessment.investmentHorizonMonths,
      lossComfort: profile.riskAssessment.lossComfort,
    } : null,
    riskProfile,
    fixedExpenses: profile.fixedExpenses.map((expense) => ({
      id: String(expense._id), name: expense.name, amount: paiseToRupees(expense.amountPaise),
      category: expense.category, dueDay: expense.dueDay, dueMonth: expense.dueMonth,
      isEssential: expense.isEssential, recurrence: expense.recurrence || 'monthly', isActive: expense.isActive !== false,
    })),
  };
}

function baselineFromBody(body) {
  return {
    amount: body.openingBalance === undefined ? undefined : rupeesToPaise(body.openingBalance, { allowZero: true }),
    asOf: body.openingBalanceAsOf ? utcCalendarDate(body.openingBalanceAsOf) : undefined,
  };
}

async function getProfile(userId) {
  const profile = await Profile.findOne({ userId });
  if (!profile) throw new HttpError(404, 'PROFILE_NOT_FOUND', 'Profile has not been set up');
  return toProfileDto(profile);
}

async function putProfile(userId, body) {
  const existing = await Profile.findOne({ userId });
  const baseline = baselineFromBody(body);
  if (existing) {
    const baselineChanged = existing.openingBalancePaise !== baseline.amount
      || (existing.openingBalanceAsOf?.getTime() ?? null) !== (baseline.asOf?.getTime() ?? null);
    if (baselineChanged && await Transaction.exists({ userId })) {
      throw new HttpError(409, 'OPENING_BALANCE_LOCKED', 'Opening balance cannot be changed after transactions exist');
    }
  }

  const existingExpenses = new Map((existing?.fixedExpenses || []).map((expense) => [String(expense._id), expense]));
  const fields = {
    userId,
    monthlyAllowancePaise: rupeesToPaise(body.monthlyAllowance, { allowZero: true }),
    monthlyStipendPaise: rupeesToPaise(body.monthlyStipend, { allowZero: true }),
    monthlyOtherIncomePaise: rupeesToPaise(body.monthlyOtherIncome, { allowZero: true }),
    savingsTargetPaise: rupeesToPaise(body.savingsTarget, { allowZero: true }),
    riskTolerance: body.riskTolerance,
    riskAssessment: body.riskAssessment ? {
      incomeRegularity: body.riskAssessment.incomeRegularity,
      monthlyEssentialExpensesPaise: rupeesToPaise(body.riskAssessment.monthlyEssentialExpenses, { allowZero: true }),
      existingSavingsPaise: rupeesToPaise(body.riskAssessment.existingSavings, { allowZero: true }),
      investmentHorizonMonths: body.riskAssessment.investmentHorizonMonths,
      lossComfort: body.riskAssessment.lossComfort,
    } : undefined,
    timezone: body.timezone,
    currency: 'INR',
    fixedExpenses: body.fixedExpenses.map((item) => {
      const preserved = item.id ? existingExpenses.get(item.id) : null;
      return {
        ...(preserved ? { _id: preserved._id } : {}),
        name: item.name,
        amountPaise: rupeesToPaise(item.amount),
        category: item.category,
        dueDay: item.dueDay,
        isEssential: item.isEssential,
        recurrence: item.recurrence || 'monthly',
        ...(item.dueMonth ? { dueMonth: item.dueMonth } : {}),
        isActive: item.isActive !== false,
      };
    }),
  };
  if (baseline.amount !== undefined) {
    fields.openingBalancePaise = baseline.amount;
    fields.openingBalanceAsOf = baseline.asOf;
  }

  let profile;
  if (existing) {
    const { userId: _userId, ...mutableFields } = fields;
    Object.assign(existing, mutableFields);
    if (baseline.amount === undefined) {
      existing.openingBalancePaise = undefined;
      existing.openingBalanceAsOf = undefined;
    }
    profile = await existing.save();
  } else {
    profile = await Profile.create(fields);
  }
  return toProfileDto(profile);
}

module.exports = { getProfile, putProfile, toProfileDto };
