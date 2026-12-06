const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
  email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254, match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
  passwordHash: { type: String, required: true, select: false },
  authVersion: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
  lastLoginAt: { type: Date },
}, { timestamps: true, strict: 'throw', versionKey: false, toJSON: { transform: (_doc, ret) => { ret.id = String(ret._id); delete ret._id; delete ret.passwordHash; return ret; } } });

userSchema.index({ email: 1 }, { unique: true });

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
