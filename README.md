# Daily Pace

Daily Pace is a mobile-first budgeting web app. The frontend uses React, TypeScript, Vite, React Router, and Tailwind CSS v4.

## Local development

Use Node 22.12 or newer.

```sh
npm ci
npm run dev
```

Run `npm run typecheck` to check TypeScript or `npm run build` to check types and generate the production bundle.

## Design foundation

`src/theme.css` defines the shared color roles, typography, and corner radii. Use semantic utilities such as `bg-page`, `text-ink`, and `rounded-card`. Bricolage Grotesque is available through `font-display`, and Rethink Sans through `font-sans`.

The app defaults to light mode and reads a saved `daily-pace-theme` override (light or dark). The Figma and frontend handoff describe the product flows and required states. The web layout will be designed for Daily Pace across mobile and desktop.

The [getdesign.md Wise analysis](https://getdesign.md/wise/design-md) informs the lime accent, sage canvas, strong display type, and 24px card and action corners. The welcome page uses the supplied Daily Pace illustration, with a stacked layout on mobile and side-by-side copy and artwork on desktop.

## Backend integration

API requests are same-origin `/api/*` paths. In production the Vercel rewrite forwards them to `https://api.dailypace.com.ng/api/*` before the SPA fallback; in local dev the Vite server proxies `/api` to the same backend (see `vite.config.ts`). `VITE_API_BASE_URL` may still be set at build time to an explicit HTTPS API origin, in which case requests use `credentials: 'include'` and the backend must allow credentialed CORS for the frontend origin. Note the session cookie is `Secure`/`__Host-`, which browsers may refuse over plain `http://localhost`; if sign-in does not persist in dev, use an HTTPS dev origin.

Run `npm run dev -- --mode demo` to preview demo auth. The sample dashboard is also available directly at `/demo/dashboard`. Use a disposable integration account for authenticated testing.

Registration, email verification and resend, password recovery, profile and avatar, password change, sign-out, and account preferences use the backend. Email testing requires an eligible test inbox because the backend uses a test sender. Sign-in uses the cookie web session: `POST /api/web-session` sets an HttpOnly session cookie and returns the profile plus a session-bound CSRF token; `GET /api/web-session` restores the session on startup (so refresh and reopening the browser stay signed in until expiry or sign-out), and `DELETE /api/web-session` ends it. The CSRF token is kept in memory only and sent as `X-CSRF-Token` on writes; no auth tokens are stored in JavaScript or web storage, and no `Authorization` header is sent.

In explicit demo mode, registration and recovery use demo code `012345`. The demo dashboard uses sample figures.

The signed-in Expenses screen uses the backend for recording, filtering, editing, and deleting expenses. The Income screen shows a paginated history, totals this month's records separately by currency, and counts the categories used. If a save is interrupted, use **Resume expense** or **Resume income** to retry the same submission while the app remains open.

Budgets supports creating, updating and archiving monthly spending plans. **Edit allowance** opens the Daily allowance section in Profile → Preferences. Home shows the effective daily allowance when one exists. Daily spending and recent expenses come from the dashboard summary API. The spending streak on Home is sample data.

## Savings

Signed-in Savings (Batch 6) is optional and independent of income, expenses, budgets and allowance: no funding source is needed, and recording a contribution never changes those balances. Daily Pace tracks contributions the user records; it does not hold or transfer money. **Create savings plan** on Home opens Choose Savings Type, with separate Target-Based Savings (target amount required) and General Savings (target optional) dashboards. No savings totals are shown on the main dashboard. Plan financial details cannot be edited after creation; only the reminder time can be adjusted. Reminder and milestone alerts follow the account's notification settings (Batch 7).

Savings uses `POST/GET /api/savings/plans`, `GET /api/savings/plans/{id}`, `POST/GET /api/savings/plans/{id}/contributions`, `GET /api/savings/plans/{id}/calendar` and `PUT /api/savings/plans/{id}/reminder-time` with the same cookie web session as the rest of the app. Category totals are aggregated with exact decimal arithmetic across all pages of the type-filtered plan list, per currency. The published OpenAPI schema does not enumerate the savings type/frequency/status literals; the proposed values (`target_based`/`general`, `daily`/`weekly`/`monthly`/`flexible`) are centralised in `src/savings/savingsApi.ts` and still need confirmation in authenticated QA.

## Notifications

Signed-in Notifications (Batch 7, phases 1–4) is an in-app inbox: a bell with an unread badge in the dashboard header opens the Notifications screen (All/Unread, load more, mark read / mark visible as read). The backend generates rows itself on financial writes and from its scheduler; the frontend renders local copy per notification `kind`, shows summary figures for daily/weekly summaries, and links savings notifications to their plan. The badge and list refresh after financial writes, on focus/reconnect, and every 60 seconds while visible. Deep links `/notifications/{id}`, `/savings/plans/{id}` and `/reminders/{id}` land in the matching dashboard section and survive sign-in. Notification Settings covers the spending, daily-prompt, summary, savings and personal-reminder switches plus their schedule times (`PUT /api/users/me/preferences/notifications/schedule`, always sent as the full merged schedule); edits save optimistically through a serialized queue and stay visible with a retry if a save fails. Personal reminders (`/api/reminders`) can be created, edited, completed and deleted from the Reminders screen — once/daily/weekly/monthly recurrence, a lead time, and a per-reminder timezone defaulting to the account timezone; completion sends the current `occurrenceId`, a stale one (409) refetches and asks before completing the new occurrence, and an ambiguous create is reconciled against the list before any retry so it cannot duplicate. Reminder deep links and personal-notification taps open the specific reminder highlighted. `POST /api/notifications/sync` is not called.

Device notifications (phase 4) are Web Push, enabled per device from Notification Settings → **Enable on this device** (permission is requested only from that tap, and success is shown only after the backend registration returns a device id). The service worker (`public/sw.js`, production builds only) shows generic lock-screen copy, routes taps to allowlisted deep links (`/notifications/{id}`, `/reminders/{id}`, `/savings/plans/{id}`), and caches nothing — authenticated API responses are never stored. The server device id is kept per account in localStorage with a hash of the endpoint (the endpoint and keys are never logged); logging out, switching account, or the session ending disables push for that account on this device first, without blocking sign-out. The app is installable (`public/manifest.webmanifest`); on iPhone/iPad, add it to the Home Screen and open the installed app before enabling device notifications. PWA PNG icons are generated at build time by `scripts/generate-icons.mjs` into the gitignored `public/icons/` (the repo only carries text files); `public/favicon.svg` is the committed source mark. The inbox works fully without push, including when the backend returns 503 for `GET /api/push/public-key`.
