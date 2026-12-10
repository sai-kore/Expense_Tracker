const RATING_LABELS = Object.freeze({
  needs_attention: 'Needs attention',
  fair: 'Fair',
  good: 'Good',
  strong: 'Strong',
  insufficient_data: 'Insufficient data',
});

export function healthRatingLabel(rating) {
  return RATING_LABELS[rating] || RATING_LABELS.insufficient_data;
}

export function healthRatingMessage(rating) {
  const messages = {
    needs_attention: 'Your score suggests reviewing the available factors and choosing one practical next step.',
    fair: 'There is room to improve one of the financial factors included in this score.',
    good: 'Your available financial factors are generally on track.',
    strong: 'Your available financial factors are strong; keep reviewing them regularly.',
    insufficient_data: 'More financial activity is needed before a health score can be interpreted.',
  };
  return messages[rating] || messages.insufficient_data;
}
