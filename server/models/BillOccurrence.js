const mongoose = require('mongoose');

const billOccurrenceSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  fixedExpenseId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  month: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
  dueDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  name: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
  category: { type: String, required: true, trim: true, minlength: 1, maxlength: 40 },
  amountPaise: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  isEssential: { type: Boolean, required: true, default: true },
  status: { type: String, enum: ['planned', 'paid'], required: true, default: 'planned' },
  transactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction' },
  paidAt: { type: Date },
}, { timestamps: true, strict: 'throw', versionKey: false });

billOccurrenceSchema.pre('validate', function validatePaymentState() {
  if (this.status === 'paid' && !this.paidAt) this.paidAt = new Date();
  if (this.status === 'planned') {
    this.paidAt = undefined;
    this.transactionId = undefined;
  }
});

billOccurrenceSchema.index({ userId: 1, fixedExpenseId: 1, month: 1 }, { unique: true });
billOccurrenceSchema.index({ userId: 1, dueDate: 1, status: 1 });

module.exports = mongoose.models.BillOccurrence || mongoose.model('BillOccurrence', billOccurrenceSchema);
