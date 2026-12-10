# ML models: spending anomalies and cash-flow forecast

This project trains and evaluates an anomaly candidate and a discretionary
spending forecast against simple formula baselines on synthetic data. Synthetic
results must be described as synthetic; they are not evidence of real-world
accuracy. These models are experimental review aids only: an anomaly flag is not
a finding of fraud or impulse spending. Do not train on private financial data
without explicit informed consent, appropriate data protection, and an approved
training process.

## Reproducible artifacts and deployment

The two deployment artifacts are versioned directly in `ml/artifacts/` beside
the code. The anomaly artifact is about 1.4 MB and the forecast artifact about
3.5 MB, so they are stored in Git rather than depending on Git LFS or an
external model registry. `ml/requirements.txt` pins scikit-learn 1.9.1 and
joblib 1.6.0, the versions used to serialize these bundles.

Recreate the synthetic training data and artifacts from the repository root:

```bash
python3 -m pip install -r ml/requirements.txt
python3 ml/data/generate_synthetic.py --seed 20261208 --users 300 --months 24
python3 ml/train_anomaly.py --seed 20261208
python3 ml/train_forecast.py --seed 20261210
```

Each user's rows remain in one split. Training selects settings on validation
users and evaluates the frozen selection on held-out test users. The artifacts
are experimental synthetic-data models; replacing them requires reviewing the
new holdout metrics and updating the UI's evaluation disclosure. From a clean
checkout, build with `docker build -f ml/Dockerfile -t smartfin-ml .`.
`/healthz` is process liveness; `/readyz` is separate and returns HTTP 503
unless both model bundles load. The Docker health check uses readiness. A
missing model or failed deserialization is visible instead of being reported
as ready.

## Data and targets

Run from the project root:

```bash
python3 -m unittest discover -s ml/tests -v
python3 ml/data/generate_synthetic.py
```

The generator defaults to 300 users and 24 months, uses seed `20261208`, and writes three CSV files under
`ml/data/generated/` (or the path passed with `--out`). It includes low, medium,
and high spending levels, weekday/weekend variation, beginning-of-month spikes,
calendar months of 28–31 days, and injected large-purchase, repeat-burst,
category-shift, and weekend-cluster behavior. Synthetic event times allow
same-day bursts to use only earlier purchases. Frequency assumptions are explicit
and intentionally varied: low-spend users have a 23% weekday / 38% weekend
chance of an active spending day and 1–2 transactions on that day; medium users
45% / 62% and 1–3 transactions; high users 68% / 82% and 1–4 transactions.
Daily activity probabilities vary by ±18% for person/month differences. This is
a plausible project simulation assumption, not a measured population statistic.
Use `--seed`, `--users`, and `--months` to reproduce or resize a run; at least 9
users are required for all three splits.

Users are stratified by spending level, then split 70/15/15 into train,
validation, and test. For the default 300 users that is 210/45/45 distinct users.
Every user’s transactions and snapshots stay in exactly one split. Forecasts
have three snapshots per month (days 5, 15, and 25), with targets computed only
from transactions after that snapshot. The generator prints transaction counts
per split that pass the initial fallback gates and injected anomaly counts by
type. These are dataset diagnostics; they do not tune gates on test users.

- `transactions.csv`: synthetic expense rows with event timestamps, spending level, and user split.
- `anomaly_samples.csv`: the same transactions with seven core features, one
  optional same-day feature, and
  `is_anomaly` (target), `anomaly_type` (analysis only, never a feature), split,
  and `model_eligible` gate status.
- `forecast_samples.csv`: three rows per user and month, seven as-of features, and
  `target_daily_discretionary_rupees` (mean daily discretionary expense after
  the as-of date through that month’s final day), split, and `model_eligible`.

## Shared features and cold start

`features.py` is imported by the generator and is intended to be reused by
training and serving. Both builders exclude candidate/future transactions from
features. The seven core anomaly features are log amount, amount/category median
ratio, robust category z-score, category count in the last 7 days, user expense
total in the last 7 days, weekend flag, and month-day fraction. The validation
experiment also tests an eighth feature: same-day category purchases before the
candidate. It is kept only if validation performance improves. Forecast features are
discretionary daily averages over 7/30/90 days, month-to-date daily average,
discretionary transaction count over 30 days, remaining weekend days, and month
elapsed fraction.

Initial minimum history before model use (thresholds/settings may be selected
using validation users only):

- Anomaly: at least 30 expenses in 90 days, at least 10 active days, and at
  least 5 expenses in the candidate category in that window.
- Forecast: at least 60 days of observed history, 20 discretionary expenses in
  90 days, and activity in at least 8 distinct weeks in that window.

Below these thresholds, use the existing rule/formula. The final test-user split
must remain untouched until model selection is complete.

## Anomaly model comparison

Install the Python dependency, generate the dataset, then run the comparison:

```bash
python3 -m pip install -r ml/requirements.txt
python3 ml/data/generate_synthetic.py
python3 ml/train_anomaly.py
```

Isolation Forest is fit without anomaly labels; labels are targets for
evaluation only. Validation users choose between the seven core features and
the eight-feature set, 100/200 trees, 128/256 samples per tree, and score
cutoffs. The median/MAD baseline selects its robust-z cutoff on validation
users too. Test users are used only after these choices are frozen. Use
`--validation-only` while iterating so the test split is not read. Only samples
passing the anomaly cold-start gate are scored by ML; `anomaly_detector.py`
falls back to the median/MAD rule when history is too short.

The trained artifact defaults to
`ml/artifacts/anomaly_isolation_forest.joblib`. Treat it as a generated
synthetic-data artifact; it is not a production model unless it performs well
on real, consented data too.

## Local ML service

After training, run the service from the project root and bind it to loopback:

```bash
uvicorn ml.service:app --host 127.0.0.1 --port 8001
```

The checked-in model artifacts were serialized with scikit-learn 1.9.1.
Rebuild the ML image after changing either pinned serialization dependency or
replacing either artifact.

Set `ML_SERVICE_URL=http://127.0.0.1:8001` in `server/.env`. For anomaly checks,
for each candidate,
the Node API sends at most its preceding 90 days of transaction date, amount,
category, type, and local timestamp fields; later transactions and descriptions
are excluded. It rejects non-loopback service URLs, has a short timeout,
and keeps its existing rule results if the local model service is down. Every
flag identifies its rule/model source and gives human-readable evidence from
measured features. Users can mark a flag useful or incorrect; this feedback is
stored with their transaction and is not used to train models.

The same service also exposes `POST /v1/forecast/daily-spend`. Node sends only
expense date/timestamp, amount, category, and type from the preceding 90 days;
transaction descriptions, notes, income, and same-day/future rows are excluded.
The forest is used only for the current-month forecast when its minimum-history
gate passes. Its target is daily discretionary spend after the as-of day.
Unpaid essential bill occurrences are calculated by the existing Node service
and added separately. If the service is off, times out, or history is too short,
the existing Node spending formula remains in effect. The response identifies
the synthetic model method and includes a synthetic-data quality marker.

## Forecast model comparison

Train/evaluate the Random Forest against the trailing 7/30/90-day mean:

```bash
python3 ml/train_forecast.py
```

The seven allow-listed features are 7/30/90-day discretionary daily averages,
month-to-date discretionary daily average, 30-day discretionary transaction
count, remaining weekend days, and month elapsed fraction. The target is average
daily discretionary spend from the day after the snapshot through month end.
The model only uses rows with at least 60 days of history, 20 discretionary
expenses in the preceding 90 days, and activity in 8 distinct weeks. Otherwise
inference uses the selected trailing-average formula. Settings are selected on
validation users; test users are read only for the final comparison. Use
`--validation-only` while iterating.

On the checked-in 300-user synthetic dataset (seed `20261208`, 24 months and
three snapshots per month), the checked-in forecast artifact's MAE on the
untouched 45-user test split is ₹169.04/day versus ₹189.33/day for its selected
90-day formula. These are synthetic-only results, not real-user accuracy
claims. Artifact:
`ml/artifacts/discretionary_forecast.joblib`.

## Holdout comparison

| Task | Selected model | Baseline | Test result | Summary |
| --- | --- | --- | --- | --- |
| Discretionary forecast | Random Forest | 90-day trailing average | MAE ₹169.04/day vs ₹189.33/day | Synthetic test MAE improved 10.7% |
| Spending anomalies | Isolation Forest | Median/MAD rule | Precision 0.8333, recall 0.0702, FPR 0.01% vs precision 0.4737, recall 0.0947, FPR 0.10% | Precision-first threshold selection cuts false positives |

For the anomaly result, the Isolation Forest produced 4 false positives among
31,418 normal examples; the median/MAD baseline produced 30. The false-positive
rate is `FP / (FP + TN)`. Both comparisons use generated transactions and
held-out synthetic users. They do not establish performance on real students
or real bank data; these scores must not be described as real-world accuracy.

## Synthetic evaluation from the first frozen feature run

Earlier feature-selection runs reported different scores, including 29.45%
precision and 30.23% recall. Metrics above are recomputed from the currently
versioned model artifact and its reproducible generated test split. Neither
evaluation represents real-world accuracy; predictions are prompts for user
review and the evidence is shown so users can judge each flag.
