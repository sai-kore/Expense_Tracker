# SmartFin database design

**Database:** MongoDB Atlas · **ODM:** Mongoose · **Currency:** INR · **Storage unit:** integer paise (`Number` only while within JavaScript safe-integer range; validate `Number.isSafeInteger`).

This schema supports the 44-operation v1 contract in [API.md](./API.md). Every user-owned document has `userId` and all application queries must scope by the authenticated user's ID. MongoDB `_id` values are ObjectIds; API responses expose them as string `id`. Mongoose timestamps are enabled unless stated otherwise. Use schema validation and Zod request validation; database constraints are the final integrity layer.

## Shared conventions

### Money, dates, and identities

- Persist money as non-negative integer paise. Fields that can represent a signed net/result (such as budget `remainingPaise`, simulation `estimatedGainPaise`, and opening cash) are signed safe integers. A user-entered amount must be >0 unless the field is explicitly a target/limit that permits zero. Enforce safe integer bounds. Convert rupees to paise with decimal-safe parsing; do not use unchecked binary floating-point multiplication.
- API serialization converts paise to a rupee JSON number with two decimal places at most. Amounts are not BSON Decimal128 in v1; if values may exceed `Number.MAX_SAFE_INTEGER` paise, migrate all monetary fields consistently to Decimal128 or integer strings before launch.
- Use BSON `Date` UTC instants for recorded event timestamps and transaction `date`. `Profile.openingBalanceAsOf` and date-only deadlines are UTC-normalized calendar dates (midnight UTC); budget `month` is canonical `YYYY-MM`. Interpret transaction/month boundaries in the profile's IANA timezone, default `Asia/Kolkata`, never the database host timezone.
- `userId` is immutable after creation. Do not accept it from public request bodies. Use ObjectId references and verify ownership at every service boundary.
- Strings are trimmed, length-capped, and enums validated. Use `strict: "throw"` for schemas to reject unknown persisted fields. Password hashes and session secrets never appear in JSON.

### Canonical money meanings

`Profile.monthlyAllowancePaise`, `monthlyStipendPaise`, `monthlyOtherIncomePaise`, fixed expense plans and `savingsTargetPaise` are expectations/plans only. They never affect actual cash. Actual cash is the opening balance plus posted income transactions minus posted expense transactions dated on or after the opening-balance date. A virtual savings `allocation` is an earmark and does **not** remove cash or add a transaction; `release` reduces the earmark and does not add cash. `reservedSavingsPaise` is derived from the net savings ledger. Available cash is `max(0, actualCash - reservedSavings)`; available-to-spend further subtracts upcoming essential planned expenses for a defined horizon. A forecast is computed from transactions plus clearly identified assumptions and never posts financial records. Investment simulation records are scenarios, never holdings or actual investment transactions.

## Collections

### 1. `users` (`User`)

One authentication identity per account.

| Field | Mongoose type | Required/default | Rules |
|---|---|---|---|
|`_id`|ObjectId|generated|required|
|`name`|String|required|trimmed, 1–80 chars|
|`email`|String|required|trimmed, lowercase, normalized, valid email, max 254 chars|
|`passwordHash`|String|required|bcrypt hash only; never return/select by default|
|`authVersion`|Number|`0`|safe non-negative integer; increment to revoke existing JWTs|
|`lastLoginAt`|Date|unset|UTC instant|
|`createdAt`,`updatedAt`|Date|timestamps|UTC|

Indexes: unique `{email:1}`. Do not soft-delete user email into a reusable identity without an explicit account deletion policy. Login error does not disclose whether email exists.

### 2. `profiles` (`Profile`)

One profile per user; financial plan and initial actual cash baseline.

| Field | Type | Required/default | Rules |
|---|---|---|---|
|`_id`|ObjectId|generated|required|
|`userId`|ObjectId → User|required|immutable|
|`monthlyAllowancePaise`|Number|`0`|safe integer ≥0; planned income|
|`monthlyStipendPaise`|Number|`0`|safe integer ≥0; planned income|
|`monthlyOtherIncomePaise`|Number|`0`|safe integer ≥0; planned income|
|`openingBalancePaise`|Number|unset|safe integer ≥0; actual cash baseline only when present|
|`openingBalanceAsOf`|Date|unset|required if opening balance set; calendar-day boundary|
|`fixedExpenses`|Array of subdocuments|`[]`|max 50; fields below|
|`fixedExpenses._id`|ObjectId|generated|referenced by upcoming expense `sourcePlanId`|
|`fixedExpenses.name`|String|required|trimmed 1–80 chars|
|`fixedExpenses.amountPaise`|Number|required|safe integer >0|
|`fixedExpenses.category`|String|required|trimmed 1–40 chars|
|`fixedExpenses.dueDay`|Number|required|integer 1–31; if month lacks that day, occurrence is last calendar day|
|`fixedExpenses.isEssential`|Boolean|`true`|planned need classification|
|`savingsTargetPaise`|Number|`0`|safe integer ≥0; plan only, not reserved balance|
|`riskTolerance`|String|`low`|`low|moderate|high`|
|`timezone`|String|`Asia/Kolkata`|valid IANA timezone|
|`currency`|String|`INR`|v1 only|
|`createdAt`,`updatedAt`|Date|timestamps|UTC|

Indexes: unique `{userId:1}`. Updating profile replaces plan values but must not synthesize transactions, reservations, or paid expense records. If `openingBalancePaise` is set, `openingBalanceAsOf` is required. Updating the opening balance baseline after transactions exist requires explicit administrative/reconciliation behavior; ordinary profile updates should reject baseline edits with `409 OPENING_BALANCE_LOCKED` or require a separate audited migration flow.

### 3. `transactions` (`Transaction`)

Posted actual income/expense entries, manual or imported.

| Field | Type | Required/default | Rules |
|---|---|---|---|
|`_id`|ObjectId|generated|required|
|`userId`|ObjectId → User|required|immutable|
|`description`|String|required|trimmed 1–160 chars|
|`amountPaise`|Number|required|safe integer >0; unsigned magnitude|
|`type`|String|required|`income|expense`|
|`category`|String|required|trimmed 1–40 chars; labels are case-normalized by service for comparisons|
|`date`|Date|required|transaction event instant (date-only inputs resolve to user's local day boundary)|
|`notes`|String|`""`|max 500 chars|
|`source`|String|`manual`|`manual|csv`|
|`importId`|ObjectId → ImportBatch|unset|required iff source is csv|
|`fingerprint`|String|unset|SHA-256 of canonical fields plus import batch and row identity; required for imported records|
|`createdAt`,`updatedAt`|Date|timestamps|UTC|

Indexes: `{userId:1,date:-1,_id:-1}` for history; `{userId:1,type:1,date:-1}`; `{userId:1,category:1,date:-1}`; unique partial `{userId:1,fingerprint:1}` where fingerprint exists. Transaction date filters are converted using user's timezone. Updating/deleting a transaction with dependent round-up entries must reverse/recompute the dependent ledger atomically or reject the operation; no stale ledger balances.

### 4. `importBatches` (`ImportBatch`)

Audit/result metadata for CSV ingestion; raw file is not retained.

| Field | Type | Required/default | Rules |
|---|---|---|---|
|`_id`|ObjectId|generated|required|
|`userId`|ObjectId → User|required|immutable|
|`originalFilename`|String|required|basename only, max 255; do not trust path|
|`contentSha256`|String|required|64 hex characters; raw file digest for audit/debug metadata|
|`importKey`|String|unset on legacy records|SHA-256 over file digest, resolved column mapping, and date format; exact re-imports return prior row outcomes|
|`status`|String|`processing`|`processing|completed|partial|failed`|
|`rowCount`|Number|`0`|safe integer 0–10,000|
|`importedCount`|Number|`0`|safe integer ≥0|
|`duplicateCount`|Number|`0`|safe integer ≥0|
|`failedCount`|Number|`0`|safe integer ≥0|
|`rowErrors`|Array|`[]`|bounded to first 500; `{row:Number,field:String,message:String}`; no raw sensitive row payload|
|`createdAt`,`updatedAt`|Date|timestamps|UTC|

Indexes: `{userId:1,createdAt:-1}`. Invariant `rowCount = importedCount + duplicateCount + failedCount` for completed/partial batches. Partial unique index `{userId:1,importKey:1}` prevents exact file/mapping/date-format retries from reposting. Imported transaction fingerprints include the batch and source row ordinal so identical-looking purchases remain distinct. Legacy batches may not have an import key.

### 5. `budgets` (`Budget`)

Monthly category spending caps. Actual spend is computed from expense transactions, not stored as an independently mutable total.

| Field | Type | Required/default | Rules |
|---|---|---|---|
|`_id`|ObjectId|generated|required|
|`userId`|ObjectId → User|required|immutable|
|`category`|String|required|trimmed/canonical 1–40 chars|
|`limitPaise`|Number|required|safe integer >0|
|`month`|String|required|`YYYY-MM`, valid calendar month|
|`createdAt`,`updatedAt`|Date|timestamps|UTC|

Indexes: unique `{userId:1,category:1,month:1}`; `{userId:1,month:1}`. Computed values: `actualSpendPaise = sum(expense transaction amounts in category and month)`, `remainingPaise = limit - actualSpend` (signed), `percentUsed = actualSpend / limit * 100`.

### 6. `savingsGoals` (`SavingsGoal`)

Virtual targets; current saved amount is derived from ledger, never directly edited.

| Field | Type | Required/default | Rules |
|---|---|---|---|
|`_id`|ObjectId|generated|required|
|`userId`|ObjectId → User|required|immutable|
|`name`|String|required|trimmed 1–80 chars|
|`targetAmountPaise`|Number|required|safe integer >0|
|`deadline`|Date|unset|UTC-normalized date-only; if set, valid and not before creation date unless explicitly edited with policy|
|`status`|String|`active`|`active|completed|archived`|
|`createdAt`,`updatedAt`|Date|timestamps|UTC|

Indexes: `{userId:1,status:1,createdAt:-1}`. `savedAmountPaise` is ledger sum of allocations minus releases linked to goal; `remainingAmountPaise=max(0,target-saved)`. A goal cannot be deleted with a positive net balance. `completed` requires saved ≥ target; a target cannot be reduced below saved unless archiving. Goal reference must belong to the same user as every linked ledger row.

### 7. `savingsRules` (`SavingsRule`)

One rule configuration per user. Rules do not move money by themselves; only actual ledger entries change virtual reserved amount.

| Field | Type | Required/default | Rules |
|---|---|---|---|
|`_id`|ObjectId|generated|required|
|`userId`|ObjectId → User|required|immutable|
|`roundUpEnabled`|Boolean|`false`|—|
|`roundUpToPaise`|Number|`1000`|allowed `100,500,1000,5000,10000` (₹1, ₹5, ₹10, ₹50, ₹100)|
|`lowSpendStreakEnabled`|Boolean|`false`|—|
|`streakDays`|Number|`3`|integer 2–30|
|`dailySavingsLimitPaise`|Number|`10000`|safe integer ≥0 (₹100 default); shared daily cap for automated allocation sources|
|`weeklyContributionEnabled`|Boolean|`false`|—|
|`weeklyContributionAmountPaise`|Number|`10000`|safe integer ≥0; must be positive when weekly contributions are enabled|
|`createdAt`,`updatedAt`|Date|timestamps|UTC|

Indexes: unique `{userId:1}`. Turning a rule on/off changes future eligible behavior only. Round-up formula in paise: `(ceil(expensePaise / stepPaise) * stepPaise) - expensePaise`; exact multiples yield zero. Enforce daily limit over local calendar day. Weekly contributions are scheduled once per user-local Monday–Sunday week and keyed by that week's Monday date. Round-up triggered by transaction is idempotent per `(userId,triggerTransactionId,source)`.

### 8. `savingsEntries` (`SavingsEntry`)

Append-only virtual allocation/release journal. Never represents a bank balance, bank transfer, or cash transaction.

| Field | Type | Required/default | Rules |
|---|---|---|---|
|`_id`|ObjectId|generated|required|
|`userId`|ObjectId → User|required|immutable|
|`goalId`|ObjectId → SavingsGoal|required|must be same owner|
|`kind`|String|required|`allocation|release`|
|`amountPaise`|Number|required|safe integer >0, always positive magnitude|
|`source`|String|required|`round_up|low_spend_streak|weekly_contribution|manual|surplus_recommendation|release`|
|`triggerTransactionId`|ObjectId → Transaction|unset|required for `round_up`; same owner|
|`idempotencyKey`|String|unset|recommended for retries; unique per user when present|
|`note`|String|`""`|max 300 chars|
|`createdAt`|Date|now|immutable ledger event time; no updates/deletes in ordinary flow|

Indexes: `{userId:1,createdAt:-1,_id:-1}`; `{userId:1,goalId:1,createdAt:-1}`; unique partial `{userId:1,idempotencyKey:1}`; unique partial `{userId:1,triggerTransactionId:1,source:1}` where trigger transaction exists and source is `round_up`. Net reserved savings is all user's allocation amounts minus release amounts; net per goal is calculated similarly. Invariant: global and per-goal net may never fall below zero. Before allocation, if actual cash is known, require `amount <= max(0,actualCash - currentReservedSavings)`; no bank debit occurs. A release requires enough net balance in its goal and records positive magnitude with `kind:release, source:release`.

### 9. `investmentSimulations` (`InvestmentSimulation`)

Saved educational outputs and frozen assumptions. Not portfolio positions.

| Field | Type | Required/default | Rules |
|---|---|---|---|
|`_id`|ObjectId|generated|required|
|`userId`|ObjectId → User|required|immutable|
|`optionId`|String|required|`index_fund|liquid_fund|digital_gold`|
|`monthlyAmountPaise`|Number|required|safe integer >0|
|`durationMonths`|Number|required|integer 1–600|
|`scenario`|String|required|`conservative|moderate|optimistic`|
|`contributionTiming`|String|`end`|`beginning|end`|
|`annualReturnBps`|Number|required|integer basis points, copied from server catalog at run time; 100 bps = 1%|
|`investedAmountPaise`|Number|required|safe integer >0; monthly amount × months|
|`estimatedValuePaise`|Number|required|safe non-negative integer; rounded to nearest paise for display only|
|`estimatedGainPaise`|Number|required|signed safe integer; estimated value minus contributions|
|`riskLevel`|String|required|`low|moderate|high`|
|`formulaVersion`|String|required|e.g. `monthly-effective-rate-v1`|
|`disclaimer`|String|required|simulation disclaimer text frozen with result|
|`createdAt`,`updatedAt`|Date|timestamps|UTC|

Indexes: `{userId:1,createdAt:-1}`; `{userId:1,optionId:1,createdAt:-1}`. Monthly rate is `(1 + annualRate)^(1/12)-1`; ordinary annuity FV `P*((1+i)^n-1)/i`, beginning contributions multiply by `(1+i)`. If `i=0`, FV is `P*n`. Persist rounded estimates and assumptions; do not write transactions, savings entries, holdings, orders, or cash balance. Removing a simulation deletes only the simulation record.

### 10. `alerts` (`Alert`)

User-visible informational alerts generated from owned financial data.

| Field | Type | Required/default | Rules |
|---|---|---|---|
|`_id`|ObjectId|generated|required|
|`userId`|ObjectId → User|required|immutable|
|`type`|String|required|`budget_threshold|unusual_spend|cash_shortage|upcoming_expense|savings_hint|liquidity_risk`|
|`severity`|String|required|`low|moderate|high`|
|`title`|String|required|trimmed 1–100 chars|
|`message`|String|required|trimmed 1–500 chars; render as text, not HTML|
|`sourceRef`|Object|unset|`{kind, id}` points to owned `Transaction`, `Budget`, `Profile` plan, or computed report; not an authorization substitute|
|`dedupeKey`|String|unset|stable key to avoid duplicate active alerts for same event|
|`readAt`|Date|unset|UTC; null/unset means unread|
|`dismissedAt`|Date|unset|UTC; set to soft-dismiss and suppress from API lists|
|`createdAt`,`updatedAt`|Date|timestamps|UTC|

Indexes: `{userId:1,createdAt:-1}`; `{userId:1,readAt:1,createdAt:-1}`; unique partial `{userId:1,dedupeKey:1}` when key exists. Alerts are scoped by owner. User dismissal is a soft-dismiss so a derived alert is not recreated on the next list refresh. The list operation materializes derived alerts idempotently from current analytics and alert sources. They are advisory signals, not proof of fraud/impulse spending or regulated financial advice.

## Derived values (do not persist as authoritative balances)

| Value | Definition | Source of truth |
|---|---|---|
|`actualCashPaise`|`openingBalancePaise + Σ income - Σ expenses` for transactions on/after `openingBalanceAsOf`|Profile baseline and transactions|
|`reservedSavingsPaise`|`Σ allocation - Σ release` over savings entries|Savings ledger|
|`availableCashPaise`|`max(0, actualCash - reservedSavings)`|Derived; virtual savings remains part of actual cash|
|`availableToSpendPaise`|`max(0, actualCash - reservedSavings - upcoming essential plan amounts in horizon)`|Derived; horizon must be returned/documented|
|`plannedMonthlyIncomePaise`|Profile allowance + stipend + other planned income|Plan only; never actual cash|
|`actualIncomePaise`|Sum posted income transactions in range|Transactions only|
|`predictedMonthEndCashPaise`|current actual cash + expected remaining income − predicted remaining expenses|Forecast calculation, assumptions returned|
|`goalSavedPaise`|net ledger entries for goal|Savings ledger|
|`budgetSpendPaise`|expense transaction sum for category/month|Transactions only|

Do not store both a mutable `cashBalance` and a transaction ledger as competing sources of truth. If performance later requires snapshots, make them rebuildable, timestamped, and explicitly non-authoritative, with a reconciliation job against source records.

## Relationships and lifecycle invariants

```mermaid
erDiagram
  USER ||--o| PROFILE : owns
  USER ||--o{ TRANSACTION : records
  USER ||--o{ IMPORT_BATCH : imports
  IMPORT_BATCH ||--o{ TRANSACTION : creates
  USER ||--o{ BUDGET : sets
  USER ||--o{ SAVINGS_GOAL : defines
  USER ||--o| SAVINGS_RULE : configures
  USER ||--o{ SAVINGS_ENTRY : journals
  SAVINGS_GOAL ||--o{ SAVINGS_ENTRY : tracks
  TRANSACTION o|--o{ SAVINGS_ENTRY : may_trigger
  USER ||--o{ INVESTMENT_SIMULATION : simulates
  USER ||--o{ ALERT : receives
```

MongoDB does not enforce foreign keys. Services must check that each referenced document exists and has the same `userId` before writing. Add MongoDB transactions for multi-document operations when the Atlas deployment supports them; otherwise use idempotency keys and compensating ledger entries. Do not cascade-delete financial history silently.

1. One user has at most one profile and one savings-rule document.
2. Each user's normalized email is unique; each monthly category budget is unique; each savings entry idempotency key is unique per user.
3. Income and expense transactions are signed by `type`, not by negative amounts. Transaction `amountPaise` is always positive.
4. Profile planned income never creates a transaction. Only posted income transactions change actual cash.
5. Virtual savings allocations/releases never create transaction records and never represent actual transferred cash. Net reserved savings cannot be negative or exceed known actual cash at allocation time.
6. A goal's progress is derived from its ledger. No direct mutable `currentAmount` field is stored.
7. Budget spend, analytics totals, cash balances and forecast starting cash are derived from transaction records and the profile baseline; no independently editable aggregate may override them.
8. Upcoming fixed expenses are generated occurrences of profile plans, not transaction documents. A planned occurrence does not count as paid or spent unless separately recorded and explicitly matched.
9. Investment simulation outputs never create a real holding or alter cash/savings. Simulation delete removes only its own record.
10. What-if and emergency-mode UI calculations are transient. In v1 emergency mode is not a persisted server session or financial operation; liquidity facts come from `/risk/liquidity`, forecast and alerts.
11. Every query, aggregate, update, delete and lookup by ID includes `userId`; cross-user references are rejected. Return `404` for absent and unowned IDs alike.
12. Deleting a transaction with a dependent round-up either reverses dependent ledger entries atomically or is rejected. Ledger entries are append-only; corrections use an offsetting release/allocation, not in-place editing.

## Index checklist

| Collection | Indexes |
|---|---|
|`users`|unique `{email:1}`|
|`profiles`|unique `{userId:1}`|
|`transactions`|`{userId:1,date:-1,_id:-1}`, `{userId:1,type:1,date:-1}`, `{userId:1,category:1,date:-1}`, unique partial `{userId:1,fingerprint:1}`|
|`importBatches`|`{userId:1,createdAt:-1}`|
|`budgets`|unique `{userId:1,category:1,month:1}`, `{userId:1,month:1}`|
|`savingsGoals`|`{userId:1,status:1,createdAt:-1}`|
|`savingsRules`|unique `{userId:1}`|
|`savingsEntries`|`{userId:1,createdAt:-1,_id:-1}`, `{userId:1,goalId:1,createdAt:-1}`, unique partial `{userId:1,idempotencyKey:1}`, unique partial `{userId:1,triggerTransactionId:1,source:1}`|
|`investmentSimulations`|`{userId:1,createdAt:-1}`, `{userId:1,optionId:1,createdAt:-1}`|
|`alerts`|`{userId:1,createdAt:-1}`, `{userId:1,readAt:1,createdAt:-1}`, unique partial `{userId:1,dedupeKey:1}`|

Review index selectivity against real query patterns before adding compound indexes. Avoid TTL indexes on financial ledger records; retention/deletion must follow explicit product policy.

