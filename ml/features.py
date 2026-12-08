"""Shared, past-only feature builders for anomaly and forecast training/serving."""
from __future__ import annotations

from datetime import date, datetime, time, timedelta
import math
import statistics
from typing import Any, Iterable

DISCRETIONARY_CATEGORIES = frozenset({
    'food', 'groceries', 'transport', 'entertainment', 'shopping',
    'personal care', 'subscriptions', 'other',
})

ANOMALY_FEATURE_NAMES = (
    'log_amount_rupees', 'amount_to_category_median', 'category_robust_z',
    'category_expense_count_7d', 'user_expense_spend_7d_rupees',
    'is_weekend', 'month_day_fraction',
)
ANOMALY_FEATURE_NAMES_EXTENDED = (*ANOMALY_FEATURE_NAMES, 'same_day_category_count_before_candidate')
FORECAST_FEATURE_NAMES = (
    'discretionary_daily_average_7d_rupees', 'discretionary_daily_average_30d_rupees',
    'discretionary_daily_average_90d_rupees', 'month_to_date_discretionary_daily_rupees',
    'discretionary_expense_count_30d', 'weekend_days_remaining', 'month_elapsed_fraction',
)

# Initial cold-start gates. Any changes must be chosen on validation users only.
ANOMALY_MIN_EXPENSES_90D = 30
ANOMALY_MIN_ACTIVE_DAYS_90D = 10
ANOMALY_MIN_CATEGORY_EXPENSES_90D = 5
FORECAST_MIN_HISTORY_DAYS = 60
FORECAST_MIN_DISCRETIONARY_EXPENSES_90D = 20
FORECAST_MIN_ACTIVE_WEEKS_90D = 8


def _event_time(item: dict[str, Any]) -> datetime:
    value = item.get('timestamp', item.get('date'))
    if isinstance(value, datetime):
        return value.replace(tzinfo=None)
    if isinstance(value, date):
        return datetime.combine(value, time.min)
    text = str(value or '')
    if text.endswith('Z'):
        text = text[:-1] + '+00:00'
    return datetime.fromisoformat(text).replace(tzinfo=None)


def _amount(item: dict[str, Any]) -> float:
    if 'amount_rupees' in item:
        return float(item['amount_rupees'])
    if 'amount' in item:
        return float(item['amount'])
    if 'amountPaise' in item:
        return float(item['amountPaise']) / 100
    raise ValueError('Transaction must include amount_rupees, amount, or amountPaise')


def _category(item: dict[str, Any]) -> str:
    return str(item.get('category') or 'other').strip().lower()


def _is_expense(item: dict[str, Any]) -> bool:
    return str(item.get('type') or 'expense').lower() == 'expense'


def _prior(history: Iterable[dict[str, Any]], cutoff: datetime) -> list[dict[str, Any]]:
    return [item for item in history if _is_expense(item) and _event_time(item) < cutoff]


def build_anomaly_features(history: Iterable[dict[str, Any]], candidate: dict[str, Any]) -> dict[str, float]:
    """Build seven features using only expense transactions before candidate."""
    cutoff = _event_time(candidate)
    past = _prior(history, cutoff)
    window_90 = [row for row in past if cutoff - timedelta(days=90) <= _event_time(row)]
    window_7 = [row for row in window_90 if cutoff - timedelta(days=7) <= _event_time(row)]
    category_rows = [row for row in window_90 if _category(row) == _category(candidate)]
    amounts = [_amount(row) for row in category_rows]
    amount = max(0.0, _amount(candidate))
    median = statistics.median(amounts) if amounts else 0.0
    mad = statistics.median([abs(value - median) for value in amounts]) if amounts else 0.0
    scale = 1.4826 * mad
    robust_z = (amount - median) / scale if scale > 0 else (0.0 if amount == median else (amount - median) / max(median * 0.1, 1.0))
    event_day = cutoff.date()
    next_month = date(event_day.year + (event_day.month == 12), event_day.month % 12 + 1, 1)
    month_days = (next_month - timedelta(days=1)).day
    return {
        'log_amount_rupees': math.log1p(amount),
        'amount_to_category_median': amount / max(median, 1.0),
        'category_robust_z': max(-50.0, min(50.0, robust_z)),
        'category_expense_count_7d': float(sum(_category(row) == _category(candidate) for row in window_7)),
        'same_day_category_count_before_candidate': float(sum(
            _category(row) == _category(candidate) and _event_time(row).date() == event_day
            for row in past
        )),
        'user_expense_spend_7d_rupees': sum(_amount(row) for row in window_7),
        'is_weekend': float(event_day.weekday() >= 5),
        'month_day_fraction': event_day.day / month_days,
    }


def anomaly_history_ready(history: Iterable[dict[str, Any]], candidate: dict[str, Any]) -> bool:
    cutoff = _event_time(candidate)
    recent = [row for row in _prior(history, cutoff) if cutoff - timedelta(days=90) <= _event_time(row)]
    active_days = {_event_time(row).date() for row in recent}
    category_count = sum(_category(row) == _category(candidate) for row in recent)
    return (len(recent) >= ANOMALY_MIN_EXPENSES_90D
            and len(active_days) >= ANOMALY_MIN_ACTIVE_DAYS_90D
            and category_count >= ANOMALY_MIN_CATEGORY_EXPENSES_90D)


def build_forecast_features(history: Iterable[dict[str, Any]], as_of: date | datetime) -> dict[str, float]:
    """Build seven features as of a cutoff; later transactions are ignored."""
    cutoff = as_of if isinstance(as_of, datetime) else datetime.combine(as_of, time.min)
    past = _prior(history, cutoff)
    discretionary = [row for row in past if _category(row) in DISCRETIONARY_CATEGORIES]

    def trailing_average(days: int) -> float:
        start = cutoff - timedelta(days=days)
        return sum(_amount(row) for row in discretionary if start <= _event_time(row) < cutoff) / days

    next_month = date(cutoff.year + (cutoff.month == 12), cutoff.month % 12 + 1, 1)
    last_day = (next_month - timedelta(days=1)).day
    remaining_weekends = sum(date(cutoff.year, cutoff.month, day).weekday() >= 5
                             for day in range(cutoff.day + 1, last_day + 1))
    month_to_date = [row for row in discretionary
                     if _event_time(row).date().month == cutoff.month and _event_time(row).date().year == cutoff.year]
    elapsed_days = max(1, cutoff.day - 1)
    return {
        'discretionary_daily_average_7d_rupees': trailing_average(7),
        'discretionary_daily_average_30d_rupees': trailing_average(30),
        'discretionary_daily_average_90d_rupees': trailing_average(90),
        'month_to_date_discretionary_daily_rupees': sum(_amount(row) for row in month_to_date) / elapsed_days,
        'discretionary_expense_count_30d': float(sum(cutoff - timedelta(days=30) <= _event_time(row) < cutoff for row in discretionary)),
        'weekend_days_remaining': float(remaining_weekends),
        'month_elapsed_fraction': min(1.0, cutoff.day / last_day),
    }


def forecast_history_ready(history: Iterable[dict[str, Any]], as_of: date | datetime) -> bool:
    cutoff = as_of if isinstance(as_of, datetime) else datetime.combine(as_of, time.min)
    recent = [row for row in _prior(history, cutoff) if cutoff - timedelta(days=90) <= _event_time(row)]
    discretionary = [row for row in recent if _category(row) in DISCRETIONARY_CATEGORIES]
    active_weeks = {(_event_time(row).date().isocalendar().year, _event_time(row).date().isocalendar().week) for row in discretionary}
    oldest = min((_event_time(row) for row in recent), default=cutoff)
    return ((cutoff - oldest).days >= FORECAST_MIN_HISTORY_DAYS
            and len(discretionary) >= FORECAST_MIN_DISCRETIONARY_EXPENSES_90D
            and len(active_weeks) >= FORECAST_MIN_ACTIVE_WEEKS_90D)
