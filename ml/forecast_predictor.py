"""Inference helper for daily discretionary-spend forecasting."""
from __future__ import annotations

from datetime import date
from typing import Any

try:
    from .features import FORECAST_FEATURE_NAMES, build_forecast_features, forecast_history_ready
except ImportError:  # Support direct script use from the ml directory.
    from features import FORECAST_FEATURE_NAMES, build_forecast_features, forecast_history_ready


def predict_daily_discretionary(history: list[dict[str, Any]], as_of: date, bundle: dict[str, Any]) -> dict[str, Any]:
    features = build_forecast_features(history, as_of)
    eligible = forecast_history_ready(history, as_of)
    if not eligible:
        prediction = max(0.0, float(features[bundle['fallback_feature_name']]))
        return {
            'predicted_daily_discretionary_rupees': prediction,
            'method': 'trailing_average_cold_start',
            'model_eligible': False,
            'features': features,
        }
    values = [[features[name] for name in bundle.get('feature_names', FORECAST_FEATURE_NAMES)]]
    prediction = max(0.0, float(bundle['model'].predict(values)[0]))
    return {
        'predicted_daily_discretionary_rupees': prediction,
        'method': 'random_forest',
        'model_eligible': True,
        'features': features,
    }
