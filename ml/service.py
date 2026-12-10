"""Small local FastAPI wrapper for the synthetic-trained anomaly candidate."""
from __future__ import annotations

import os
from pathlib import Path
import sys
from datetime import date
from typing import Any, Literal

import joblib
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
try:
    from .anomaly_detector import predict_transaction
    from .forecast_predictor import predict_daily_discretionary
except ImportError:  # Support `uvicorn service:app` from the ml directory.
    from anomaly_detector import predict_transaction
    from forecast_predictor import predict_daily_discretionary

DEFAULT_MODEL_PATH = ROOT / 'ml/artifacts/anomaly_isolation_forest.joblib'
MODEL_PATH = Path(os.getenv('ML_MODEL_PATH', str(DEFAULT_MODEL_PATH)))
FORECAST_MODEL_PATH = Path(os.getenv('ML_FORECAST_MODEL_PATH', str(ROOT / 'ml/artifacts/discretionary_forecast.joblib')))


def load_bundle(path: Path, required: set[str], model_name: str) -> dict[str, Any] | None:
    if not path.exists():
        return None
    try:
        bundle = joblib.load(path)
        if not required.issubset(bundle):
            raise ValueError(f'Model artifact is missing required fields: {sorted(required - set(bundle))}')
        return bundle
    except Exception as exc:
        raise RuntimeError(f'Could not load {model_name} model artifact at {path}: {exc}') from exc


class TransactionInput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    date: str
    timestamp: str | None = None
    amount_rupees: float = Field(gt=0, le=10_000_000)
    category: str = Field(min_length=1, max_length=40)
    type: Literal['expense'] = 'expense'


class CandidateInput(TransactionInput):
    transaction_id: str = Field(min_length=1, max_length=80)


class CandidateCase(BaseModel):
    model_config = ConfigDict(extra='forbid')
    history: list[TransactionInput] = Field(max_length=5000)
    candidate: CandidateInput


class BatchRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    cases: list[CandidateCase] = Field(min_length=1, max_length=200)


class ForecastRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    history: list[TransactionInput] = Field(max_length=5000)
    as_of: date


app = FastAPI(title='SmartFin local ML service', version='1.1.0')
MODEL_BUNDLE = load_bundle(
    MODEL_PATH, {'model', 'scaler', 'score_threshold', 'rule_z_threshold', 'feature_names'}, 'anomaly',
)
FORECAST_BUNDLE = load_bundle(
    FORECAST_MODEL_PATH, {'model', 'fallback_feature_name', 'feature_names'}, 'forecast',
)


@app.get('/healthz')
def health() -> dict[str, Any]:
    return {
        'status': 'ok',
        'readiness': 'ready' if MODEL_BUNDLE is not None and FORECAST_BUNDLE is not None else 'not_ready',
        'anomaly_model_loaded': MODEL_BUNDLE is not None,
        'forecast_model_loaded': FORECAST_BUNDLE is not None,
    }


@app.get('/readyz')
def readiness() -> dict[str, Any]:
    models = {
        'anomaly': 'loaded' if MODEL_BUNDLE is not None else 'unavailable',
        'forecast': 'loaded' if FORECAST_BUNDLE is not None else 'unavailable',
    }
    missing_models = [name for name, status in models.items() if status != 'loaded']
    if missing_models:
        raise HTTPException(
            status_code=503,
            detail={'status': 'not_ready', 'models': models, 'missing_models': missing_models},
        )
    return {'status': 'ready', 'models': models, 'missing_models': []}


@app.post('/v1/anomalies/batch')
def predict_batch(request: BatchRequest) -> dict[str, list[dict[str, Any]]]:
    if MODEL_BUNDLE is None:
        raise HTTPException(status_code=503, detail='Anomaly model is not loaded')
    predictions = []
    for case in request.cases:
        history = [item.model_dump(exclude_none=True) for item in case.history]
        candidate = case.candidate.model_dump(exclude_none=True)
        transaction_id = candidate.pop('transaction_id')
        result = predict_transaction(history, candidate, MODEL_BUNDLE)
        predictions.append({'transaction_id': transaction_id, **result})
    return {'predictions': predictions}


@app.post('/v1/forecast/daily-spend')
def predict_forecast(request: ForecastRequest) -> dict[str, Any]:
    if FORECAST_BUNDLE is None:
        raise HTTPException(status_code=503, detail='Forecast model is not loaded')
    history = [item.model_dump(exclude_none=True) for item in request.history]
    return predict_daily_discretionary(history, request.as_of, FORECAST_BUNDLE)
