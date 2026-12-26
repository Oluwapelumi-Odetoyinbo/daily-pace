# Daily Pace funded budgets

## Screen rollout

1. **Income** adds an Opening funds section for money the user already has. Opening funds have their own history and balance breakdown and stay outside income totals.
2. **Budgets** asks for a name, month, currency, source and amount. The source picker shows unallocated funds when available. New budgets use the funded route. Existing tracking budgets stay accessible with their original history.
3. **Expenses** offers a funded budget, direct income, opening funds or no funding source. Going over the displayed balance triggers a warning and the user can still save. An edit preserves its existing funding unless the user changes or clears it. History and recent expenses display the funding label when supplied.
4. **Dashboard and allowance** display server-provided income received, total spending, spending toward the allowance, the active budget and recorded funds. Income, expense, budget and opening funds writes refresh the finance views. Authenticated browser requests use in-memory bearer tokens and the configured Railway API origin.

## Frontend API contract

| Operation | Route | Fields used by the web app |
| --- | --- | --- |
| List eligible income | `GET /api/incomes/sources` | `incomeId`, `incomeDate`, `label`, `currency`, `remaining`, `reserved`, `unallocated` |
| Manage opening funds | `GET/POST /api/opening-funds`, `PUT/DELETE /api/opening-funds/{id}` | Create sends `clientSubmissionId`, `label`, `currency`, `amount`, `effectiveOn`. Edit sends `label`, `amount`, `effectiveOn`. |
| Manage funded budget | `POST /api/budgets/funded`, `GET /api/budgets`, `GET/PUT/DELETE /api/budgets/{id}` | Create sends `clientSubmissionId`, `name`, `month`, `currency`, `amount`, `fundingSource: { kind, id }`. Details display `funding`, `remaining`, `reserved` and pending amount changes. |
| Fund an expense | `POST /api/expenses`, `PUT /api/expenses/{id}` | Send one of `budgetId`, `incomeSourceId` or `openingFundsId` for a selection. Omit all three for a new expense without a source or an edit that keeps its funding. Send all three as `null` to clear funding on edit. |
| Read dashboard and allowance | `GET /api/dashboard/summary`, `GET /api/allowances/today` | Use `activeBudget`, `fundsSummary`, the spending scope, and the server's spent and remaining amounts. |

The [published OpenAPI schema](https://daily-pace-backend-production.up.railway.app/openapi/v1.json) exposes these routes. The schema defines `fundingSource.kind` as a string. The frontend sends `income` for income and reuses the kind returned by the opening funds API. Confirm the income kind and the explicit-null edit behavior during authenticated backend QA.

## Verification before release

- A fixture-based request check covered opening funds, funded budgets, each expense funding payload, preserve/clear/reassign edits and exact decimal serialization under the earlier cookie-session implementation. Repeat authentication and request checks with the current bearer-token implementation.
- On a disposable account in the backend test environment, record ₦250,000 income and create a ₦100,000 budget from it. After a ₦5,000 budget expense, verify ₦95,000 budget remaining, ₦245,000 source remaining and ₦150,000 unallocated. After a separate ₦10,000 direct expense, verify ₦95,000 budget remaining, ₦235,000 source remaining and ₦140,000 unallocated. Check that an expense without a source affects all recorded spending and leaves each source unchanged. Then test edit, deletion and archive.
- The backend handoff still needs verification in the .NET repository. Rehearse the MySQL migration with legacy records, exercise concurrent reservations and idempotent retries, and confirm historical balances, date and currency boundaries, allowance scope, and notification behavior. Run the signed-in browser flow against that environment before rollout.
