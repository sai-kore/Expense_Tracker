import unittest
from datetime import date, timedelta
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from features import (
    ANOMALY_FEATURE_NAMES,
    ANOMALY_FEATURE_NAMES_EXTENDED,
    FORECAST_FEATURE_NAMES,
    anomaly_history_ready,
    build_anomaly_features,
    build_forecast_features,
    forecast_history_ready,
)
from data.generate_synthetic import make_transactions
from anomaly_detector import predict_transaction
from forecast_predictor import predict_daily_discretionary


class FeatureTests(unittest.TestCase):
    def setUp(self):
        self.history = []
        for i in range(90):
            self.history.append({
                'date': (date(2025, 1, 1) + timedelta(days=i)).isoformat(),
                'amount_rupees': 100 + i % 5,
                'category': 'food' if i % 2 == 0 else 'transport',
                'type': 'expense',
            })

    def test_anomaly_features_do_not_change_when_future_transactions_change(self):
        candidate = {'date': '2025-03-03', 'amount_rupees': 500, 'category': 'food'}
        baseline = build_anomaly_features(self.history, candidate)
        changed_future = [
            {**row, 'amount_rupees': 99999, 'category': 'shopping'} if row['date'] > candidate['date'] else row
            for row in self.history
        ]
        changed_future.append({'date': '2025-12-01', 'amount_rupees': 99999, 'category': 'food'})
        self.assertEqual(set(baseline), set(ANOMALY_FEATURE_NAMES_EXTENDED))
        self.assertEqual(baseline, build_anomaly_features(changed_future, candidate))
        self.assertTrue(anomaly_history_ready(self.history, candidate))

    def test_forecast_features_do_not_change_when_future_transactions_change(self):
        as_of = date(2025, 3, 3)
        baseline = build_forecast_features(self.history, as_of)
        changed = [
            {**row, 'amount_rupees': 99999, 'category': 'shopping'} if row['date'] > as_of.isoformat() else row
            for row in self.history
        ]
        changed.append({'date': '2025-03-20', 'amount_rupees': 99999, 'category': 'food'})
        self.assertEqual(set(baseline), set(FORECAST_FEATURE_NAMES))
        self.assertEqual(baseline, build_forecast_features(changed, as_of))
        self.assertTrue(forecast_history_ready(self.history, as_of))

    def test_income_does_not_change_expense_features(self):
        candidate = {'date': '2025-04-01', 'amount_rupees': 500, 'category': 'food'}
        with_income = [*self.history, {'date': '2025-03-31', 'amount_rupees': 50000, 'category': 'income', 'type': 'income'}]
        self.assertEqual(build_anomaly_features(self.history, candidate), build_anomaly_features(with_income, candidate))

    def test_anomaly_recent_category_count_includes_prior_same_day_transactions(self):
        candidate = {'timestamp': '2025-04-01T12:00:00', 'amount_rupees': 110, 'category': 'food'}
        prior_same_day = {'timestamp': '2025-04-01T11:00:00', 'date': '2025-04-01',
                          'amount_rupees': 100, 'category': 'food', 'type': 'expense'}
        without = build_anomaly_features(self.history, candidate)
        with_prior = build_anomaly_features([*self.history, prior_same_day], candidate)
        self.assertEqual(with_prior['category_expense_count_7d'], without['category_expense_count_7d'] + 1)

    def test_generator_uses_user_level_splits_and_three_monthly_snapshots(self):
        transactions, anomalies, forecasts = make_transactions(user_count=12, months=2, seed=41)
        users_by_split = {}
        for row in transactions:
            users_by_split.setdefault(row['user_id'], set()).add(row['split'])
        self.assertTrue(all(len(splits) == 1 for splits in users_by_split.values()))
        self.assertEqual(len(forecasts), 12 * 2 * 3)
        self.assertTrue({'train', 'validation', 'test'}.issubset({row['split'] for row in forecasts}))
        self.assertEqual(len(anomalies), len(transactions))

    def test_generator_is_reproducible_for_a_fixed_seed(self):
        first = make_transactions(user_count=9, months=1, seed=99)
        second = make_transactions(user_count=9, months=1, seed=99)
        self.assertEqual(first, second)

    def test_generator_supports_disjoint_user_id_ranges(self):
        transactions, _anomalies, _forecasts = make_transactions(user_count=9, months=1, seed=99, user_offset=10000)
        self.assertTrue(all(row['user_id'].startswith('user_10') for row in transactions))

    def test_detector_uses_median_mad_when_history_is_too_short(self):
        result = predict_transaction([], {'date': '2025-01-01', 'amount_rupees': 500, 'category': 'food'},
                                     {'rule_z_threshold': 3.0})
        self.assertEqual(result['method'], 'median_mad_cold_start')
        self.assertFalse(result['model_eligible'])
        self.assertTrue(result['is_anomaly'])

    def test_detector_uses_model_after_history_gate_passes(self):
        class IdentityScaler:
            def transform(self, values):
                return values

        class AnomalyScoreModel:
            def score_samples(self, values):
                return [-0.8]

        result = predict_transaction(self.history, {'date': '2025-04-01', 'amount_rupees': 500, 'category': 'food'},
                                     {'scaler': IdentityScaler(), 'model': AnomalyScoreModel(),
                                      'score_threshold': 0.5, 'rule_z_threshold': 3.0})
        self.assertEqual(result['method'], 'isolation_forest')
        self.assertTrue(result['model_eligible'])
        self.assertTrue(result['is_anomaly'])
        self.assertTrue(result['evidence'])
        self.assertTrue(all('description' in item for item in result['evidence']))

    def test_forecast_detector_uses_formula_when_history_is_too_short(self):
        result = predict_daily_discretionary([], date(2025, 3, 15), {
            'fallback_feature_name': 'discretionary_daily_average_90d_rupees',
        })
        self.assertEqual(result['method'], 'trailing_average_cold_start')
        self.assertFalse(result['model_eligible'])
        self.assertEqual(result['predicted_daily_discretionary_rupees'], 0.0)

    def test_forecast_detector_uses_random_forest_after_history_gate_passes(self):
        class FixedSpendModel:
            def predict(self, values):
                return [250.0]

        result = predict_daily_discretionary(self.history, date(2025, 4, 1), {
            'model': FixedSpendModel(),
            'feature_names': FORECAST_FEATURE_NAMES,
            'fallback_feature_name': 'discretionary_daily_average_90d_rupees',
        })
        self.assertEqual(result['method'], 'random_forest')
        self.assertTrue(result['model_eligible'])
        self.assertEqual(result['predicted_daily_discretionary_rupees'], 250.0)


if __name__ == '__main__':
    unittest.main()
