from pathlib import Path
import sys
import unittest
from datetime import date, timedelta

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

try:
    from ml import service
except ModuleNotFoundError:
    service = None


@unittest.skipIf(service is None, 'Install ml/requirements.txt to run FastAPI service tests')
class ServiceTests(unittest.TestCase):
    def setUp(self):
        class IdentityScaler:
            def transform(self, values):
                return values

        class AnomalyScoreModel:
            def score_samples(self, values):
                return [-0.8]

        self.previous_bundle = service.MODEL_BUNDLE
        self.previous_forecast_bundle = service.FORECAST_BUNDLE
        service.MODEL_BUNDLE = {
            'model': AnomalyScoreModel(), 'scaler': IdentityScaler(), 'score_threshold': 0.5,
            'rule_z_threshold': 3.0, 'feature_names': (
                'log_amount_rupees', 'amount_to_category_median', 'category_robust_z',
                'category_expense_count_7d', 'user_expense_spend_7d_rupees', 'is_weekend',
                'month_day_fraction',
            ),
        }
        class FixedSpendModel:
            def predict(self, values):
                return [250.0]

        service.FORECAST_BUNDLE = {
            'model': FixedSpendModel(),
            'feature_names': ('discretionary_daily_average_7d_rupees', 'discretionary_daily_average_30d_rupees',
                              'discretionary_daily_average_90d_rupees', 'month_to_date_discretionary_daily_rupees',
                              'discretionary_expense_count_30d', 'weekend_days_remaining', 'month_elapsed_fraction'),
            'fallback_feature_name': 'discretionary_daily_average_90d_rupees',
        }

    def tearDown(self):
        service.MODEL_BUNDLE = self.previous_bundle
        service.FORECAST_BUNDLE = self.previous_forecast_bundle

    def test_checked_in_artifacts_load_both_models(self):
        self.assertIsNotNone(self.previous_bundle)
        self.assertIsNotNone(self.previous_forecast_bundle)

    def test_batch_endpoint_returns_anomaly_predictions_without_user_metadata(self):
        history = [
            {'date': (date(2025, 1, 1) + timedelta(days=index)).isoformat(),
             'amount_rupees': 100, 'category': 'food', 'type': 'expense'}
            for index in range(90)
        ]
        request = service.BatchRequest(
            cases=[{'history': history, 'candidate': {'transaction_id': 'txn-1', 'date': '2025-04-01',
                         'amount_rupees': 500, 'category': 'food', 'type': 'expense'}}],
        )
        response = service.predict_batch(request)
        self.assertEqual(response['predictions'][0]['transaction_id'], 'txn-1')
        self.assertTrue(response['predictions'][0]['is_anomaly'])
        self.assertEqual(response['predictions'][0]['method'], 'isolation_forest')
        self.assertTrue(response['predictions'][0]['model_eligible'])

    def test_forecast_endpoint_uses_forecast_bundle(self):
        history = [
            {'date': (date(2025, 1, 1) + timedelta(days=index)).isoformat(),
             'amount_rupees': 100, 'category': 'food', 'type': 'expense'}
            for index in range(90)
        ]
        request = service.ForecastRequest(history=history, as_of=date(2025, 4, 1))
        response = service.predict_forecast(request)
        self.assertEqual(response['method'], 'random_forest')
        self.assertTrue(response['model_eligible'])
        self.assertEqual(response['predicted_daily_discretionary_rupees'], 250.0)

    def test_process_health_is_distinct_from_model_readiness(self):
        service.MODEL_BUNDLE = None
        service.FORECAST_BUNDLE = None
        health = service.health()
        self.assertEqual(health['status'], 'ok')
        self.assertEqual(health['readiness'], 'not_ready')
        with self.assertRaises(service.HTTPException) as error:
            service.readiness()
        self.assertEqual(error.exception.status_code, 503)
        self.assertEqual(error.exception.detail['missing_models'], ['anomaly', 'forecast'])


if __name__ == '__main__':
    unittest.main()
