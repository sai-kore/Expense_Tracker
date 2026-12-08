"""Create a fixed-seed, user-grouped synthetic transaction dataset.

Outputs are for model development and must be reported as synthetic evidence.
"""
from __future__ import annotations

import argparse
from bisect import bisect_left
import csv
import random
from collections import Counter, defaultdict
from calendar import monthrange
from datetime import date, datetime, time, timedelta
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
ML_DIR = ROOT / 'ml'
if str(ML_DIR) not in sys.path:
    sys.path.insert(0, str(ML_DIR))
from features import (anomaly_history_ready, build_anomaly_features, build_forecast_features,
                      forecast_history_ready)  # noqa: E402

SEED = 20261208
CATEGORIES = ('food', 'groceries', 'transport', 'entertainment', 'shopping', 'personal care', 'subscriptions')
LEVELS = {
    'low': {'amount': (90, 350), 'weekday_active': 0.23, 'weekend_active': 0.38, 'daily_count': (1, 2)},
    'medium': {'amount': (180, 700), 'weekday_active': 0.45, 'weekend_active': 0.62, 'daily_count': (1, 3)},
    'high': {'amount': (350, 1300), 'weekday_active': 0.68, 'weekend_active': 0.82, 'daily_count': (1, 4)},
}
SNAPSHOT_DAYS = (5, 15, 25)


def shift_timestamp(value: str, minutes: int) -> str:
    return (datetime.fromisoformat(value) + timedelta(minutes=minutes)).isoformat()


def split_users(user_count: int, seed: int = SEED, user_offset: int = 0) -> dict[str, str]:
    """Stratified user split: 70/15/15 within low/medium/high spending levels."""
    rng = random.Random(seed)
    groups = defaultdict(list)
    for user_number in range(user_count):
        level = ('low', 'medium', 'high')[user_number % 3]
        groups[level].append(f'user_{user_number + user_offset:05d}')
    result = {}
    for users in groups.values():
        rng.shuffle(users)
        count = len(users)
        if count < 3:
            raise ValueError('Use at least 9 users so every spending level has train/validation/test users')
        train_n = int(count * 0.70)
        validation_n = int(count * 0.15)
        test_n = count - train_n - validation_n
        # Preserve at least one member of every split in small reproducibility runs.
        sizes = [train_n, validation_n, test_n]
        for index in (0, 1, 2):
            if sizes[index] == 0:
                donor = max(range(3), key=lambda i: sizes[i])
                sizes[donor] -= 1
                sizes[index] += 1
        train_n, validation_n, _ = sizes
        for user in users[:train_n]:
            result[user] = 'train'
        for user in users[train_n:train_n + validation_n]:
            result[user] = 'validation'
        for user in users[train_n + validation_n:]:
            result[user] = 'test'
    return result


def make_transactions(user_count: int = 300, start: date = date(2024, 1, 1), months: int = 24,
                      seed: int = SEED, user_offset: int = 0):
    rng = random.Random(seed)
    user_splits = split_users(user_count, seed, user_offset)
    all_rows = []
    anomaly_rows = []
    forecast_rows = []
    for user_number in range(user_count):
        user_id = f'user_{user_number + user_offset:05d}'
        level = ('low', 'medium', 'high')[user_number % 3]
        profile = LEVELS[level]
        base_low, base_high = profile['amount']
        rows = []
        for offset in range(months):
            serial = start.year * 12 + start.month - 1 + offset
            year, month = divmod(serial, 12)
            month += 1
            days = monthrange(year, month)[1]
            for day_number in range(1, days + 1):
                day = date(year, month, day_number)
                chance = profile['weekday_active'] if day.weekday() < 5 else profile['weekend_active']
                chance *= rng.uniform(0.82, 1.18)  # person/month variability
                chance = min(0.98, chance)
                if rng.random() > chance:
                    continue
                purchase_count = rng.randint(*profile['daily_count'])
                purchase_minutes = sorted(rng.sample(range(6 * 60, 24 * 60), purchase_count))
                for purchase_index, minute_of_day in enumerate(purchase_minutes):
                    category = rng.choices(CATEGORIES, weights=(30, 13, 16, 9, 10, 8, 4))[0]
                    amount = round(rng.uniform(base_low, base_high), 2)
                    if day_number <= 5:
                        amount *= rng.uniform(1.15, 1.65)  # allowance/start-of-month effect
                    if day.weekday() >= 5:
                        amount *= 1.15
                    timestamp = datetime.combine(day, time(minute_of_day // 60, minute_of_day % 60)).isoformat()
                    rows.append({'user_id': user_id, 'split': user_splits[user_id], 'spending_level': level,
                                 'date': day.isoformat(), 'timestamp': timestamp, 'amount_rupees': round(amount, 2),
                                 'type': 'expense', 'category': category, 'description': category})

        # Inject multiple behavioral anomaly types, independently of model features.
        normal_indices = list(range(len(rows)))
        rng.shuffle(normal_indices)
        injections = []
        for kind, index in zip(('large_purchase', 'repeat_burst', 'category_shift', 'weekend_cluster'), normal_indices):
            row = dict(rows[index])
            if kind == 'large_purchase':
                row['amount_rupees'] = round(row['amount_rupees'] * rng.uniform(4.0, 8.0), 2)
            elif kind == 'repeat_burst':
                row['amount_rupees'] = round(row['amount_rupees'] * rng.uniform(0.8, 1.3), 2)
                row['description'] = f"{row['category']} repeated purchase"
                for repeat in (2, 3):
                    injections.append(({**row,
                                        'amount_rupees': round(row['amount_rupees'] * rng.uniform(0.85, 1.15), 2),
                                        'timestamp': shift_timestamp(row['timestamp'], repeat * 2),
                                        'description': f"{row['category']} repeated purchase {repeat}"}, kind))
            elif kind == 'category_shift':
                row['category'] = 'shopping' if row['category'] != 'shopping' else 'entertainment'
                row['amount_rupees'] = round(row['amount_rupees'] * rng.uniform(1.4, 2.2), 2)
            else:
                # Move this event to a weekend date in the same month.
                y, m, _ = map(int, row['date'].split('-'))
                weekend = [date(y, m, d) for d in range(1, monthrange(y, m)[1] + 1) if date(y, m, d).weekday() >= 5]
                weekend_day = rng.choice(weekend)
                row['date'] = weekend_day.isoformat()
                row['timestamp'] = datetime.combine(weekend_day, time.fromisoformat(row['timestamp'][11:])).isoformat()
                row['amount_rupees'] = round(row['amount_rupees'] * rng.uniform(1.3, 2.0), 2)
                for cluster in (2, 3):
                    injections.append(({**row,
                                        'amount_rupees': round(row['amount_rupees'] * rng.uniform(0.7, 1.2), 2),
                                        'timestamp': shift_timestamp(row['timestamp'], cluster * 2),
                                        'description': f"{row['category']} weekend cluster {cluster}"}, kind))
            injections.append((row, kind))

        for row, kind in injections:
            rows.append({**row, '_injected_type': kind})
        rows.sort(key=lambda r: (r['timestamp'], r['description'], r['amount_rupees']))
        history = []
        for row in rows:
            cutoff = date.fromisoformat(row['date'])
            history_start = cutoff - timedelta(days=90)
            history = [past for past in history if date.fromisoformat(past['date']) >= history_start]
            features = build_anomaly_features(history, row)
            kind = row.pop('_injected_type', 'normal')
            label = int(kind != 'normal')
            output = {**row, **features, 'is_anomaly': label, 'anomaly_type': kind, 'spending_level': level}
            output['split'] = user_splits[user_id]
            output['model_eligible'] = anomaly_history_ready(history, row)
            all_rows.append({key: value for key, value in row.items() if key != '_injected_type'})
            anomaly_rows.append(output)
            history.append(row)

        # Three as-of samples per month; labels use after-as-of transactions only.
        month_first = date(start.year, start.month, 1)
        rows_by_month = defaultdict(list)
        for row in rows:
            rows_by_month[row['date'][:7]].append(row)
        row_dates = [row['date'] for row in rows]
        for offset in range(months):
            serial = month_first.year * 12 + month_first.month - 1 + offset
            y, m0 = divmod(serial, 12)
            m = m0 + 1
            last = date(y, m, monthrange(y, m)[1])
            month_key = f'{y}-{m:02d}'
            for snapshot_day in SNAPSHOT_DAYS:
                as_of = date(y, m, snapshot_day)
                window_start = (as_of - timedelta(days=90)).isoformat()
                past_start = bisect_left(row_dates, window_start)
                past_end = bisect_left(row_dates, as_of.isoformat())
                feature_history = rows[past_start:past_end]
                features = build_forecast_features(feature_history, as_of)
                future = [r for r in rows_by_month[month_key] if r['date'] > as_of.isoformat()]
                day_count = max(1, (last - as_of).days)
                target = sum(r['amount_rupees'] for r in future if r['category'] in CATEGORIES) / day_count
                forecast_rows.append({'user_id': user_id, 'split': user_splits[user_id], 'as_of': as_of.isoformat(),
                                      **features, 'target_daily_discretionary_rupees': round(target, 2),
                                      'model_eligible': forecast_history_ready(feature_history, as_of), 'spending_level': level})

    return all_rows, anomaly_rows, forecast_rows


def write_csv(path: Path, rows: list[dict]):
    path.parent.mkdir(parents=True, exist_ok=True)
    if not rows:
        return
    keys = list(rows[0])
    with path.open('w', newline='', encoding='utf-8') as handle:
        writer = csv.DictWriter(handle, fieldnames=keys, extrasaction='ignore')
        writer.writeheader()
        writer.writerows(rows)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', type=Path, default=Path(__file__).parent / 'generated')
    parser.add_argument('--users', type=int, default=300)
    parser.add_argument('--months', type=int, default=24)
    parser.add_argument('--seed', type=int, default=SEED)
    parser.add_argument('--user-offset', type=int, default=0)
    args = parser.parse_args()
    transactions, anomalies, forecasts = make_transactions(args.users, months=args.months,
                                                            seed=args.seed, user_offset=args.user_offset)
    write_csv(args.out / 'transactions.csv', transactions)
    write_csv(args.out / 'anomaly_samples.csv', anomalies)
    write_csv(args.out / 'forecast_samples.csv', forecasts)
    print(f'seed={args.seed} users={args.users} user_offset={args.user_offset} months={args.months} '
          f'snapshots_per_month={len(SNAPSHOT_DAYS)}')
    print(f'transactions={len(transactions)} anomaly_samples={len(anomalies)} forecast_samples={len(forecasts)}')
    by_user_month = Counter((row['user_id'], row['date'][:7]) for row in transactions)
    by_level = defaultdict(list)
    user_level = {row['user_id']: row['spending_level'] for row in transactions}
    for user, level in user_level.items():
        for offset in range(args.months):
            serial = date(2024, 1, 1).year * 12 + date(2024, 1, 1).month - 1 + offset
            year, month_index = divmod(serial, 12)
            month = f'{year}-{month_index + 1:02d}'
            by_level[level].append(by_user_month.get((user, month), 0))
    for level in ('low', 'medium', 'high'):
        values = by_level[level]
        avg = sum(values) / len(values) if values else 0
        print(f'{level}_transactions_per_user_month: mean={avg:.1f} min={min(values)} max={max(values)}')
    print('split | users | anomaly samples eligible | forecast samples eligible | anomaly types (large,repeat,shift,weekend)')
    for split in ('train', 'validation', 'test'):
        anomaly_split = [row for row in anomalies if row['split'] == split]
        forecast_split = [row for row in forecasts if row['split'] == split]
        user_count_split = len({row['user_id'] for row in transactions if row['split'] == split})
        types = Counter(row['anomaly_type'] for row in anomaly_split)
        print(f'{split} | {user_count_split} | {sum(row["model_eligible"] for row in anomaly_split)}/{len(anomaly_split)} | '
              f'{sum(row["model_eligible"] for row in forecast_split)}/{len(forecast_split)} | '
              f'{types["large_purchase"]},{types["repeat_burst"]},{types["category_shift"]},{types["weekend_cluster"]}')
    print(f'out={args.out}')


if __name__ == '__main__':
    main()
