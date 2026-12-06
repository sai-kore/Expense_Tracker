const { scoreAnomaly } = require('../../services/anomaly.service');

describe('anomaly thresholds', () => {
  test('uses explainable ratio bands and ignores ordinary or invalid baselines', () => {
    expect(scoreAnomaly(249, 100)).toBeNull();
    expect(scoreAnomaly(250, 100)).toEqual({ ratio: 2.5, severity: 'low' });
    expect(scoreAnomaly(300, 100)).toEqual({ ratio: 3, severity: 'moderate' });
    expect(scoreAnomaly(400, 100)).toEqual({ ratio: 4, severity: 'high' });
    expect(scoreAnomaly(100, 0)).toBeNull();
  });
});
