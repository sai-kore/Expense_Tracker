const mongoose = require('mongoose');

const safetySnapshotSchema = new mongoose.Schema({
  actualCashPaise: { type: Number, default: null },
  reservedSavingsPaise: { type: Number, default: 0 },
  upcomingEssentialPaise: { type: Number, default: 0 },
  maxSafePaise: { type: Number, default: null },
  dailyUsedPaise: { type: Number, default: 0 },
  dailyLimitPaise: { type: Number, default: 0 },
  monthlyUsedPaise: { type: Number, default: 0 },
  monthlyLimitPaise: { type: Number, default: 0 },
}, { _id: false });

const savingsAutomationLogSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  ruleType: { type: String, required: true, enum: ['round_up', 'low_spend_streak', 'weekly_contribution'] },
  status: { type: String, required: true, enum: ['allowed', 'skipped'] },
  reasonCode: { type: String, required: true, trim: true, maxlength: 80 },
  reasonMessage: { type: String, required: true, trim: true, maxlength: 300 },
  attemptedAmountPaise: { type: Number, min: 0, default: 0, validate: Number.isSafeInteger },
  allocatedAmountPaise: { type: Number, min: 0, default: 0, validate: Number.isSafeInteger },
  goalId: { type: mongoose.Schema.Types.ObjectId, ref: 'SavingsGoal' },
  goalName: { type: String, trim: true, maxlength: 80 },
  triggerTransactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction' },
  entryId: { type: mongoose.Schema.Types.ObjectId, ref: 'SavingsEntry' },
  safetySnapshot: { type: safetySnapshotSchema, default: undefined },
  evaluatedAt: { type: Date, default: Date.now },
}, { strict: 'throw', versionKey: false });

savingsAutomationLogSchema.index({ userId: 1, evaluatedAt: -1, _id: -1 });

module.exports = mongoose.models.SavingsAutomationLog || mongoose.model('SavingsAutomationLog', savingsAutomationLogSchema);
