"""Compare Isolation Forest with a median/MAD rule using user-level splits.

The validation split selects thresholds. Test users are held back until the
final metric block at the end of main(). Synthetic labels are evaluation
targets only; they are never included in the feature matrix or IF fitting.
"""
from __future__ import annotations

import argparse
import csv
from pathlib import Path
import sys
from typing import Any

import joblib
import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
try:
    from .features import ANOMALY_FEATURE_NAMES, ANOMALY_FEATURE_NAMES_EXTENDED
    from .anomaly_detector import median_mad_prediction
except ImportError:  # Support `python ml/train_anomaly.py` from project root.
    from features import ANOMALY_FEATURE_NAMES, ANOMALY_FEATURE_NAMES_EXTENDED  # type: ignore[no-redef]
    from anomaly_detector import median_mad_prediction  # type: ignore[no-redef]

SEED = 20261208
CONTAMINATION_CANDIDATES = (0.0005, 0.001, 0.002, 0.0025, 0.005, 0.01, 0.02, 0.04)
RULE_Z_CANDIDATES = (2.0, 2.5, 3.0, 3.5, 4.0, 5.0, 6.0, 8.0)
N_ESTIMATORS_CANDIDATES = (100, 200)
MAX_SAMPLES_CANDIDATES = (128, 256)
MIN_RECALL_FOR_PRECISION_SELECTION = 0.05


def precision_first_score(metrics: dict[str, Any], min_recall: float = MIN_RECALL_FOR_PRECISION_SELECTION) -> tuple[bool, float, float, float]:
    """Rank candidates by precision first (with a minimum recall floor) to reduce false positives."""
    return (
        float(metrics['recall']) >= min_recall,
        float(metrics['precision']),
        -float(metrics['false_positive_rate']),
        float(metrics['f1']),
    )


def load_samples(path: Path) -> list[dict[str, Any]]:
    with path.open(newline='', encoding='utf-8') as handle:
        rows = list(csv.DictReader(handle))
    required = {'user_id', 'split', 'is_anomaly', 'anomaly_type', 'model_eligible', *ANOMALY_FEATURE_NAMES_EXTENDED}
    if not rows or not required.issubset(rows[0]):
        raise ValueError(f'Input CSV must include columns: {sorted(required)}')
    return rows


def verify_user_splits(rows: list[dict[str, Any]]) -> None:
    assignment: dict[str, set[str]] = {}
    for row in rows:
        assignment.setdefault(row['user_id'], set()).add(row['split'])
    leaked = [user for user, splits in assignment.items() if len(splits) != 1]
    if leaked:
        raise ValueError(f'Users appear in more than one split: {leaked[:5]}')
    if not {'train', 'validation', 'test'}.issubset({row['split'] for row in rows}):
        raise ValueError('Input must include train, validation, and test user splits')


def eligible_rows(rows: list[dict[str, Any]], split: str) -> list[dict[str, Any]]:
    return [row for row in rows if row['split'] == split and row['model_eligible'].lower() == 'true']


def feature_matrix(rows: list[dict[str, Any]], feature_names: tuple[str, ...]) -> np.ndarray:
    # Explicit allow-list: labels, anomaly types, user IDs and split metadata
    # cannot become inputs to the model.
    return np.asarray([[float(row[name]) for name in feature_names] for row in rows], dtype=float)


def labels(rows: list[dict[str, Any]]) -> np.ndarray:
    return np.asarray([int(row['is_anomaly']) for row in rows], dtype=np.int8)


def binary_metrics(actual: np.ndarray, predicted: np.ndarray) -> dict[str, float | int]:
    tp = int(np.sum((actual == 1) & (predicted == 1)))
    fp = int(np.sum((actual == 0) & (predicted == 1)))
    tn = int(np.sum((actual == 0) & (predicted == 0)))
    fn = int(np.sum((actual == 1) & (predicted == 0)))
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    false_positive_rate = fp / (fp + tn) if fp + tn else 0.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    return {
        'precision': precision, 'recall': recall, 'false_positive_rate': false_positive_rate,
        'f1': f1, 'tp': tp, 'fp': fp, 'tn': tn, 'fn': fn,
    }


def format_metrics(metrics: dict[str, Any]) -> str:
    return (f"precision={metrics['precision']:.4f} recall={metrics['recall']:.4f} "
            f"fpr={metrics['false_positive_rate']:.4f} f1={metrics['f1']:.4f} "
            f"tp={metrics['tp']} fp={metrics['fp']} tn={metrics['tn']} fn={metrics['fn']}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--data', type=Path, default=ROOT / 'ml/data/generated/anomaly_samples.csv')
    parser.add_argument('--artifact', type=Path, default=ROOT / 'ml/artifacts/anomaly_isolation_forest.joblib')
    parser.add_argument('--seed', type=int, default=SEED)
    parser.add_argument('--validation-only', action='store_true', help='select settings without loading the test split')
    args = parser.parse_args()

    rows = load_samples(args.data)
    verify_user_splits(rows)
    train = eligible_rows(rows, 'train')
    validation = eligible_rows(rows, 'validation')
    if not train or not validation:
        raise ValueError('Train and validation splits need samples that pass the cold-start gates')

    y_validation = labels(validation)
    if_candidates = []
    feature_sets = (ANOMALY_FEATURE_NAMES, ANOMALY_FEATURE_NAMES_EXTENDED)
    for feature_names in feature_sets:
        x_train = feature_matrix(train, feature_names)
        x_validation = feature_matrix(validation, feature_names)
        scaler = StandardScaler().fit(x_train)
        scaled_train = scaler.transform(x_train)
        scaled_validation = scaler.transform(x_validation)
        for n_estimators in N_ESTIMATORS_CANDIDATES:
            for max_samples in MAX_SAMPLES_CANDIDATES:
                model = IsolationForest(
                    n_estimators=n_estimators,
                    max_samples=min(max_samples, len(train)),
                    contamination='auto',
                    random_state=args.seed,
                    n_jobs=-1,
                ).fit(scaled_train)
                train_scores = -model.score_samples(scaled_train)
                validation_scores = -model.score_samples(scaled_validation)
                # Score cutoffs are anchored to train scores. Validation labels
                # choose among thresholds and feature/model settings.
                for contamination in CONTAMINATION_CANDIDATES:
                    score_threshold = float(np.quantile(train_scores, 1.0 - contamination))
                    predictions = (validation_scores >= score_threshold).astype(np.int8)
                    if_candidates.append({
                        'contamination': contamination,
                        'n_estimators': n_estimators,
                        'max_samples': min(max_samples, len(train)),
                        'score_threshold': score_threshold,
                        'model': model,
                        'scaler': scaler,
                        'feature_names': feature_names,
                        'metrics': binary_metrics(y_validation, predictions),
                    })
    # Precision-first validation selection (subject to minimum recall floor);
    # exact ties prefer fewer trees/smaller samples and fewer flagged events.
    # Test labels are not consulted here.
    selected_if = max(if_candidates, key=lambda row: (
        *precision_first_score(row['metrics']),
        -row['contamination'],
        -len(row['feature_names']),
        -row['n_estimators'],
        -row['max_samples'],
    ))
    model = selected_if['model']
    scaler = selected_if['scaler']
    selected_features = selected_if['feature_names']

    rule_candidates = []
    for z_threshold in RULE_Z_CANDIDATES:
        predictions = np.asarray([
            median_mad_prediction({name: float(row[name]) for name in ANOMALY_FEATURE_NAMES_EXTENDED}, z_threshold)
            for row in validation
        ], dtype=np.int8)
        rule_candidates.append({'setting': z_threshold, 'metrics': binary_metrics(y_validation, predictions)})
    selected_rule = max(rule_candidates, key=lambda row: (
        *precision_first_score(row['metrics']),
        row['setting'],
    ))

    print('VALIDATION SELECTION (precision-first objective; test split not used for these choices)')
    for feature_names in feature_sets:
        candidates = [row for row in if_candidates if row['feature_names'] == feature_names]
        best = max(candidates, key=lambda row: (
            *precision_first_score(row['metrics']),
            -row['contamination'],
            -row['n_estimators'],
            -row['max_samples'],
        ))
        print(f'features={len(feature_names)} f1={best["metrics"]["f1"]:.4f} '
              f'precision={best["metrics"]["precision"]:.4f} recall={best["metrics"]["recall"]:.4f} '
              f'contamination={best["contamination"]} trees={best["n_estimators"]} samples={best["max_samples"]}')
    print(f'median/MAD z>={selected_rule["setting"]} validation: {format_metrics(selected_rule["metrics"])}')
    print(f'Isolation Forest selected: features={len(selected_features)} '
          f'contamination={selected_if["contamination"]} trees={selected_if["n_estimators"]} '
          f'samples={selected_if["max_samples"]}; {format_metrics(selected_if["metrics"])}')
    if args.validation_only:
        return

    # Thresholds and model settings are frozen here. The test split is first
    # accessed after this point, only for one final comparison.
    test = eligible_rows(rows, 'test')
    if not test:
        raise ValueError('Test split has no samples that pass the cold-start gates')
    x_test = feature_matrix(test, selected_features)
    y_test = labels(test)
    test_scores = -model.score_samples(scaler.transform(x_test))
    if_predictions = (test_scores >= selected_if['score_threshold']).astype(np.int8)
    rule_predictions = np.asarray([
        median_mad_prediction({name: float(row[name]) for name in ANOMALY_FEATURE_NAMES}, selected_rule['setting'])
        for row in test
    ], dtype=np.int8)

    bundle = {
        'model': model,
        'scaler': scaler,
        'score_threshold': selected_if['score_threshold'],
        'contamination_selected_on_validation': selected_if['contamination'],
        'n_estimators_selected_on_validation': selected_if['n_estimators'],
        'max_samples_selected_on_validation': selected_if['max_samples'],
        'rule_z_threshold': selected_rule['setting'],
        'feature_names': selected_features,
        'validation_metrics': selected_if['metrics'],
        'seed': args.seed,
        'training_data': 'synthetic; labels not used to fit Isolation Forest',
    }
    args.artifact.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(bundle, args.artifact)

    split_users = {split: len({r['user_id'] for r in rows if r['split'] == split})
                   for split in ('train', 'validation', 'test')}
    print('ANOMALY MODEL COMPARISON (synthetic data)')
    print(f'users train/validation/test={split_users["train"]}/{split_users["validation"]}/{split_users["test"]}')
    for split in ('train', 'validation', 'test'):
        total = sum(row['split'] == split for row in rows)
        ready = len(eligible_rows(rows, split))
        print(f'{split} cold-start coverage={ready}/{total} ({ready / total:.1%})')
    print(f'features ({len(selected_features)}): {", ".join(selected_features)}')
    print(f'validation Isolation Forest contamination={selected_if["contamination"]} '
          f'n_estimators={selected_if["n_estimators"]} max_samples={selected_if["max_samples"]}: '
          f'{format_metrics(selected_if["metrics"])}')
    print(f'validation median/MAD z>={selected_rule["setting"]}: {format_metrics(selected_rule["metrics"])}')
    print(f'test Isolation Forest: {format_metrics(binary_metrics(y_test, if_predictions))}')
    print(f'test median/MAD z>={selected_rule["setting"]}: {format_metrics(binary_metrics(y_test, rule_predictions))}')
    print('test recall by synthetic anomaly type (Isolation Forest / median-MAD):')
    for kind in ('large_purchase', 'repeat_burst', 'category_shift', 'weekend_cluster'):
        indices = [index for index, row in enumerate(test) if row['anomaly_type'] == kind]
        actual_kind = y_test[indices]
        count = int(actual_kind.sum())
        if count:
            if_recall = float(np.sum(if_predictions[indices] * actual_kind) / count)
            rule_recall = float(np.sum(rule_predictions[indices] * actual_kind) / count)
        else:
            if_recall = rule_recall = 0.0
        print(f'  {kind}: n={count} recall={if_recall:.4f}/{rule_recall:.4f}')
    print(f'artifact={args.artifact}')


if __name__ == '__main__':
    main()
