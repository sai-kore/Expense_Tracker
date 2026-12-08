"""Compare Random Forest with trailing-average formulas by whole user."""
from __future__ import annotations

import argparse
import csv
from pathlib import Path
import sys
from typing import Any

import joblib
import numpy as np
from sklearn.ensemble import RandomForestRegressor

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
try:
    from .features import FORECAST_FEATURE_NAMES
except ImportError:  # Support `python ml/train_forecast.py` from project root.
    from features import FORECAST_FEATURE_NAMES  # type: ignore[no-redef]

SEED = 20261210
FORMULA_FEATURES = (
    'discretionary_daily_average_7d_rupees',
    'discretionary_daily_average_30d_rupees',
    'discretionary_daily_average_90d_rupees',
)
TREE_COUNTS = (100, 200)
MAX_DEPTHS = (None, 8, 16)
MIN_LEAF_SIZES = (1, 5)


def load_samples(path: Path) -> list[dict[str, Any]]:
    with path.open(newline='', encoding='utf-8') as handle:
        rows = list(csv.DictReader(handle))
    required = {'user_id', 'split', 'model_eligible', 'target_daily_discretionary_rupees', *FORECAST_FEATURE_NAMES}
    if not rows or not required.issubset(rows[0]):
        raise ValueError(f'Input CSV must include columns: {sorted(required)}')
    return rows


def verify_user_splits(rows: list[dict[str, Any]]) -> None:
    assignments: dict[str, set[str]] = {}
    for row in rows:
        assignments.setdefault(row['user_id'], set()).add(row['split'])
    leaked = [user for user, splits in assignments.items() if len(splits) != 1]
    if leaked:
        raise ValueError(f'Users appear in more than one split: {leaked[:5]}')
    if not {'train', 'validation', 'test'}.issubset({row['split'] for row in rows}):
        raise ValueError('Input must include train, validation, and test user splits')


def eligible_rows(rows: list[dict[str, Any]], split: str) -> list[dict[str, Any]]:
    return [row for row in rows if row['split'] == split and row['model_eligible'].lower() == 'true']


def feature_matrix(rows: list[dict[str, Any]]) -> np.ndarray:
    # Explicit allow-list excludes targets, split labels, and user identifiers.
    return np.asarray([[float(row[name]) for name in FORECAST_FEATURE_NAMES] for row in rows], dtype=float)


def targets(rows: list[dict[str, Any]]) -> np.ndarray:
    return np.asarray([float(row['target_daily_discretionary_rupees']) for row in rows], dtype=float)


def mean_absolute_error(actual: np.ndarray, predicted: np.ndarray) -> float:
    return float(np.mean(np.abs(actual - predicted)))


def format_mae(value: float) -> str:
    return f'MAE=₹{value:.2f}/day'


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--data', type=Path, default=ROOT / 'ml/data/generated/forecast_samples.csv')
    parser.add_argument('--artifact', type=Path, default=ROOT / 'ml/artifacts/discretionary_forecast.joblib')
    parser.add_argument('--seed', type=int, default=SEED)
    parser.add_argument('--validation-only', action='store_true', help='select settings without loading the test split')
    args = parser.parse_args()

    rows = load_samples(args.data)
    verify_user_splits(rows)
    train = eligible_rows(rows, 'train')
    validation = eligible_rows(rows, 'validation')
    if not train or not validation:
        raise ValueError('Train and validation splits need samples that pass forecast cold-start gates')
    x_train = feature_matrix(train)
    x_validation = feature_matrix(validation)
    y_train = targets(train)
    y_validation = targets(validation)

    formula_candidates = []
    for feature_name in FORMULA_FEATURES:
        prediction = np.asarray([float(row[feature_name]) for row in validation])
        formula_candidates.append({'feature_name': feature_name, 'mae': mean_absolute_error(y_validation, prediction)})
    selected_formula = min(formula_candidates, key=lambda item: (item['mae'], -int(item['feature_name'].split('_')[3][:-1])))

    forest_candidates = []
    for n_estimators in TREE_COUNTS:
        for max_depth in MAX_DEPTHS:
            for min_samples_leaf in MIN_LEAF_SIZES:
                model = RandomForestRegressor(
                    n_estimators=n_estimators,
                    max_depth=max_depth,
                    min_samples_leaf=min_samples_leaf,
                    max_features=1.0,
                    random_state=args.seed,
                    n_jobs=-1,
                ).fit(x_train, y_train)
                validation_prediction = np.maximum(0.0, model.predict(x_validation))
                forest_candidates.append({
                    'model': model,
                    'n_estimators': n_estimators,
                    'max_depth': max_depth,
                    'min_samples_leaf': min_samples_leaf,
                    'mae': mean_absolute_error(y_validation, validation_prediction),
                })
    selected_forest = min(forest_candidates, key=lambda item: (
        item['mae'], item['n_estimators'], item['max_depth'] or 10_000, -item['min_samples_leaf'],
    ))
    print('VALIDATION SELECTION (test split not used for these choices)')
    print(f'median/average formula ({selected_formula["feature_name"]}): {format_mae(selected_formula["mae"])}')
    print(f'Random Forest trees={selected_forest["n_estimators"]} depth={selected_forest["max_depth"]} '
          f'min_leaf={selected_forest["min_samples_leaf"]}: {format_mae(selected_forest["mae"])}')
    if args.validation_only:
        return

    # The test split is accessed only after the formula and model settings are frozen.
    test = eligible_rows(rows, 'test')
    if not test:
        raise ValueError('Test split has no samples that pass forecast cold-start gates')
    x_test = feature_matrix(test)
    y_test = targets(test)
    forest_test = np.maximum(0.0, selected_forest['model'].predict(x_test))
    formula_test = np.asarray([float(row[selected_formula['feature_name']]) for row in test])

    bundle = {
        'model': selected_forest['model'],
        'feature_names': FORECAST_FEATURE_NAMES,
        'fallback_feature_name': selected_formula['feature_name'],
        'n_estimators_selected_on_validation': selected_forest['n_estimators'],
        'max_depth_selected_on_validation': selected_forest['max_depth'],
        'min_samples_leaf_selected_on_validation': selected_forest['min_samples_leaf'],
        'seed': args.seed,
        'training_data': 'synthetic; future targets excluded from features',
        'validation_mae': selected_forest['mae'],
    }
    args.artifact.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(bundle, args.artifact)

    user_counts = {split: len({row['user_id'] for row in rows if row['split'] == split})
                   for split in ('train', 'validation', 'test')}
    print('FORECAST MODEL COMPARISON (synthetic data)')
    print(f'users train/validation/test={user_counts["train"]}/{user_counts["validation"]}/{user_counts["test"]}')
    for split in ('train', 'validation', 'test'):
        total = sum(row['split'] == split for row in rows)
        ready = len(eligible_rows(rows, split))
        print(f'{split} cold-start coverage={ready}/{total} ({ready / total:.1%})')
    print(f'features ({len(FORECAST_FEATURE_NAMES)}): {", ".join(FORECAST_FEATURE_NAMES)}')
    print(f'test Random Forest: {format_mae(mean_absolute_error(y_test, forest_test))}')
    print(f'test formula ({selected_formula["feature_name"]}): {format_mae(mean_absolute_error(y_test, formula_test))}')
    print(f'artifact={args.artifact}')


if __name__ == '__main__':
    main()
