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

The default Vite dev server and production build both use the Railway API at `https://daily-pace-backend-production.up.railway.app`. Set `VITE_API_BASE_URL` at build time to override that public HTTPS origin. Railway allows the deployed Vercel origin and `http://localhost:5173`. Use that exact hostname and port for local integration testing.

Run `npm run dev -- --mode demo` to preview demo auth. The sample dashboard is also available directly at `/demo/dashboard`. The live dashboard requires sign-in again after a full page reload because credentials are kept in memory. Use the integration account provided by the backend team.

With the API configured, registration, email verification and resend, password recovery, profile and avatar, password change, sign-out, and account preferences use the backend. Email testing requires an eligible test inbox because the backend uses a test sender. Keep account tokens in memory and use the integration account provided by the backend team.

In explicit demo mode, registration and recovery use demo code `012345`. The demo dashboard uses sample figures.

The signed-in Expenses screen uses the backend for recording, filtering, editing, and deleting expenses. The Income screen shows a paginated history, totals this month's records separately by currency, and counts the categories used. If a save is interrupted, use **Resume expense** or **Resume income** to retry the same submission while the app remains open.

Budgets supports creating, updating and archiving monthly spending plans. **Edit allowance** opens the Daily allowance section in Profile → Preferences. Home shows the effective daily allowance when one exists. Daily spending and recent expenses come from the dashboard summary API. The spending streak on Home is sample data.
