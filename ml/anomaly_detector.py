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
    }
