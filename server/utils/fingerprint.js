const crypto = require('crypto');

function transactionFingerprint({ date, amountPaise, type, description, sourceIdentity = '' }) {
  const normalizedDescription = String(description).normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  const canonical = [new Date(date).toISOString(), amountPaise, type, normalizedDescription, sourceIdentity].join('|');
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

module.exports = { transactionFingerprint };
