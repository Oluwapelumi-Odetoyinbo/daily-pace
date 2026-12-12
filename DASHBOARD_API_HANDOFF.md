# Daily Pace Dashboard API

**Status:** Proposed frontend contract for backend review. Phase 4.2 provides expense records. Daily limits, pace metrics, and dashboard summaries still need backend support.

## Endpoint

`GET /api/dashboard/summary`

Requires `Authorization: Bearer <accessToken>`. The server derives the account from the session and uses its saved IANA timezone. There is no request body or account ID parameter. Return `200 OK` with JSON and `Cache-Control: private, no-store`.

Return one snapshot for the account’s current local day, the preceding six calendar days, and the four latest visible expenses. The dashboard already gets the user’s name from `GET /api/auth/me`.

## Example response

```json
{
  "asOf": "2026-12-12T11:00:00Z",
  "localDate": "2026-12-12",
  "timezone": "Africa/Lagos",
  "summaryCurrency": "NGN",
  "today": {
    "spent": "3500.00",
    "otherCurrenciesPresent": false,
    "dailyLimit": "10000.00",
    "remaining": "6500.00",
    "pace": {
      "status": "on_pace",
      "usedPercent": 35,
      "targetPercent": 50
    }
  },
  "streak": null,
  "paceScore": null,
  "week": [
    { "date": "2026-12-06", "spent": "7400.00", "dailyLimit": null },
    { "date": "2026-12-07", "spent": "8200.00", "dailyLimit": null },
    { "date": "2026-12-08", "spent": "6200.00", "dailyLimit": "10000.00" },
    { "date": "2026-12-09", "spent": "7100.00", "dailyLimit": "10000.00" },
    { "date": "2026-12-10", "spent": "5800.00", "dailyLimit": "10000.00" },
    { "date": "2026-12-11", "spent": "8300.00", "dailyLimit": "10000.00" },
    { "date": "2026-12-12", "spent": "3500.00", "dailyLimit": "10000.00" }
  ],
  "recentExpenses": [
    {
      "id": "d60a2ef7-c523-4ff0-b12c-22e36cc1f97d",
      "amount": "3500.00",
      "currency": "NGN",
      "expenseDate": "2026-12-12",
      "createdAt": "2026-12-12T10:30:00Z",
      "description": "Lunch at work",
      "category": {
        "id": "1b9d6ae3-3bee-49b0-82f7-442ecd163aa1",
        "name": "Food & Dining",
        "icon": "utensils",
        "color": "#176B4E",
        "isArchived": false
      }
    },
    {
      "id": "3a65291b-d39d-4ffd-854b-dafedd28b07c",
      "amount": "8300.00",
      "currency": "NGN",
      "expenseDate": "2026-12-11",
      "createdAt": "2026-12-11T16:30:00Z",
      "description": "Groceries",
      "category": { "id": "3d24b881-8b75-4794-b1b9-c6c0b717fa12", "name": "Groceries", "icon": "shopping-basket", "color": "#176B4E", "isArchived": false }
    },
    {
      "id": "781de5b3-e1be-49e2-ab38-ea3c34dc91f8",
      "amount": "5800.00",
      "currency": "NGN",
      "expenseDate": "2026-12-10",
      "createdAt": "2026-12-10T10:00:00Z",
      "description": null,
      "category": { "id": "f2c06b91-af83-4c25-8ab5-b667ef0856e0", "name": "Transportation", "icon": "bus", "color": "#6458AC", "isArchived": false }
    },
    {
      "id": "8c913e3e-e455-49a1-94e5-f7a73ed43a22",
      "amount": "7100.00",
      "currency": "NGN",
      "expenseDate": "2026-12-09",
      "createdAt": "2026-12-09T16:00:00Z",
      "description": null,
      "category": { "id": "3d24b881-8b75-4794-b1b9-c6c0b717fa12", "name": "Groceries", "icon": "shopping-basket", "color": "#176B4E", "isArchived": false }
    }
  ]
}
```

## Response rules

| Field | Expected behavior |
|---|---|
| `asOf`, `localDate`, `timezone` | `asOf` is the UTC snapshot time. `localDate` is the account’s current date in the returned timezone. Use `YYYY-MM-DD` for every calendar date. |
| `summaryCurrency` | Use the active daily limit’s currency when one exists. Otherwise use the account’s saved currency. All values in `today` and `week` use this currency. Keep each recent expense in its original currency. |
| `today.spent` | Sum visible, non-deleted expenses matching the local date and summary currency. Use `"0.00"` when there are none. Set `otherCurrenciesPresent` when the same day contains visible spending in other currencies so the UI can label the total accurately. |
| `today.dailyLimit`, `today.remaining` | Use exact decimal strings. With a limit, `remaining = dailyLimit − spent`. A negative result means overspending. Without a limit, both fields are `null`. Spending history remains available. |
| `today.pace` | Use `null` when there is no positive daily limit or no backend pace rule. Otherwise return a status of `on_pace`, `slightly_ahead`, or `over_pace`, plus numeric percentages. `usedPercent` may exceed 100. `targetPercent` is between 0 and 100. The frontend can cap the bar width while displaying the actual value. |
| `week` | Seven consecutive local dates, oldest first, ending with `localDate`. Include zero-spend days. Use the applicable limit for each date in the summary currency, or `null` when unavailable. A historical day with no limit has no under/over status. |
| `streak`, `paceScore` | Keep both nullable until calculation rules are agreed. Proposed non-null shapes are `{ "days": 4, "throughDate": "2026-12-11" }` and `{ "value": 85, "max": 100 }`. The frontend hides unavailable metrics. |
| `recentExpenses` | Up to four visible expenses ordered by `expenseDate`, `createdAt`, then `id`, all descending, matching Phase 4.2. Include archived categories on historical records. Use an empty array when there is no history. The frontend falls back to the category name when `description` is null. |

Money fields use decimal strings with two fractional digits. Keep totals and comparisons decimal-safe. Preserve each expense’s saved calendar date through timezone changes. `createdAt` is the logging timestamp and can be labeled as such if shown. It does not establish when a purchase happened.

## Frontend behavior

- Refresh the summary after a successful expense create, edit, or delete, and after a relevant account preference or limit change. Refresh on return to a stale dashboard or when its local day rolls over.
- Use the snapshot for **Can I afford this?** Compare only against the returned remaining allowance in the summary currency. With no limit, show the missing-limit state. A positive result means the amount fits the tracked allowance.
- Use the existing Phase 4.2 endpoints for Add expense and full history. Quick-add still needs an active expense category ID from the category API.
- Keep loading, empty, unavailable, and no-limit states distinct. Clear account-scoped snapshots on logout or account switch.
- Handle `401` with the existing coordinated session refresh. Handle `429` using `Retry-After` where present. For transient `5xx` or network errors, show a retryable state.

## Backend decisions before enabling all widgets

| Decision | Needed for |
|---|---|
| Source, currency, and effective dates of daily limits | Remaining allowance and historical limit comparisons. Phase 4.2 has no limit-setting endpoint. |
| Pace target and status thresholds, including day start and daylight-saving behavior | Status chip and the time-of-day target marker. |
| Qualification for streaks, including no-spend days and whether today counts | Spending streak. |
| Pace Score formula, evaluation period, and minimum history | Pace Score. |

The first release can return actual spending and recent records with nullable limit and pace fields. Acceptance should cover a fresh account, spending without a budget, overspending, mixed currencies, local midnight, edits and deletions, archived category references, and account isolation.
