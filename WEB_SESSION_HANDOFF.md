# Daily Pace persistent web sign-in

**Status** · Implemented in the frontend (Batch 8). The web app signs in with `POST /api/web-session` (HttpOnly cookie), restores on startup with `GET /api/web-session` before route guards redirect, sends the in-memory CSRF token as `X-CSRF-Token` on writes, and signs out with `DELETE /api/web-session`. API requests are same-origin `/api/*` (Vercel rewrite in production, Vite proxy in dev); no auth tokens are kept in JavaScript or web storage. Authenticated end-to-end verification (login, refresh, reopen, expiry) is still a manual QA step.

The original proposal below is retained for context; where it differs from the shipped backend contract, the backend contract wins.



## Goal

After signing in, a user can refresh or directly open a protected page in the same browser. Daily Pace restores their session before applying the route guard. Signing out or reaching the existing session expiry sends the user back to Login.

## Proposed architecture

Serve a small session API and an authenticated API proxy from the same origin as the Daily Pace web app. The web session service calls the existing Railway bearer-token API. Keep Railway access and refresh tokens on the server, keyed by an opaque web session ID. Use a session store shared across server instances so a restart, new tab, or request routed to another instance preserves the session.

Set a host-only `__Host-daily-pace-session` cookie with `Secure`, `HttpOnly`, `SameSite=Lax`, and `Path=/`. Align its expiration with the upstream session and revoke the server-side session on sign-out. The web app does not receive Railway tokens in JSON or persist them in browser storage. Use HTTPS for end-to-end testing of the cookie.

## Web API contract

| Method and route | Behavior |
|---|---|
| `POST /api/web-session` | Accept the existing login fields, authenticate against Railway, and create a new web session and cookie. Return the account profile and a session-bound CSRF token. Return `401` for incorrect credentials. |
| `GET /api/web-session` | Restore the session from the cookie. Return the account profile and a session-bound CSRF token. Return `401` for a missing, expired, or revoked session. Keep service failures distinct with a retryable status. |
| `DELETE /api/web-session` | Revoke the current upstream session and clear the web session and cookie. Return `204`. Handle repeated sign-out without recreating a session. |
| `/api/web/*` | Forward explicitly allowed app routes to Railway with server-side credentials. Preserve response status and data. The client supplies no upstream host, token, or account ID. |

All session responses and proxied user data should use `Cache-Control: private, no-store`. Cookies and credentials should stay out of logs, response bodies, and URLs.

## Session security and refresh

- Check the exact web origin on state-changing requests, including login. Require a session-bound CSRF token for authenticated writes and sign-out.
- Serialize upstream token rotation per session across server instances. Save the replacement tokens together and prevent in-flight refreshes from restoring a revoked session.
- On refresh loss or an ambiguous rotation response, avoid replaying the old rotating token. Require sign-in again if the server can no longer establish a valid session.
- Confirm how upstream logout-all, password change, and recovery invalidate web sessions. The web app should receive `401` when the upstream session has been revoked.

## Frontend integration

On startup, call `GET /api/web-session` before redirecting a protected route. Show a loading state while the request is pending, redirect on `401`, and offer a retry on a network or server failure. Keep the originally requested path through sign-in. Route authenticated reads and writes through the same-origin proxy and clear account data when the session ends.

## Acceptance checks

- Refresh on Dashboard and open a protected URL in a second tab. Both should restore the same account.
- Expire the access token and send simultaneous requests from two tabs. Only one upstream refresh should run for that session.
- Sign out, then refresh both tabs. Neither should restore the session.
- Confirm that an expired or revoked session returns `401`, a network failure shows Retry, and requests from another origin cannot mutate data.
- Confirm that no Railway token is available in browser JavaScript, local storage, or session storage.

Before implementation, agree who owns the same-origin service and shared session store. If the backend team already has a browser-cookie contract, share the public endpoint and its response shapes so the frontend can integrate against those instead.
