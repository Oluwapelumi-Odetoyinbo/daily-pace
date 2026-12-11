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

Create account leads to a frontend demo of email verification. Use fictional details and code `012345`. The demo does not create accounts, retain passwords, or send email. The login form validates the entered details locally while the sign-in and password recovery services are pending.
