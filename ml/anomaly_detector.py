"""Inference helpers for the trained anomaly model and cold-start fallback."""
from __future__ import annotations

from typing import Any

try:
    from .features import ANOMALY_FEATURE_NAMES, anomaly_history_ready, build_anomaly_features
except ImportError:  # Support direct script usage from the ml directory.
    from features import ANOMALY_FEATURE_NAMES, anomaly_history_ready, build_anomaly_features


def median_mad_prediction(features: dict[str, float], z_threshold: float) -> bool:
    """Explainable baseline/fallback based on the category median and MAD."""
    return float(features['category_robust_z']) >= float(z_threshold)


def anomaly_evidence(features: dict[str, float], model_score: float | None = None) -> list[dict[str, str | float]]:
    evidence = []
    ratio = float(features['amount_to_category_median'])
    if ratio >= 1.5:
        evidence.append({
            'feature': 'amount_to_category_median',
            'value': round(ratio, 2),
            'description': f'Amount was {ratio:.1f}× the recent category median.',
        })
    robust_z = float(features['category_robust_z'])
    if robust_z >= 2.0:
        evidence.append({
            'feature': 'category_robust_z',
            'value': round(robust_z, 2),
            'description': f'Amount was {robust_z:.1f} robust deviations above the category median.',
        })
    recent_count = float(features['category_expense_count_7d'])
    if recent_count >= 3:
        evidence.append({
            'feature': 'category_expense_count_7d',
            'value': recent_count,
            'description': f'{int(recent_count)} earlier expenses in this category occurred in the prior 7 days.',
        })
    same_day_count = float(features['same_day_category_count_before_candidate'])
    if same_day_count > 0:
        evidence.append({
            'feature': 'same_day_category_count_before_candidate',
            'value': same_day_count,
            'description': f'{int(same_day_count)} earlier expenses in this category were logged that day.',
        })
    if not evidence and model_score is not None:
        evidence.append({
            'feature': 'combined_model_score',
            'value': round(model_score, 4),
            'description': 'The combination of measured transaction features differed from synthetic training patterns.',
        })
    return evidence


def predict_transaction(history: list[dict[str, Any]], candidate: dict[str, Any], bundle: dict[str, Any]) -> dict[str, Any]:
    """Predict using Isolation Forest when history is ready; otherwise use rules."""
    features = build_anomaly_features(history, candidate)
    eligible = anomaly_history_ready(history, candidate)
    if not eligible:
        return {
            'is_anomaly': median_mad_prediction(features, bundle['rule_z_threshold']),
            'method': 'median_mad_cold_start',
            'model_eligible': False,
            'score': features['category_robust_z'],
            'features': features,
            'evidence': anomaly_evidence(features),
        }

    feature_names = bundle.get('feature_names', ANOMALY_FEATURE_NAMES)
    values = [[features[name] for name in feature_names]]
    scaled = bundle['scaler'].transform(values)
    score = -float(bundle['model'].score_samples(scaled)[0])
    return {
        'is_anomaly': score >= bundle['score_threshold'],
        'method': 'isolation_forest',
        'model_eligible': True,
        'score': score,
        'features': features,
        'evidence': anomaly_evidence(features, score),
    }
