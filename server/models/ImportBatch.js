const mongoose = require('mongoose');

const rowErrorSchema = new mongoose.Schema({
  row: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  field: { type: String, required: true, trim: true, maxlength: 40 },
  message: { type: String, required: true, trim: true, maxlength: 300 },
}, { _id: false, strict: 'throw' });

const importBatchSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  originalFilename: { type: String, required: true, trim: true, maxlength: 255, validate: (value) => !/[\\/]/.test(value) },
  contentSha256: { type: String, required: true, match: /^[a-f0-9]{64}$/i },
  importKey: { type: String, match: /^[a-f0-9]{64}$/i },
  status: { type: String, enum: ['processing', 'completed', 'partial', 'failed'], default: 'processing', required: true },
  rowCount: { type: Number, default: 0, min: 0, max: 10000, validate: Number.isSafeInteger },
  importedCount: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
  autoCategorisedCount: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
  duplicateCount: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
  failedCount: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
  rowErrors: { type: [rowErrorSchema], default: [], validate: (items) => items.length <= 500 },
}, { timestamps: true, strict: 'throw', versionKey: false });

importBatchSchema.pre('validate', function validateCounts() {
  if (['completed', 'partial'].includes(this.status) && this.rowCount !== this.importedCount + this.duplicateCount + this.failedCount) {
    this.invalidate('rowCount', 'must equal importedCount + duplicateCount + failedCount for a finished batch');
  }
});
importBatchSchema.index({ userId: 1, createdAt: -1 });
importBatchSchema.index({ userId: 1, importKey: 1 }, { unique: true, partialFilterExpression: { importKey: { $type: 'string' } } });

module.exports = mongoose.models.ImportBatch || mongoose.model('ImportBatch', importBatchSchema);
