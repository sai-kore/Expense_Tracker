# Frontend Integration Guide

This guide is the implementation handoff for the SmartFin/ExpenseTracker frontend. The backend is a JSON REST API mounted at `/api/v1`; see [API.md](./API.md) for every request schema, response shape, validation rule, and error code.

## 1. Environment and browser requests

Configure the frontend base URL, for example:

```env
VITE_API_BASE_URL=http://localhost:5000/api/v1
```

For Next.js, expose the same value with a public variable such as `NEXT_PUBLIC_API_BASE_URL`. Do not hard-code the deployed backend URL in components.

Every request must include cookies:

```js
const response = await fetch(`${API_BASE_URL}/auth/me`, {
  credentials: 'include',
});
```

Use `credentials: 'include'` for reads and writes. JSON requests should set `Content-Type: application/json`; CSV uploads must use `FormData` and let the browser set the multipart boundary. Do not send a bearer token and do not store the JWT in local storage or session storage. The backend CORS allowlist must contain the exact frontend origin. Same-site deployments use `COOKIE_SAME_SITE=lax`; cross-site deployments require HTTPS and `COOKIE_SAME_SITE=none`, and may still be limited by browser third-party-cookie controls.

For unsafe browser requests, the backend checks the `Origin` or `Referer` against the allowlist. It does not currently issue a synchronizer CSRF token. Keep browser requests same-site where possible and do not suppress Origin/Referer headers.

## 2. Response and error handling

Success:

```json
{ "success": true, "data": {}, "pagination": { "page": 1, "limit": 20, "total": 0, "totalPages": 0 } }
```

`pagination` appears on paginated lists. Some analytics endpoints also return `meta` or `dataQuality` fields. Errors use:

```json
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "Request validation failed", "details": [{ "field": "body.amount", "message": "..." }] } }
```

Build a shared API client that parses JSON on errors and exposes `error.code`, `error.message`, and optional `error.details`. Useful UI handling:

- `401 UNAUTHENTICATED`: show login and clear in-memory account state.
- `403 FORBIDDEN`: explain that the request origin/action is not allowed.
- `404 PROFILE_NOT_FOUND`: route an authenticated new user to onboarding; other owned-resource `404`s show not found.
- `409 EMAIL_EXISTS`, `BUDGET_EXISTS`, goal/savings conflicts: display the returned message near the relevant form or action.
- `413 FILE_TOO_LARGE`: show the 5 MB CSV limit.
- `422 VALIDATION_ERROR`: map `details[].field` to form errors; field paths may begin with `body.`, `query.`, or `params.`.
- Network/CORS errors have no API error envelope; show a connection message and allow retry.

Do not assume every successful response has the same `data` type. Read the endpoint-specific response contract.

## 3. Money, dates, and pagination

- Currency is INR. Send and display amounts in rupees (up to two decimal places); the server stores paise internally. Do not multiply API amounts by 100 in the UI.
- Use `YYYY-MM-DD` for date-only input and `YYYY-MM` for month filters. Use the profile timezone for calendar grouping; default is `Asia/Kolkata`.
- Planned allowance/stipend/other income is not actual cash until the user records an income transaction.
- If a cash field is `null`, show “Set opening balance” or “Insufficient data”; never render null as ₹0.
- Paged endpoints use `page` and `limit` (default 20, max 100) and return `{page,limit,total,totalPages}`. Preserve filters when moving between pages.
- Category values are strings; normalize display labels in the frontend, but send the values required by the API schema.

## 4. Recommended user flows

### New account and onboarding

1. `POST /auth/register` or `POST /auth/login`; the session cookie is set automatically.
2. Read `profileComplete` from the response or call `GET /auth/me` after reload.
3. Call `GET /profile`; `404 PROFILE_NOT_FOUND` means show onboarding.
4. Submit onboarding with `PUT /profile`, including planned income, opening balance/date if known, timezone, risk tolerance, savings target, and fixed expenses.
5. Do not create fake income transactions from profile allowance fields.

### Dashboard

Start with `GET /analytics/summary`. Add `GET /analytics/spending-breakdown`, `GET /analytics/trends`, `GET /analytics/forecast`, `GET /risk/liquidity`, and `GET /financial-health` for charts/cards. Treat forecast, health, and risk as estimates with returned assumptions/data-quality indicators. Forecast expenses use historical spending with upcoming essential fixed expenses as a minimum; do not present estimates as guaranteed balances.

### Transactions and budgets

Use `POST /transactions` for manual income/expenses, `GET /transactions` for history and filters, and `PATCH`/`DELETE` for edits. Create budgets with `POST /budgets`; read actual-vs-limit values from `GET /budgets`. CSV import supports a multipart preview and confirm flow with optional `mapping`/`dateFormat`. The preview suggests merchant-keyword categories; let the user review or correct them before import. It requires one amount and one type column; separate Debit/Credit bank columns need preprocessing. Supported dates are listed in [API.md](./API.md). Genuine same-day duplicate rows remain separate, while an exact same-file retry is idempotent.

### Savings

Use `GET /savings` for overview, `/savings/goals` for goal management, `/savings/rules` for settings, and `/savings/entries` for ledger history. `POST /savings/allocations` adds a virtual earmark; `POST /savings/releases` releases an amount from a goal. Neither operation moves bank money. Show conflicts such as insufficient available cash, target exceeded, or insufficient goal balance. The server may mark a goal completed when fully funded and reactivate it if a release takes it below target.

### Simulations and alerts

Use `/investment-options` to render server-defined educational assumptions, then `/investment-simulations` to calculate/save scenarios. These do not create holdings or orders. `/investment-holdings` stores user-entered values solely for a simple volatile-exposure guardrail; it is not linked to a broker or live prices. Use `/alerts` for derived alerts; `PATCH /alerts/:id/read` marks read and `DELETE /alerts/:id` dismisses. `POST /what-if` is non-mutating and returns emergency actions plus assumptions; it does not create transactions or pause actual investments.

## 5. Suggested screen and route plan

- Public: sign in, register.
- Onboarding: student income plan, opening cash (optional but recommended for cash features), fixed expenses, savings target, timezone/risk tolerance.
- Authenticated app: dashboard, transactions/import, budgets, savings goals/ledger, investment simulator, alerts, profile/settings.
- Emergency presentation: the client offers a session-local emergency banner and a non-mutating `/what-if` simulator. The banner is a reminder only; it does not persist across reloads or block savings API calls. The simulator can recommend pausing future suggested contributions, but it cannot pause a real investment.

Use an account-loading state while checking `/auth/me`. On logout, call `POST /auth/logout` and clear client-side state; backend revokes all issued sessions for that account.

## 6. Current backend boundaries

- Manual entries require a category, with a merchant-hint and Naive Bayes suggestion trained on synthetic examples. CSV preview uses the same suggestions; require user review because this model has not been validated on real spending data.
- An optional loopback FastAPI/scikit-learn service serves experimental anomaly and current-month discretionary-spend forecasts. It uses reproducible synthetic training data, falls back to Node rules/formulas when unavailable or history is short, and has no real-user validation.
- Anomaly detection flags unusual spending; it does not infer impulse intent or fraud. Planned/impulse labels are self-reported by users.
- Investment values are fixed educational assumptions; manually entered holdings support an exposure warning only. There are no live rates, broker connections, SIP orders, or actual investment execution.
- Emergency mode is a session-local client reminder; it does not change server state or automatically block allocations.
- The existing React/Vite client has a centralized API wrapper but no component library or formal design system. Keep new API calls in that wrapper.

## 7. Product/design decisions the backend cannot provide

Confirm these with the project owner before polishing the UI:

- Displayed product name: `SmartFin`, `ExpenseTracker`, or both; provide logo/brand assets if available.
- Visual direction: color palette, typography, icon set, and whether an existing component library/design system is required.
- Device priority and supported browsers; a responsive, mobile-first layout is a sensible default for student use.
- Languages. Current data and examples use INR and default to `Asia/Kolkata`; the API does not provide translation strings or localized display formatting.
- Navigation and demo priorities: which dashboard cards/charts and feature screens must be visible for the hackathon presentation.
- Onboarding policy: opening balance is optional in the API but required for meaningful actual-cash, runway, and affordability results.
- Whether users may edit/delete transactions after CSV import, and how the UI should show duplicate/failed row results.
- No roles, bank linking, real investment execution, or administrator console are provided by this backend.

## 8. Before frontend release

- Set production `FRONTEND_ORIGINS`, backend URL, secure cookie mode, and `TRUST_PROXY` if deployed behind a trusted proxy.
- Confirm the deployed browser can log in, reload and remain authenticated, perform a write with Origin/Referer, and log out.
- Show loading, empty, validation, conflict, network, and missing-opening-balance states.
- Keep simulation/forecast labels and disclaimers visible; do not call heuristics AI or personalized investment advice.
