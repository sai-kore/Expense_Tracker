const crypto = require('crypto');

function normalizeDescription(description) {
  return String(description || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizeReference(reference) {
  return String(reference || '').normalize('NFKC').trim().replace(/\s+/g, '').toUpperCase();
}

function transactionFingerprint({ date, amountPaise, type, description, sourceIdentity = '' }) {
  const normalizedDescription = normalizeDescription(description);
  const canonical = [new Date(date).toISOString(), amountPaise, type, normalizedDescription, sourceIdentity].join('|');
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

function transactionDedupKey({ calendarDate, date, amountPaise, type, description }) {
  const day = calendarDate || new Date(date).toISOString().slice(0, 10);
  const normalizedDescription = normalizeDescription(description);
  const canonical = [day, amountPaise, type, normalizedDescription].join('|');
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

module.exports = {
  transactionFingerprint,
  transactionDedupKey,
  normalizeDescription,
  normalizeReference,
};
