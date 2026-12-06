const mongoose = require('mongoose');

const savingsGoalSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  name: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
  targetAmountPaise: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  deadline: { type: Date },
  status: { type: String, enum: ['active', 'completed', 'archived'], default: 'active', required: true },
}, { timestamps: true, strict: 'throw', versionKey: false });

savingsGoalSchema.index({ userId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.models.SavingsGoal || mongoose.model('SavingsGoal', savingsGoalSchema);
