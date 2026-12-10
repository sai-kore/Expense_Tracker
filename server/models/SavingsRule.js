const mongoose = require('mongoose');
const roundUpSteps = [100, 500, 1000, 5000, 10000];

const savingsRuleSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  roundUpEnabled: { type: Boolean, default: false },
  roundUpToPaise: { type: Number, enum: roundUpSteps, default: 1000 },
  lowSpendStreakEnabled: { type: Boolean, default: false },
  streakDays: { type: Number, min: 2, max: 30, validate: Number.isInteger, default: 3 },
  dailySavingsLimitPaise: { type: Number, min: 0, validate: Number.isSafeInteger, default: 10000 },
  monthlySavingsLimitPaise: { type: Number, min: 0, validate: Number.isSafeInteger, default: 300000 },
  weeklyContributionEnabled: { type: Boolean, default: false },
  weeklyContributionAmountPaise: { type: Number, min: 0, validate: Number.isSafeInteger, default: 10000 },
  automationGoalId: { type: mongoose.Schema.Types.ObjectId, ref: 'SavingsGoal' },
  lowSpendRewardPaise: { type: Number, min: 1, validate: Number.isSafeInteger, default: 2000 },
  lastEvaluatedAt: { type: Date },
  lastEvaluatedDate: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
  lastEvaluationStatus: { type: String, enum: ['allocated', 'already_allocated', 'insufficient_history', 'not_qualified', 'skipped'] },
}, { timestamps: true, strict: 'throw', versionKey: false });

savingsRuleSchema.index({ userId: 1 }, { unique: true });

module.exports = mongoose.models.SavingsRule || mongoose.model('SavingsRule', savingsRuleSchema);
