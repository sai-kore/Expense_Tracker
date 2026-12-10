const mongoose = require('mongoose');

const savingsEntrySchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  goalId: { type: mongoose.Schema.Types.ObjectId, ref: 'SavingsGoal', required: true, immutable: true },
  kind: { type: String, required: true, enum: ['allocation', 'release', 'reversal'] },
  amountPaise: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  source: { type: String, required: true, enum: ['round_up', 'low_spend_streak', 'weekly_contribution', 'manual', 'surplus_recommendation', 'release', 'reversal'] },
  triggerTransactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction' },
  reversedEntryId: { type: mongoose.Schema.Types.ObjectId, ref: 'SavingsEntry' },
  roundUpRevision: { type: Number, min: 0, validate: Number.isSafeInteger },
  idempotencyKey: { type: String, trim: true, maxlength: 200 },
  note: { type: String, default: '', maxlength: 300 },
}, { timestamps: { createdAt: true, updatedAt: false }, strict: 'throw', versionKey: false });

savingsEntrySchema.pre('validate', function validateEntry() {
  if (this.kind === 'release' && this.source !== 'release') this.invalidate('source', 'must be release when kind is release');
  if (this.kind === 'reversal' && this.source !== 'reversal') this.invalidate('source', 'must be reversal when kind is reversal');
  if (this.kind === 'allocation' && ['release', 'reversal'].includes(this.source)) this.invalidate('source', 'release or reversal source cannot be used with allocation kind');
  if (this.source === 'round_up' && !this.triggerTransactionId) this.invalidate('triggerTransactionId', 'is required for a round-up entry');
  if (this.source === 'round_up' && this.roundUpRevision === undefined) this.roundUpRevision = 0;
});
savingsEntrySchema.index({ userId: 1, createdAt: -1, _id: -1 });
savingsEntrySchema.index({ userId: 1, goalId: 1, createdAt: -1 });
savingsEntrySchema.index({ userId: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } });
savingsEntrySchema.index({ userId: 1, triggerTransactionId: 1, source: 1, roundUpRevision: 1 }, { unique: true, partialFilterExpression: { triggerTransactionId: { $type: 'objectId' }, source: 'round_up' } });
savingsEntrySchema.index({ userId: 1, reversedEntryId: 1 }, { unique: true, partialFilterExpression: { reversedEntryId: { $type: 'objectId' } } });

module.exports = mongoose.models.SavingsEntry || mongoose.model('SavingsEntry', savingsEntrySchema);
