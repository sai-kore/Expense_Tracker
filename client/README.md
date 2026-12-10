# Smart FinTech frontend

## Run locally

1. Install Node.js 20 or newer.
2. From this directory, run `npm install`.
3. Copy `.env.example` to `.env` and set `VITE_API_BASE_URL` to the Express API URL (default shown: `http://localhost:5000/api/v1`).
4. Start the API and make sure its `FRONTEND_ORIGINS` includes the exact Vite origin, normally `http://localhost:5173`.
5. Run `npm run dev` and open the URL Vite prints.

Run `npm run build` for the production bundle and `npm run preview` to serve that bundle locally.

## Interactive synthetic workspace

Use the demo login to explore the student workspace without MongoDB or a running API:

- Email: `demo@smartfintech.app`
- Password: `student123`

The demo includes synthetic transactions, budgets, savings goals, profile settings, and investment estimates. Changes are stored in this browser only and do not call the backend or affect real accounts. Open **Settings → Reset demo data** to restore the original sample workspace.

The app uses the backend's HttpOnly cookie session and sends requests with `credentials: include`. The Smart Tools screen connects rule/model category suggestions trained on synthetic examples, reviewed CSV import, user-reported purchase intent, monthly bill status, daily low-spend checks, and manually entered investment holdings to the existing API. Password recovery and OTP verification are shown as unavailable because the supplied API contract has no endpoints for those flows. Investment values and exposure checks are educational only; the app does not connect to banks, market feeds, or brokers.
