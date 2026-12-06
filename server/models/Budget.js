const mongoose = require('mongoose');

const budgetSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  category: { type: String, required: true, trim: true, minlength: 1, maxlength: 40 },
  limitPaise: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  month: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
}, { timestamps: true, strict: 'throw', versionKey: false });

budgetSchema.index({ userId: 1, category: 1, month: 1 }, { unique: true });
budgetSchema.index({ userId: 1, month: 1 });

module.exports = mongoose.models.Budget || mongoose.model('Budget', budgetSchema);
