const mongoose = require('mongoose');

const fixedExpenseSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
  amountPaise: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  category: { type: String, required: true, trim: true, minlength: 1, maxlength: 40 },
  dueDay: { type: Number, required: true, min: 1, max: 31, validate: Number.isInteger },
  isEssential: { type: Boolean, default: true },
  recurrence: { type: String, enum: ['monthly', 'quarterly', 'yearly'], default: 'monthly' },
  dueMonth: { type: Number, min: 1, max: 12, validate: Number.isInteger },
  isActive: { type: Boolean, default: true },
}, { _id: true, strict: 'throw' });

const profileSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  monthlyAllowancePaise: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
  monthlyStipendPaise: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
  monthlyOtherIncomePaise: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
  openingBalancePaise: { type: Number, min: 0, validate: Number.isSafeInteger },
  openingBalanceAsOf: { type: Date },
  fixedExpenses: { type: [fixedExpenseSchema], default: [], validate: (items) => items.length <= 50 },
  savingsTargetPaise: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
  riskTolerance: { type: String, enum: ['low', 'moderate', 'high'], default: 'low' },
  riskAssessment: {
    incomeRegularity: { type: String, enum: ['regular', 'variable', 'irregular'] },
    monthlyEssentialExpensesPaise: { type: Number, min: 0, validate: Number.isSafeInteger },
    existingSavingsPaise: { type: Number, min: 0, validate: Number.isSafeInteger },
    investmentHorizonMonths: { type: Number, min: 1, max: 600, validate: Number.isInteger },
    lossComfort: { type: String, enum: ['low', 'moderate', 'high'] },
  },
  timezone: { type: String, default: 'Asia/Kolkata', validate: (value) => { try { new Intl.DateTimeFormat('en-US', { timeZone: value }); return true; } catch { return false; } } },
  currency: { type: String, enum: ['INR'], default: 'INR' },
}, { timestamps: true, strict: 'throw', versionKey: false });

profileSchema.pre('validate', function validateOpeningBalance() {
  if (this.openingBalancePaise !== undefined && this.openingBalanceAsOf === undefined) this.invalidate('openingBalanceAsOf', 'is required when openingBalancePaise is set');
});
profileSchema.index({ userId: 1 }, { unique: true });

module.exports = mongoose.models.Profile || mongoose.model('Profile', profileSchema);
