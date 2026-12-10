from pathlib import Path
import sys
import unittest

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ml.train_anomaly import binary_metrics, format_metrics, precision_first_score


class AnomalyMetricTests(unittest.TestCase):
    def test_binary_metrics_reports_precision_and_false_positive_rate(self):
        metrics = binary_metrics(
            np.asarray([1, 1, 0, 0]),
            np.asarray([1, 0, 1, 0]),
        )
        self.assertEqual(metrics['precision'], 0.5)
        self.assertEqual(metrics['recall'], 0.5)
        self.assertEqual(metrics['false_positive_rate'], 0.5)
        self.assertEqual((metrics['tp'], metrics['fp'], metrics['tn'], metrics['fn']), (1, 1, 1, 1))
        self.assertIn('fpr=0.5000', format_metrics(metrics))

    def test_precision_first_score_prefers_higher_precision_when_recall_floor_is_met(self):
        high_precision = {'precision': 0.75, 'recall': 0.08, 'false_positive_rate': 0.0005, 'f1': 0.145}
        high_f1_noisy = {'precision': 0.30, 'recall': 0.31, 'false_positive_rate': 0.0064, 'f1': 0.305}
        degenerate = {'precision': 1.0, 'recall': 0.01, 'false_positive_rate': 0.0, 'f1': 0.02}
        selected = max([high_f1_noisy, high_precision, degenerate], key=precision_first_score)
        self.assertIs(selected, high_precision)


if __name__ == '__main__':
    unittest.main()
