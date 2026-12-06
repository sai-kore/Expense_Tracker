const mongoose = require('mongoose');

const investmentSimulationSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  optionId: { type: String, required: true, enum: ['index_fund', 'liquid_fund', 'digital_gold'] },
  monthlyAmountPaise: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  durationMonths: { type: Number, required: true, min: 1, max: 600, validate: Number.isInteger },
  scenario: { type: String, required: true, enum: ['conservative', 'moderate', 'optimistic'] },
  contributionTiming: { type: String, enum: ['beginning', 'end'], default: 'end' },
  annualReturnBps: { type: Number, required: true, min: -9999, validate: Number.isInteger },
  investedAmountPaise: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  estimatedValuePaise: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
  estimatedGainPaise: { type: Number, required: true, validate: Number.isSafeInteger },
  riskLevel: { type: String, required: true, enum: ['low', 'moderate', 'high'] },
  formulaVersion: { type: String, required: true, trim: true, maxlength: 80 },
  disclaimer: { type: String, required: true, trim: true, maxlength: 500 },
}, { timestamps: true, strict: 'throw', versionKey: false });

investmentSimulationSchema.index({ userId: 1, createdAt: -1 });
investmentSimulationSchema.index({ userId: 1, optionId: 1, createdAt: -1 });

module.exports = mongoose.models.InvestmentSimulation || mongoose.model('InvestmentSimulation', investmentSimulationSchema);
