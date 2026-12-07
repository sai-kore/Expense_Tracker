const mongoose = require('mongoose');

const sourceRefSchema = new mongoose.Schema({
  kind: { type: String, required: true, enum: ['transaction', 'budget', 'profile', 'report'] },
  id: { type: mongoose.Schema.Types.ObjectId },
}, { _id: false, strict: 'throw' });

const alertSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  type: { type: String, required: true, enum: ['budget_threshold', 'unusual_spend', 'cash_shortage', 'upcoming_expense', 'savings_hint', 'liquidity_risk'] },
  severity: { type: String, required: true, enum: ['low', 'moderate', 'high'] },
  title: { type: String, required: true, trim: true, minlength: 1, maxlength: 100 },
  message: { type: String, required: true, trim: true, minlength: 1, maxlength: 500 },
  sourceRef: { type: sourceRefSchema },
  dedupeKey: { type: String, trim: true, maxlength: 200 },
  readAt: { type: Date },
  dismissedAt: { type: Date },
}, { timestamps: true, strict: 'throw', versionKey: false });

alertSchema.index({ userId: 1, createdAt: -1 });
alertSchema.index({ userId: 1, readAt: 1, createdAt: -1 });
alertSchema.index({ userId: 1, dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });

module.exports = mongoose.models.Alert || mongoose.model('Alert', alertSchema);
