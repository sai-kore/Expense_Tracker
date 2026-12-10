const Transaction = require('../models/Transaction');
const { rupeesToPaise, paiseToRupees } = require('../utils/money');
const { calendarDateInTimezone, dateRangeForLocalDay, DEFAULT_TIMEZONE } = require('../utils/date');
const { transactionDedupKey, normalizeDescription, normalizeReference } = require('../utils/fingerprint');

function toSafePaise(amount, amountPaise) {
  if (Number.isSafeInteger(amountPaise) && amountPaise > 0) return amountPaise;
  return rupeesToPaise(amount);
}

/**
 * Annotates candidate transactions with cross-import and within-batch duplicate matches.
 * Does not discard any rows; returns match metadata so the user can decide.
 */
async function annotateDuplicates(userId, candidates, timezone = DEFAULT_TIMEZONE) {
  if (!Array.isArray(candidates) || candidates.length === 0) return [];

  const normalized = candidates.map((item, idx) => {
    let amountPaise = null;
    try {
      amountPaise = toSafePaise(item.amount, item.amountPaise);
    } catch {
      amountPaise = null;
    }
    const type = item.type === 'income' || item.type === 'expense' ? item.type : null;
    const calendarDate = item.calendarDate || (item.date && /^\d{4}-\d{2}-\d{2}$/.test(String(item.date)) ? String(item.date) : null);
    const description = String(item.description || '').trim();
    const reference = normalizeReference(item.reference || '');
    const dedupKey = calendarDate && amountPaise && type && description
      ? transactionDedupKey({ calendarDate, amountPaise, type, description })
      : null;
    return {
      idx,
      calendarDate,
      amountPaise,
      type,
      description,
      normDesc: normalizeDescription(description),
      reference,
      dedupKey,
    };
  });

  const validDates = normalized.map((n) => n.calendarDate).filter(Boolean).sort();
  const uniqueAmounts = [...new Set(normalized.map((n) => n.amountPaise).filter(Boolean))];
  const uniqueRefs = [...new Set(normalized.map((n) => n.reference).filter(Boolean))];
  const uniqueDedupKeys = [...new Set(normalized.map((n) => n.dedupKey).filter(Boolean))];

  let existingDocs = [];
  if (validDates.length > 0 || uniqueRefs.length > 0 || uniqueDedupKeys.length > 0) {
    const orConditions = [];
    if (uniqueDedupKeys.length > 0) orConditions.push({ dedupKey: { $in: uniqueDedupKeys } });
    if (uniqueRefs.length > 0) orConditions.push({ reference: { $in: uniqueRefs } });
    if (validDates.length > 0 && uniqueAmounts.length > 0) {
      const start = dateRangeForLocalDay(validDates[0], timezone).start;
      const endExclusive = dateRangeForLocalDay(validDates[validDates.length - 1], timezone).endExclusive;
      orConditions.push({
        date: { $gte: start, $lt: endExclusive },
        amountPaise: { $in: uniqueAmounts },
      });
    }
    if (orConditions.length > 0) {
      existingDocs = await Transaction.find({ userId, $or: orConditions })
        .select('_id description amountPaise type category date source reference dedupKey')
        .lean();
    }
  }

  const existingNormalized = existingDocs.map((doc) => {
    const calDate = calendarDateInTimezone(doc.date, timezone);
    const ref = normalizeReference(doc.reference || '');
    const dKey = doc.dedupKey || transactionDedupKey({
      calendarDate: calDate,
      amountPaise: doc.amountPaise,
      type: doc.type,
      description: doc.description,
    });
    return {
      id: String(doc._id),
      date: calDate,
      description: doc.description,
      amount: paiseToRupees(doc.amountPaise),
      amountPaise: doc.amountPaise,
      type: doc.type,
      category: doc.category,
      source: doc.source,
      reference: doc.reference || '',
      normRef: ref,
      normDesc: normalizeDescription(doc.description),
      dedupKey: dKey,
    };
  });

  // Track seen items within this batch for within-batch duplicate hints
  const seenInBatch = new Map();

  return candidates.map((item, idx) => {
    const cur = normalized[idx];
    if (!cur.amountPaise || !cur.type || !cur.calendarDate) {
      return {
        ...item,
        duplicateStatus: 'none',
        duplicateReason: null,
        duplicateMatches: [],
        defaultInclude: true,
      };
    }

    const exactMatches = [];
    const potentialMatches = [];

    for (const ex of existingNormalized) {
      if (cur.reference && ex.normRef && cur.reference === ex.normRef && cur.amountPaise === ex.amountPaise && cur.type === ex.type) {
        exactMatches.push({ ...ex, matchType: 'reference' });
      } else if (cur.dedupKey && ex.dedupKey === cur.dedupKey) {
        exactMatches.push({ ...ex, matchType: 'exact_fields' });
      } else if (ex.date === cur.calendarDate && ex.amountPaise === cur.amountPaise && ex.type === cur.type) {
        potentialMatches.push({ ...ex, matchType: 'same_day_amount' });
      }
    }

    const batchKey = `${cur.calendarDate}|${cur.amountPaise}|${cur.type}`;
    const priorRowNumbers = seenInBatch.get(batchKey) || [];
    seenInBatch.set(batchKey, [...priorRowNumbers, item.rowNumber ?? idx + 1]);

    if (exactMatches.length > 0) {
      const hasRefMatch = exactMatches.some((m) => m.matchType === 'reference');
      return {
        ...item,
        duplicateStatus: 'exact_match',
        duplicateReason: hasRefMatch
          ? `Matches existing transaction by reference/UTR (${cur.reference})`
          : 'Matches existing transaction with same date, amount, type, and description',
        duplicateMatches: exactMatches.slice(0, 3).map(({ normRef, normDesc, dedupKey, amountPaise, ...rest }) => rest),
        defaultInclude: false,
      };
    }

    if (potentialMatches.length > 0 || priorRowNumbers.length > 0) {
      const reasons = [];
      if (potentialMatches.length > 0) reasons.push('Same date, amount, and type as an existing transaction');
      if (priorRowNumbers.length > 0) reasons.push(`Same date, amount, and type as row ${priorRowNumbers.join(', ')} in this upload`);
      return {
        ...item,
        duplicateStatus: 'potential_duplicate',
        duplicateReason: reasons.join('; '),
        duplicateMatches: potentialMatches.slice(0, 3).map(({ normRef, normDesc, dedupKey, amountPaise, ...rest }) => rest),
        defaultInclude: true,
      };
    }

    return {
      ...item,
      duplicateStatus: 'none',
      duplicateReason: null,
      duplicateMatches: [],
      defaultInclude: true,
    };
  });
}

module.exports = { annotateDuplicates };
