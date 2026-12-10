# SmartFin REST API

**Contract version:** 1.0 · **Base path:** `/api/v1` · **Currency:** INR · **Content type:** JSON except CSV upload.

This contract defines **56 operations**. All money sent to or returned by the API is a JSON number of rupees with at most two decimal places; persistence and arithmetic use integer paise. Dates are ISO 8601. Examples use illustrative IDs and values.

## Contract rules

### Authentication and transport

Authentication uses a signed JWT in an `HttpOnly`, `Secure` in production, `SameSite` cookie named `smartfin_token` (configurable with `COOKIE_SAME_SITE=lax|none`; `none` also forces `Secure`). Use `none` for cross-site frontend/API deployments over HTTPS; browser third-party-cookie policies may still apply. Browser requests use `credentials: "include"`; CORS allows only configured origins with credentials. Never put a token in JSON, local storage, a URL, or logs. Login and registration set the cookie; logout increments the user’s `authVersion`, revoking all previously issued sessions, and clears the cookie. Mutating cookie-authenticated browser requests are protected by an Origin/Referer allowlist. This backend does not issue a synchronizer CSRF token; browser requests must include an allowed Origin or Referer, while origin-less non-browser clients are accepted. Passwords are hashed with bcrypt. Public routes are marked explicitly below.

### Response envelope

Successful requests return `{ "success": true, "data": ... }`; a human-readable `message` may be included. Collection responses include `pagination`. Create operations return `201`; other successful reads/updates/deletes return `200` (a successful delete may return `204` with no body only if the implementation standardizes that choice; this contract uses `200`).

```json
{ "success": true, "data": { "id": "665000000000000000000001", "amount": 250.5 } }
```

Errors use one shape. Validation errors are `422`; malformed JSON/query syntax is `400`.

```json
{
  "success": false,
  "error": { "code": "VALIDATION_ERROR", "message": "Request validation failed", "details": [{ "field": "amount", "message": "Must be greater than zero" }] }
}
```

Status/code mapping: `400 BAD_REQUEST`, `401 UNAUTHENTICATED`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 CONFLICT`, `413 FILE_TOO_LARGE`, `422 VALIDATION_ERROR`, `429 RATE_LIMITED`, `500 INTERNAL_ERROR`. Domain codes include `EMAIL_EXISTS`, `INVALID_CREDENTIALS`, `PROFILE_NOT_FOUND`, `OPENING_BALANCE_LOCKED`, `BUDGET_EXISTS`, `SAVINGS_DEPENDENCY`, goal errors (`GOAL_TARGET_BELOW_SAVED`, `GOAL_NOT_FUNDED`, `GOAL_HAS_BALANCE`, `GOAL_NOT_ACTIVE`, `GOAL_TARGET_EXCEEDED`), savings errors (`INSUFFICIENT_AVAILABLE_CASH`, `INSUFFICIENT_SAVINGS_BALANCE`, `DUPLICATE_ALLOCATION`, `DUPLICATE_SAVINGS_ENTRY`, `DAILY_SAVINGS_LIMIT`), and rule errors (`ROUND_UP_DISABLED`, `LOW_SPEND_STREAK_DISABLED`, `LOW_SPEND_HISTORY_INSUFFICIENT`, `LOW_SPEND_STREAK_NOT_MET`). Do not expose stack traces, database messages, secrets, or whether an unowned ID exists. For unowned resources return `404` to avoid ID enumeration. Zod validates params, query, JSON body, and CSV mapping; unknown body keys are rejected (except explicitly documented extension metadata). Amounts must be finite, positive unless a field explicitly permits zero, and represent no more than two decimal places. IDs must be valid MongoDB ObjectIds.

### Pagination, dates, and ownership

Paged list routes accept `page` (default `1`, integer ≥1) and `limit` (default `20`, integer 1–100); response metadata is `{page,limit,total,totalPages}`. Sort is newest first unless stated otherwise. Month filters use `YYYY-MM`; date filters use `YYYY-MM-DD`, inclusive in the user's configured timezone (default `Asia/Kolkata`). Store event dates as UTC instants plus the user's effective timezone where a local calendar boundary matters; financial date-only fields (budget month, due date) are strings/UTC-normalized calendar values, not implicit server-local dates.

The authenticated user's ID comes only from verified auth middleware. Every read/write scopes by that ID, including nested goal, alert, simulation and import resources. Never trust `userId` in a request. CSV parsing has file type/size/row limits, validates every row, and never executes formulas. Mutations that create a transaction and its savings ledger consequence must be idempotent/transactional where supported; client retries must not double-book.

### Money semantics and core formulas

- `Profile.monthlyAllowance`, `monthlyStipend`, `monthlyOtherIncome` and fixed-expense plans are **planned/expected** values. They are not cash and are never added to actual balance until an `income` transaction is recorded.
- `openingBalance` is actual cash at `openingBalanceAsOf`. Actual cash at a requested date is `openingBalance + posted income transactions - posted expense transactions` on/after that date. Virtual savings allocations do **not** move or subtract cash: they are earmarks of that cash.
- `reservedSavings` is the positive net virtual ledger balance; `availableCash = max(0, actualCash - reservedSavings)`. Do not subtract reservations twice. `availableToSpend = max(0, actualCash - reservedSavings - all unpaid planned bills due in the selected horizon)`; essential bills are reported separately. A forecast is a projection, never a posted transaction.
- Planned income may be included in forecast only as explicitly labeled `expectedRemainingIncome`; do not include it in actual cash or monthly actual income.
- Investment simulations are educational projections only. They do not create holdings, debit cash, reserve savings, execute orders, or represent real investment performance. Manually entered holding values are separate and used only for exposure guidance.

## Endpoint index (56 operations)

| # | Method | Path | Auth | Purpose |
|---:|---|---|---|---|
|1|POST|`/auth/register`|Public|Register|
|2|POST|`/auth/login`|Public|Login|
|3|POST|`/auth/logout`|Required|Logout|
|4|GET|`/auth/me`|Required|Current user|
|5|GET|`/profile`|Required|Read profile|
|6|PUT|`/profile`|Required|Create/replace profile plan|
|7|POST|`/transactions`|Required|Create transaction|
|8|GET|`/transactions`|Required|List/filter transactions|
|9|GET|`/transactions/:id`|Required|Read transaction|
|10|PATCH|`/transactions/:id`|Required|Update transaction|
|11|DELETE|`/transactions/:id`|Required|Delete transaction|
|12|POST|`/transactions/import`|Required|Import CSV|
|13|GET|`/budgets`|Required|List monthly budgets|
|14|POST|`/budgets`|Required|Create budget|
|15|PATCH|`/budgets/:id`|Required|Update budget|
|16|DELETE|`/budgets/:id`|Required|Delete budget|
|17|GET|`/analytics/summary`|Required|Monthly dashboard summary|
|18|GET|`/analytics/spending-breakdown`|Required|Category totals|
|19|GET|`/analytics/trends`|Required|Monthly trend series|
|20|GET|`/analytics/forecast`|Required|Cash forecast|
|21|GET|`/analytics/anomalies`|Required|Unusual transactions|
|22|GET|`/expenses/upcoming`|Required|Upcoming planned essentials|
|23|GET|`/savings`|Required|Savings overview|
|24|GET|`/savings/goals`|Required|List goals|
|25|POST|`/savings/goals`|Required|Create goal|
|26|PATCH|`/savings/goals/:id`|Required|Update goal|
|27|DELETE|`/savings/goals/:id`|Required|Delete goal|
|28|GET|`/savings/rules`|Required|Read savings rules|
|29|PUT|`/savings/rules`|Required|Replace savings rules|
|30|POST|`/savings/allocations`|Required|Create virtual allocation|
|31|GET|`/savings/entries`|Required|List savings ledger|
|32|GET|`/savings/entries/:id`|Required|Read ledger entry|
|33|POST|`/savings/releases`|Required|Release virtual savings from a goal|
|34|GET|`/investment-options`|Required|List simulator assumptions|
|35|POST|`/investment-simulations`|Required|Run/save simulation|
|36|GET|`/investment-simulations`|Required|List simulations|
|37|GET|`/investment-simulations/:id`|Required|Read simulation|
|38|DELETE|`/investment-simulations/:id`|Required|Delete simulation record|
|39|GET|`/financial-health`|Required|Health score and recommendations|
|40|GET|`/risk/liquidity`|Required|Liquidity guardrail check|
|41|GET|`/alerts`|Required|List alerts|
|42|PATCH|`/alerts/:id/read`|Required|Mark alert read|
|43|DELETE|`/alerts/:id`|Required|Dismiss alert|
|44|POST|`/what-if`|Required|Run non-mutating scenario|

Emergency Mode is implemented as a client-visible response mode using the liquidity and forecast endpoints, not as a separate persisted server session in v1. This keeps emergency mode as a client-side presentation and avoids implying that the server moves money or changes actual investments.

## Authentication (4)

### 1. `POST /auth/register` — Public

Body: `{ "name":"Asha Rao", "email":"asha@example.com", "password":"StrongPass123!" }`. Name 1–80 chars; email normalized/lowercased; password 8–72 chars and must satisfy configured strength policy. Duplicate normalized email returns `409 EMAIL_EXISTS`. Creates user, empty profile state and session cookie.

```json
{ "success": true, "data": { "user": { "id":"665000000000000000000001", "name":"Asha Rao", "email":"asha@example.com" }, "profileComplete":false } }
```

### 2. `POST /auth/login` — Public

Body: `{ "email":"asha@example.com", "password":"StrongPass123!" }`. Invalid credentials always return `401 INVALID_CREDENTIALS`; rate-limit repeated attempts. Success sets cookie and returns the same public user shape as register.

### 3. `POST /auth/logout` — Required

No body/query. Increments the user’s `authVersion`, revoking all previously issued sessions, and clears the cookie with matching attributes. Repeating logout while authenticated is safe. Response: `{ "success":true, "data":{ "loggedOut":true } }`.

### 4. `GET /auth/me` — Required

No query/body. Returns `{ "success":true, "data":{ "user":{ "id":"665000000000000000000001", "name":"Asha Rao", "email":"asha@example.com" }, "profileComplete":true } }`.

## Profile (2)

### 5. `GET /profile` — Required

Returns `404 PROFILE_NOT_FOUND` until set. Response data includes `monthlyAllowance`, `monthlyStipend`, `monthlyOtherIncome`, `openingBalance`, `openingBalanceAsOf`, `currency:"INR"`, `timezone`, `riskTolerance`, `savingsTarget`, `riskAssessment` inputs, calculated `riskProfile`, and `fixedExpenses[]` (`id,name,amount,category,dueDay,dueMonth,isEssential,recurrence,isActive`). Amounts are rupees. Fixed-expense amount is a monthly amount; quarterly and yearly occurrences multiply it by three and twelve. Inactive plans are excluded from upcoming bills and liquidity calculations. These are plans, not transactions.

### 6. `PUT /profile` — Required

Create or replace the user's profile (idempotent upsert). Body example:

```json
{ "monthlyAllowance":10000, "monthlyStipend":2000, "monthlyOtherIncome":0, "openingBalance":3000, "openingBalanceAsOf":"2026-12-01", "timezone":"Asia/Kolkata", "riskTolerance":"low", "savingsTarget":2000, "riskAssessment":{"incomeRegularity":"variable","monthlyEssentialExpenses":6000,"existingSavings":18000,"investmentHorizonMonths":36,"lossComfort":"moderate"}, "fixedExpenses":[{"name":"Hostel fees","amount":3000,"category":"housing","dueDay":5,"isEssential":true,"recurrence":"monthly","isActive":true}] }
```

All money ≥0, ≤2 decimal places; dueDay 1–31; risk tolerance `low|moderate|high`; timezone must be valid IANA zone; at most 50 fixed expenses. Recurrence is `monthly|quarterly|yearly`; quarterly/yearly plans also require `dueMonth` 1–12. `riskAssessment` combines income regularity, essential monthly expenses, existing savings, investment horizon, and comfort with losses. The calculated score assigns 20 points to each factor and reports a documented conservative/balanced/growth-oriented tier; the legacy risk-tolerance answer alone is not treated as an assessment. Response is the full profile with generated subdocument IDs. Editing a plan never creates income/expense transactions.

## Transactions and CSV (6)

Transaction request shape: `{description,amount,type,category?,date,notes?,source?}`. `type` is `income|expense`; amount >0; category is optional; when supplied it is a trimmed 1–40-character label, otherwise the description classifier supplies a category at confidence ≥0.5 or falls back to `other`; description 1–160 chars; notes ≤500; date ISO date/instant not more than 5 years in the future. Transaction response `date` is a `YYYY-MM-DD` calendar date in the user's profile timezone; `purchaseTimeAvailable` indicates whether a time was actually supplied; `createdAt` remains a separate UTC record-creation timestamp. Date-only CSV imports do not receive a fabricated purchase time. `source` is `manual|csv` and is server-set for imports.

### 7. `POST /transactions` — Required

Body: `{ "description":"Canteen lunch", "amount":120.50, "type":"expense", "category":"food", "date":"2026-12-06", "notes":"" }`. Creates an actual posted ledger transaction. Response `201` with transaction `{id,description,amount,type,category,categorySource,date,source,createdAt}`; `categorySource` is `user` or `auto`. Income is actual only after this operation succeeds.

### 8. `GET /transactions` — Required

Query: pagination plus optional `type`, `category`, `month=YYYY-MM`, `from`, `to`, `sort=recent|oldest`. `from` and `to` are inclusive and must be ordered; `month` cannot be combined with `from/to`. Response data is an array of transaction objects and pagination metadata.

### 9. `GET /transactions/:id` — Required

Valid ObjectId path param; no body/query. Returns owned transaction, else `404`.

### 10. `PATCH /transactions/:id` — Required

Body is a non-empty subset of transaction fields except `source`, `userId`, `importId`, and `fingerprint`. Revalidates amount/type/date. Response is updated transaction. If linked savings allocations are derived from this transaction, the service must reverse/recompute them atomically or reject the edit with `409 SAVINGS_DEPENDENCY`; never silently leave a stale round-up.

### 11. `DELETE /transactions/:id` — Required

No body. Deletes an owned transaction. If ledger allocations were triggered by it, reverse those entries in the same transaction or return `409 SAVINGS_DEPENDENCY`; virtual savings must remain balanced. Response `{ "success":true,"data":{"deleted":true} }`.

### 12. `POST /transactions/import` — Required

Multipart fields: `file` (CSV, max 5 MB and 10,000 data rows); optional `mapping` as a JSON string with column names for `date,description,amount,type,category`; optional `dateFormat` from `YYYY-MM-DD`, `DD/MM/YYYY`, `MM/DD/YYYY`, `DD-MM-YYYY`, or `MM-DD-YYYY`. ISO timestamp dates are also accepted. The importer requires one amount column and one type/direction column; separate Debit/Credit columns and two-digit-year or month-name dates need preprocessing. Header auto-detection is allowed, but ambiguous mappings return `422`. Ambiguous day/month dates require an explicit `dateFormat`; the server does not assume DD/MM/YYYY. Dates and amounts validate per row; invalid rows are skipped and reported. An exact retry of the same file bytes with the same resolved mapping and date format returns stored row outcomes without posting again. Rows with identical date/amount/description but no reference at different row positions in the same file remain separate transactions; matching rows are prevented from being inserted in a different batch. A repeated bank reference/UTR is treated as a duplicate. Response example: `{ "success":true,"data":{"imported":42,"autoCategorised":10,"duplicates":3,"failed":2,"errors":[{"row":8,"field":"date","message":"Invalid date"}]}}`. Missing row categories are classified with the create fallback. Overrides and non-empty CSV category values are marked user-supplied. Import and transaction records are user-scoped; the file is not retained after processing.

## Budgets (4)

Budget fields: category, monthly limit (rupees), month `YYYY-MM`. One budget per user/category/month. Actual spending counts only posted expense transactions matching category and month; budget remaining is `limit - actualSpend` and may be negative.

### 13. `GET /budgets` — Required

Query: `month=YYYY-MM` (defaults to current month in user timezone), pagination. Returns `{id,category,month,limit,actualSpend,remaining,percentUsed}`; percent may exceed 100.

### 14. `POST /budgets` — Required

Body: `{ "category":"food", "limit":2000, "month":"2026-12" }`. Limit >0. Duplicate returns `409 BUDGET_EXISTS`. Response `201` with same computed shape.

### 15. `PATCH /budgets/:id` — Required

Body: non-empty subset of `category,limit,month`; uniqueness is rechecked. Response updated budget with computed spending.

### 16. `DELETE /budgets/:id` — Required

No body; returns `{ "success":true,"data":{"deleted":true} }`. Does not affect transactions.

## Analytics and upcoming expenses (6)

For analytics, `month=YYYY-MM` defaults to current month; range-based trends use explicit validated range. All actual totals derive from transactions, never profile-planned income. Response money values are rupees.

### 17. `GET /analytics/summary` — Required

Query `month`. Data: `month,actualIncome,actualExpenses,actualCashBalance,reservedSavings,availableCash,upcomingEssentialExpenses,availableToSpend,dailySafeToSpend,predictedMonthEndBalance,expectedRemainingIncome`. Example: `{ "month":"2026-12","actualIncome":12000,"actualExpenses":6500,"actualCashBalance":8500,"reservedSavings":1500,"availableCash":7000,"upcomingEssentialExpenses":1000,"availableToSpend":6000,"dailySafeToSpend":300,"predictedMonthEndBalance":5000,"expectedRemainingIncome":0 }`. If opening balance is absent, cash-dependent fields are `null` and response includes `dataQuality:["opening_balance_missing"]`; do not imply zero cash.

### 18. `GET /analytics/spending-breakdown` — Required

Query `month`. Returns expense categories only: `[{"category":"food","amount":2500,"percentage":38.46}]`; percentage is 0 when total expense is 0; rounding may make total differ slightly from 100.

### 19. `GET /analytics/trends` — Required

Query: `from=YYYY-MM` and `to=YYYY-MM` (inclusive, max 24 months), optional `metric=income|expenses|net`; defaults to trailing 6 months. Without `metric`, returns `[{month,actualIncome,actualExpenses,net}]`. With `metric=income`, each item contains `month,actualIncome`; `expenses` returns `month,actualExpenses`; `net` returns `month,net`. Missing months are included as zero. `net` is actual income minus actual expenses, not balance.

### 20. `GET /analytics/forecast` — Required

Query `month`; only current or future month. Returns `{month,asOf,currentActualCash,expectedRemainingIncome,predictedRemainingExpenses,predictedMonthEndCash,shortageRisk,method,projectionMethod,predictionSource,modelMethod,fallbackMethod,mlModelStatus,discretionarySpendingForecast,assumptions,dataQuality}`. Month-end cash is a calculated cash-flow projection, not a direct Random Forest prediction. When eligible, the model output is explicitly scoped to a daily discretionary spending forecast; unpaid planned bills are added separately. Otherwise the Node formula is used. `predictionSource` is `machine_learning|formula`, `modelMethod` is `random_forest|null`, `fallbackMethod` identifies the formula when used, and `mlModelStatus` is `available|unavailable|disabled|not_used`. Historical spending estimates form the formula baseline; all unpaid planned fixed bills are included as a minimum when they exceed that estimate, avoiding additive double-counting when history already contains similar bills. Planned income appears only as expected remaining income. `shortageRisk` is `low|moderate|high|insufficient_data`. A forecast never alters cash.

### 21. `GET /analytics/anomalies` — Required

Query: `month`, pagination, optional `severity=low|moderate|high`. Returns owned expense transactions flagged by explainable rules and, when the optional local ML service is available and history passes its gate, an experimental `experimental_isolation_forest` signal. Fields include `transactionId,amount,category,date,severity,reason,evidence,signals,method,modelMethod,feedback`; ML-flagged results may also include `modelScore`. `method` identifies the source of each flag, while `modelMethod` identifies the actual model/fallback assessment. `meta.mlModelStatus` is `available|unavailable|disabled|not_used`. An unavailable service leaves rule results intact. Insufficient history uses the documented median/MAD fallback. Each signal provides human-readable measured evidence and remains a review prompt, not a claim of fraud or impulse spending. The models are synthetic-trained and not validated on real-world data. Feedback is user-scoped and is not used for training.

### 22. `GET /expenses/upcoming` — Required

Query: `from`/`to` date range (default today through 30 days; max 90 days), optional `essentialOnly` boolean, pagination. Returns planned fixed-expense occurrences from profile: `[{sourcePlanId,name,category,amount,dueDate,isEssential,status:"planned"}]`. These are not actual expenses and are excluded from transaction totals; a matching transaction does not automatically mark one paid without explicit matching logic. No profile yields an empty list.

## Virtual micro-savings (10)

Savings entries are an append-only virtual earmark ledger. `allocation` increases reserved savings; `release` decreases it. Amounts are positive per entry, and net reserved savings cannot be negative. They do not move cash. Goal progress is the sum of net entries linked to the goal; deleting a goal with nonzero net balance returns `409 GOAL_HAS_BALANCE` until the user releases or reassigns it. Rules configure virtual suggestions/allocations, not bank transfers. Manual allocations are initiated explicitly by the client. Round-up allocation amounts must equal the difference from the linked expense to the next configured step; expenses dated today through seven days earlier are eligible, and a transaction can receive at most one round-up. Recent CSV rows are processed too. Automated allocations from round-ups, low-spend streaks, and surplus recommendations share the configured daily savings limit. Low-spend rewards are accepted only when the preceding `streakDays` complete local days each spent at most 50% of the average daily expense in the 30 days before that streak, with at least seven expense records in that baseline. This is a transparent project heuristic, not a model.

### 23. `GET /savings` — Required

No query beyond pagination not applicable. Returns `{reservedSavings,availableCash,goalsCount,monthlyAllocated,monthlyReleased}`. Reserved savings is all-time net ledger balance; monthly values are entries in current month. If actual cash is unknown, `availableCash:null`.

### 24. `GET /savings/goals` — Required

Pagination; returns goals `{id,name,targetAmount,savedAmount,remainingAmount,deadline,status}`. Status `active|completed|archived`; saved amount is ledger net for that goal, not cash held separately.

### 25. `POST /savings/goals` — Required

Body `{ "name":"Laptop", "targetAmount":50000, "deadline":"2027-06-01" }`; deadline optional and not before today; target >0. Response `201`, goal with `savedAmount:0`.

### 26. `PATCH /savings/goals/:id` — Required

Body non-empty subset `name,targetAmount,deadline,status`; cannot set computed saved amount. Target may not be below current saved amount unless status becomes `archived`; completed status requires saved ≥ target. Returns updated goal.

### 27. `DELETE /savings/goals/:id` — Required

No body. Only permitted when net saved amount is zero; otherwise `409 GOAL_HAS_BALANCE`. Deletes goal, never ledger history.

### 28. `GET /savings/rules` — Required

Returns configured rules or defaults, including `weeklyContributionEnabled:false` and `weeklyContributionAmount:100`. `roundUpTo` allowed rupee steps `1|5|10|50|100`; `streakDays` 2–30; daily limit ≥0. Weekly amount must be positive when weekly contributions are enabled.

### 29. `PUT /savings/rules` — Required

Body includes the existing round-up, streak, and daily-limit fields; `weeklyContributionEnabled` and `weeklyContributionAmount` are optional for older clients. The weekly rule uses the configured automation goal, requires a positive amount when enabled, and is attempted once per user-local Monday–Sunday week. Response includes saved rules. Enabling a rule does not retroactively allocate earlier weeks.

### 30. `POST /savings/allocations` — Required

Body `{ "goalId":"665000000000000000000020", "amount":50, "source":"manual", "transactionId":null }`. `source` is `round_up|low_spend_streak|weekly_contribution|manual|surplus_recommendation`; `transactionId` is required for `round_up` and must be absent or `null` for other sources. Round-up amount is verified from the linked owned expense and configured step. `idempotencyKey` is required for `low_spend_streak`, `weekly_contribution`, and `surplus_recommendation`; round-ups are unique by transaction ID. Weekly entries must match the configured amount and current local-week key. Creates a positive `allocation` ledger entry, checks actual cash minus existing reservations can cover the new earmark (`409 INSUFFICIENT_AVAILABLE_CASH` if known and insufficient), enforces active goal/target and the shared daily limit for automated sources, then returns `201` with `{entry,reservedSavings,goal}`. This is virtual: it does not debit a bank account or create an expense.

### 31. `GET /savings/entries` — Required

Query pagination plus optional `goalId,kind=allocation|release,source,from,to`. Returns newest first: `{id,goalId,kind,amount,source,transactionId,createdAt,note}`.

### 32. `GET /savings/entries/:id` — Required

Valid ObjectId; returns owned entry and goal reference, else `404`.

### 33. `POST /savings/releases` — Required

Append a release to a goal’s virtual savings balance. Body: `{goalId,amount,note?,idempotencyKey?}`. The positive amount cannot exceed the goal’s current saved balance; otherwise returns `409 INSUFFICIENT_SAVINGS_BALANCE`. Returns the new ledger entry, goal balance, and total reserved savings. A completed goal becomes active again if a release takes it below target. Releases reduce earmarked savings and increase available cash; they do not create a bank transfer or income transaction. Reusing an idempotency key returns `409 DUPLICATE_SAVINGS_ENTRY`.

## Investment simulator (5)

### 34. `GET /investment-options` — Required

Returns the authenticated user-facing, server-maintained catalog for `index_fund`, `liquid_fund`, and `digital_gold`. Each item includes `id,label,annualReturnScenarios,riskLevel,description,disclaimer`. Rates are percentages and are explicitly illustrative assumptions; they are not live prices, fund quotes, or personalized product recommendations. `monthly` is a contribution cadence, not an asset class.

### 35. `POST /investment-simulations` — Required

Body `{ "monthlyAmount":500, "durationMonths":12, "optionId":"index_fund", "scenario":"moderate", "contributionTiming":"beginning" }`. Amount >0; duration 1–600; scenario `conservative|moderate|optimistic`; timing `beginning|end` (defaults to `end`). Annual return is selected from the server catalog, never from a client-supplied rate. Uses effective monthly rate `(1+annualRate)^(1/12)-1` and annuity FV; beginning contributions multiply by `(1+i)`. Results round to the nearest paise and reject values outside the safe money range. Stores frozen assumptions and results as a historical simulation only. Response `201` includes `{id,optionId,scenario,contributionTiming,monthlyAmount,durationMonths,annualReturnAssumption,investedAmount,estimatedValue,estimatedGain,riskLevel,formulaVersion,createdAt,disclaimer}` and may include `liquidityWarning` when known actual cash minus virtual savings reservations and planned essential expenses over the next 30 days is below the proposed monthly contribution. The warning is informational; the simulation remains available and does not mutate cash, transactions, savings, or holdings.

### 36. `GET /investment-simulations` — Required

Pagination; optional inclusive local-calendar `from,to` dates and `optionId`. Returns only the authenticated user’s saved simulations newest first, including the frozen assumptions and summary values.

### 37. `GET /investment-simulations/:id` — Required

Valid ObjectId; returns owned simulation including frozen assumptions and disclaimer.

### 38. `DELETE /investment-simulations/:id` — Required

Deletes only the saved educational record. It does not sell, redeem, or change holdings because no real investments exist. Returns `{ "success":true,"data":{"deleted":true} }`.

## Financial health, liquidity, alerts (5)

### 39. `GET /financial-health` — Required

Query optional `month=YYYY-MM` (defaults to the user's current local month). Returns `{month,asOf,score,rating,components,availableWeight,missingComponents,recommendations,methodology}`. Components use v1 weights: budget adherence 25%, savings consistency 25%, expense stability 20%, emergency liquidity 20%, and latest-simulation affordability 10%. Budget score is 100% through 80% used, falls linearly to 0% at 120%; savings consistency is average target attainment over three months; expense stability is `max(0,100 - coefficientOfVariation×100)` across months with recorded expenses, comparing average daily expense rates so a partial current month is not compared as a full month; emergency liquidity scales a 30-day runway to 100; investment affordability is 100 when the latest simulated monthly contribution fits current available-to-spend, otherwise 0. Budget, savings, and stability components use the selected month; emergency liquidity and latest-simulation affordability are current as of `asOf`. Unavailable components are omitted and remaining weights renormalized. No available components yields `score:null` and `rating:"insufficient_data"`. This transparent heuristic is not a validated financial standard or investment advice.

### 40. `GET /risk/liquidity` — Required

Query optional `proposedMonthlyInvestment` rupees ≥0 and `horizonDays` 1–90 (default 30). Returns `{asOf,horizonDays,actualCash,reservedSavings,upcomingPlannedBills,upcomingEssentialExpenses,availableToSpend,essentialsToKeepLiquid,maxSafeMonthlyInvestment,requiredLiquidityReserve,riskReserveMonths,riskAssessment,proposedMonthlyInvestment,affordable,recommendation,grossRunwayDays,runwayDays,averageDailySpend,reasons,dataQuality}`. `availableToSpend=max(0,actualCash-reservedSavings-upcomingPlannedBills)`; `upcomingEssentialExpenses` is the essential subset. The assessed tier keeps a one-, two-, or three-month essential-expense reserve (growth-oriented, balanced, or conservative); `maxSafeMonthlyInvestment` is available-to-spend minus the larger of that reserve or upcoming essential bills. `recommendation` is `proceed|reduce|defer`. `grossRunwayDays` uses cash after savings reservations; `runwayDays` is post-obligation runway and uses `availableToSpend`, so it reserves all upcoming planned bills. Liquidity warnings and investment-affordability decisions use post-obligation runway. With no proposal, `affordable:null`; with no known actual cash, cash-dependent values are `null`. Profile income plans never increase actual cash. This is an informational guardrail.

### 41. `GET /alerts` — Required

Query pagination plus optional `unread=true|false,type,severity`. Returns owned, non-dismissed alerts `{id,type,severity,title,message,readAt,createdAt,sourceRef}`. Each list request idempotently refreshes derived alerts from current budget thresholds (≥80%), rule and optional local ML unusual-spend signals, forecast shortage risk, essential expenses due within seven days, and runway under seven days. Generated records use stable deduplication keys; this read-through refresh can create/update alert records. Messages are plain text and must not be rendered as untrusted HTML.

### 42. `PATCH /alerts/:id/read` — Required

No body. Sets `readAt` once and returns the updated owned alert. Repeating the request preserves the original read timestamp.

### 43. `DELETE /alerts/:id` — Required

No body; soft-dismisses an owned alert, returns `{ "success":true,"data":{"deleted":true} }`. Dismissed alerts are excluded from lists and are not recreated by the derived-alert refresh.

## What-if and emergency behavior (1 operation)

### 44. `POST /what-if` — Required

Non-mutating. Body `{ "scenario":"extra_expense", "amount":1000, "durationMonths":1 }`. Scenarios: `extra_expense|income_reduction|allowance_delay|savings_increase`; amount is positive rupees per month; `durationMonths` is 1–12 (default 1); `allowance_delay` may include `delayDays` 1–90 (default 30). Emergency mode may also supply non-negative `actualCash` and `upcomingEssentialExpenses` to override the baseline liquidity values; these overrides do not change account data. They recalculate available-to-spend and runway, while only an `actualCash` override adjusts the forecast baseline because 30-day essential expenses may fall after month-end. For allowance delay, actual cash and current available-to-spend remain unchanged because unreceived planned income was never counted as cash; predicted month-end cash decreases only if the delay crosses month-end. Returns `{baseline:{actualCash,predictedMonthEndCash,availableToSpend,upcomingEssentialExpenses,upcomingPlannedBills},scenario:{type,amount,durationMonths,actualCash?,upcomingEssentialExpenses?,delayDays?},projected:{actualCashEquivalent,predictedMonthEndCash,availableToSpend,goalImpact,liquidityWarning,estimatedRunwayDays},emergencyActions,recommendations,assumptions}`. Emergency actions include essential expenses to protect, whether suggested contributions should pause, optional fixed expenses to review, and estimated days remaining. Extra expense and income reduction model a recurring monthly shock over the duration; allowance delay models one postponed allowance; savings increase models virtual earmarking, not a cash outflow. Only the current-month occurrence adjusts predicted current month-end cash. Unknown actual cash remains `null` unless supplied as a hypothetical override. Does not persist a transaction, savings entry, investment, or alert.

Emergency mode is a **client-visible state derived from liquidity risk**, not a separate financial ledger or permanent server switch in this 56-operation v1 contract. The UI can enter or exit the reminder locally; `POST /what-if` previews all four supported scenarios and the associated emergency actions. Recommendations may include pausing future virtual allocations and prioritizing essentials. They never delete savings, pause an actual investment, or move money.

## Validation examples and implementation notes

- `GET /transactions?limit=500` → `422 VALIDATION_ERROR` because maximum limit is 100.
- `POST /transactions` with `amount:0`, more than 2 fractional digits, invalid type, unknown field, or future date beyond allowed range → `422` with field details.
- Cross-user resource IDs return `404 NOT_FOUND`.
- Duplicate budget or email → `409`; an exact CSV retry returns the previous outcomes, with previously imported rows reflected as duplicates in the retry response.
- Aggregations must match `userId` before grouping and apply timezone/month boundaries consistently.
- Never convert rupees to paise using binary floating point: parse decimal strings or use a decimal-safe conversion, round only at the input boundary, persist safe integer paise, and format paise as rupees at serialization.
- CSV import uses a content/mapping/date-format idempotency key for exact retries; separate source rows remain distinct even when date, amount, type, and description match. Rows report imported, duplicate, and failed outcomes.
- Use database transactions for multi-document mutations where MongoDB deployment supports them; otherwise use idempotent ledger patterns and compensating writes.



## Additional implemented operations (45–56)

These routes are included in the 56-operation count above. They use the same authentication, ownership, validation, and response-envelope rules as the other endpoints.

### 45. `POST /transactions/category-suggestion` — Required

Body `{ "description": "Zomato order" }`. Returns a merchant-keyword suggestion `{category, confidence, reason}` or a null category when ambiguous. This is a transparent rule-based suggestion, not a trained model; the user chooses or edits the category.

### 46. `POST /transactions/import/preview` — Required

Multipart `file` plus optional `mapping` and `dateFormat`, using the same limits and column rules as CSV import. Returns row numbers, descriptions, suggested categories, confidence, and reasons. An ambiguous date-format warning is returned with `dateFormatAmbiguous:true`; an explicit format must be chosen before importing. Preview does not save transactions. The Smart Import Wizard confirms through `POST /transactions/import/confirm`; the server rechecks references and matching date/amount/description candidates, and calculates duplicate counts itself. Scanned-PDF OCR processes at most the first 20 pages; the response and import review identify the page count processed and the page limit.

### 47. `GET /analytics/spending-intent` — Required

Returns counts and totals for the authenticated user's self-reported `planned` and `impulse` expense labels over the selected month. Missing labels are not inferred. These labels are not model inputs for the anomaly detector and do not establish that a purchase was objectively impulsive.

### 48. `PATCH /expenses/occurrences/:id` — Required

Body `{ "status":"paid", "transactionId":"665000000000000000000020" }` or `{ "status":"planned" }`. Marks only the selected user's monthly fixed-bill occurrence as paid/planned and may link an owned expense transaction. A later month's occurrence is separate; paying one occurrence does not mark future months paid. This does not create a transaction.

### 49. `POST /savings/streak-check` — Required

Empty body. Checks today's low-spend streak for the configured goal and local timezone. The date-scoped idempotency key and saved last-evaluated local date prevent duplicate same-day evaluations/allocations. A qualifying reward is a virtual allocation subject to the daily cap, goal target, and available-cash checks. The server checks enabled low-spend rules and weekly contributions at startup and hourly; weekly entries use a stable local-week idempotency key and retry later in the week when affordability checks fail.

### 50. `GET /investment-holdings` — Required

Paged list of user-entered holdings with `label`, `assetType`, `currentValue`, and optional note. Values are manually maintained, not market prices. The response includes an exposure summary and a risk-profile-based volatile-asset threshold.

### 51. `POST /investment-holdings` — Required

Body `{ "label":"Index fund", "assetType":"equity", "currentValue":1000, "note":"optional" }`. Creates a user-entered holding record. It does not place an order or change cash.

### 52. `PATCH /investment-holdings/:id` — Required

Accepts a non-empty subset of the holding creation fields to update a user's record. Unowned IDs return `404`.

### 53. `DELETE /investment-holdings/:id` — Required

Deletes the selected user's holding record only. No sale or redemption is placed.

### 54. `GET /analytics/impulse` — Required

Query optional `month=YYYY-MM`. Returns `{month,items,total,discretionarySpend,discretionarySharePercent,evaluation,method,syntheticModelNotice}`. Each flagged item includes `transactionId,description,amount,category,date,triggers[],impulseScore,spendingIntent`. Rule triggers include category bursts, amount ≥2.5× category average, a previously exhausted category budget, three delivery/quick-commerce orders in one week, weekend/late-night creation time, and an optional Isolation Forest signal. `evaluation.precision` compares flagged transactions carrying a user-entered planned/impulse label; it is `null` until any flagged rows are labeled. This is a review signal, not proof of intent.

### 55. `POST /investment-simulations/compare` — Required

Body `{"monthlyAmount":500,"durationMonths":12,"contributionTiming":"end"}`. Returns nine `projections`: three options × conservative/moderate/optimistic scenarios. Each includes the selected projection plus `worstCaseValue`, `worstCaseGain`, a plain-language formula explanation, SIP option label and volatility exposure. The top-level response includes `recommendation`, `maxSafeMonthlyInvestment`, and `exposureByOption`. It creates no saved simulation, holding, transaction or investment order.

### 56. `PATCH /analytics/anomalies/:transactionId/feedback` — Required

Body `{"feedback":"useful"}` or `{"feedback":"incorrect"}`. Stores the authenticated user's response on their expense transaction and returns `{transactionId,feedback}`. Only `useful|incorrect` are accepted; unowned or non-expense transaction IDs return `404`. Feedback is for review and is not included in model training.
