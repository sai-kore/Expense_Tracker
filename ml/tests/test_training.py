import unittest

import numpy as np

from ml.train_anomaly import binary_metrics, format_metrics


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


if __name__ == '__main__':
    unittest.main()
