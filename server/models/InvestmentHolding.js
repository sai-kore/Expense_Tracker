const mongoose = require('mongoose');

const investmentHoldingSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  label: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
  assetType: { type: String, required: true, enum: ['equity', 'debt', 'gold', 'other'] },
  currentValuePaise: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  note: { type: String, trim: true, maxlength: 300, default: '' },
}, { timestamps: true, strict: 'throw', versionKey: false });

investmentHoldingSchema.index({ userId: 1, assetType: 1, createdAt: -1 });
module.exports = mongoose.models.InvestmentHolding || mongoose.model('InvestmentHolding', investmentHoldingSchema);
