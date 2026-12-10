const mongoose = require('mongoose');

const transactionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  description: { type: String, required: true, trim: true, minlength: 1, maxlength: 160 },
  amountPaise: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  type: { type: String, required: true, enum: ['income', 'expense'] },
  category: { type: String, required: true, trim: true, minlength: 1, maxlength: 40 },
  categorySource: { type: String, enum: ['user', 'auto'], default: 'auto', required: true },
  spendingIntent: { type: String, enum: ['planned', 'impulse'] },
  anomalyFeedback: { type: String, enum: ['useful', 'incorrect'] },
  date: { type: Date, required: true },
  hasPurchaseTime: { type: Boolean, default: false },
  notes: { type: String, default: '', maxlength: 500 },
  reference: { type: String, default: '', trim: true, maxlength: 120 },
  source: { type: String, enum: ['manual', 'csv', 'pdf', 'ocr'], default: 'manual', required: true },
  importId: { type: mongoose.Schema.Types.ObjectId, ref: 'ImportBatch' },
  fingerprint: { type: String, trim: true, match: /^[a-f0-9]{64}$/i },
  dedupKey: { type: String, trim: true, match: /^[a-f0-9]{64}$/i },
}, { timestamps: true, strict: 'throw', versionKey: false });

transactionSchema.pre('validate', function validateImportFields() {
  if (['csv', 'pdf', 'ocr'].includes(this.source) && !this.importId) this.invalidate('importId', 'is required for imported transactions');
  if (['csv', 'pdf', 'ocr'].includes(this.source) && !this.fingerprint) this.invalidate('fingerprint', 'is required for imported transactions');
});
transactionSchema.index({ userId: 1, date: -1, _id: -1 });
transactionSchema.index({ userId: 1, type: 1, date: -1 });
transactionSchema.index({ userId: 1, category: 1, date: -1 });
transactionSchema.index({ userId: 1, dedupKey: 1 });
transactionSchema.index({ userId: 1, reference: 1 });
transactionSchema.index({ userId: 1, fingerprint: 1 }, { unique: true, partialFilterExpression: { fingerprint: { $type: 'string' } } });

module.exports = mongoose.models.Transaction || mongoose.model('Transaction', transactionSchema);
