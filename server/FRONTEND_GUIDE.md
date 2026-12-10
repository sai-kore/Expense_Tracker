# Frontend Integration Guide

The connected client is in ../client and uses React/Vite. The API base defaults to http://localhost:5000/api/v1; set VITE_API_BASE_URL to override it. Run the API with Docker Compose from the repository root, then run npm ci and npm run dev in client/.

## Authentication and requests

The API sets an HttpOnly session cookie. Send credentials: include on every request; never store the JWT in browser storage. Browser writes must include the allowed Origin or Referer. Configure the exact local and deployed frontend origins in FRONTEND_ORIGINS.

Successful responses use {success:true,data:...}; collection endpoints may also return pagination or meta. Handle 401, 403, 404, 409, 413 and 422 responses. A null cash estimate means opening-balance/history information is missing, not zero.

## Main screens and API flow

- **Profile and budgets:** GET/PUT /profile, GET/POST/PATCH/DELETE /budgets. Planned allowances are not actual cash.
- **Expenses:** POST/GET/PATCH/DELETE /transactions. Category may be omitted when creating a transaction; the API classifies the description, accepts a category at confidence 0.5 or higher, and otherwise stores other. A supplied category is marked categorySource=user; an inferred label is categorySource=auto. The Add Expense form also offers a Suggest from description button; users can change the result before saving.
- **CSV:** use POST /transactions/import/preview before POST /transactions/import. Missing categories are automatically suggested using the same confidence fallback. The import response includes autoCategorised, imported, duplicates and failed counts. Identical statement retries are idempotent; genuine duplicate rows in one file stay separate.
- **Cash flow:** GET /analytics/summary, /analytics/forecast, /risk/liquidity and /expenses/upcoming. Planned bills are accounted for in forecasts and safe-to-spend. The forecast labels the Random Forest result as a Discretionary Spending Forecast; month-end cash is a calculated projection and the response identifies the model/formula method and ML availability.
- **Impulse signals:** GET /analytics/impulse?month=YYYY-MM returns flagged transactions, trigger names, impulseScore, total, discretionarySharePercent and precision for flagged transactions with user-provided planned/impulse labels. The score is an explainable rule score, not proof of intent.
- **Savings:** GET /savings, /savings/goals, /savings/rules and /savings/entries. Automatic round-ups apply to eligible expenses from the last seven days, including recent imported rows, subject to available cash, goals and the daily cap. Weekly contributions use the configured amount and goal, run at most once per local Monday–Sunday week, and are retried during the week if cash is insufficient. Savings entries remain virtual; no money is transferred.
- **Investment simulator:** POST /investment-simulations/compare with monthlyAmount, durationMonths and contributionTiming returns nine option/scenario projections, worst-case values and a cash recommendation. It does not execute orders. GET/POST/PATCH/DELETE /investment-holdings stores manually entered values for exposure estimates.
- **ML:** /analytics/anomalies and /analytics/forecast can use the optional Python service after their history gates pass. Every anomaly flag explains its evidence and whether rules or ML produced it; users can mark it useful or incorrect with PATCH /analytics/anomalies/:transactionId/feedback. Feedback is not used for training. The service readiness endpoint reports unavailable model artifacts; Node explicitly identifies rule/formula fallback use. Evaluation metrics and training data are synthetic and are not real-world accuracy estimates.

## Demo and reviewer clarity

The header shows **Sample data** when using the browser-only demo workspace. Those edits live in session/browser storage and never reach the API. To inspect persisted synthetic records instead, start Mongo, Node and Python with Docker Compose, run the demo seed command from the repository README, then log in with demo.student@smartfintech.dev / student123. The seed user is deliberately different from the browser demo login.

## Product boundaries

- Savings allocations are virtual ledger entries, never bank transfers.
- Investment projections use fixed assumptions and are educational illustrations, not return predictions, personal advice, SIP orders or broker data.
- Planned/impulse labels come from the user. Triggered purchases are not objectively classified as impulsive.
- ML validation uses synthetic users and data. Do not present it as real-world accuracy.
