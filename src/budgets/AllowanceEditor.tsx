import { type FormEvent, useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { accountRequest, ApiError } from '../auth/session'
import { failureMessage } from '../auth/accountFlows'
import { currencies, decimalAmountFromInput, type Currency } from '../expenses/expenseApi'
import {
  allowanceHistoryPath, allowanceModeLabels, allowanceSettingsPath, allowanceTodayPath, planDate, planMoney, planMonth, readCurrentBudget,
  type AllowanceConfiguration, type AllowanceDay, type AllowanceMode, type AllowanceSettings, type Budget,
} from './spendingPlanApi'
import { usePlanDate } from './usePlanDate'
import { SkeletonBar, SkeletonSection } from '../Skeleton'

// Money must go as an exact JSON number, like expenses/savings: the backend
// rejects a string dailyAmount and reports the whole request as missing.
function serializeAllowance(body: object) {
  const entries = Object.entries(body as Record<string, unknown>).map(([key, value]) =>
    key === 'dailyAmount' && typeof value === 'string'
      ? `${JSON.stringify(key)}:${value}`
      : `${JSON.stringify(key)}:${JSON.stringify(value)}`)
  return `{${entries.join(',')}}`
}

function allowanceDraft(value: AllowanceConfiguration, currency: Currency) {
  return { mode: value.mode, currency: value.currency ?? currency, amount: value.dailyAmount ?? '', rollover: value.rolloverEnabled }
}

export function AllowanceEditor({ active, currency, timezone, financeRevision, onPlanChange, onOpenBudgets }: {
  active: boolean
  currency: Currency
  timezone: string
  financeRevision: number
  onPlanChange: () => void
  onOpenBudgets: () => void
}) {
  const [settings, setSettings] = useState<AllowanceSettings>()
  const [today, setToday] = useState<AllowanceDay>()
  const [days, setDays] = useState<AllowanceDay[]>()
  const [showHistory, setShowHistory] = useState(false)
  const [settingsError, setSettingsError] = useState('')
  const [todayError, setTodayError] = useState('')
  const [historyError, setHistoryError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({})
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState(false)
  const [revision, setRevision] = useState(0)
  const [draft, setDraft] = useState({ mode: 'none' as AllowanceMode, currency, amount: '', rollover: false })
  const [matchingBudget, setMatchingBudget] = useState<Budget | null>()
  const [budgetError, setBudgetError] = useState('')
  const localDate = usePlanDate(active, timezone)
  const dirty = useRef(false)
  const busy = useRef(false)
  const reload = () => setRevision(value => value + 1)

  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    const options = { method: 'GET' as const, signal: controller.signal }
    setSettingsError('')
    accountRequest<AllowanceSettings>(allowanceSettingsPath, options).then(value => {
      if (controller.signal.aborted || busy.current) return
      setSettings(value)
      if (!dirty.current) setDraft(allowanceDraft(value.pending ?? value.current, currency))
    }).catch(failure => { if (!controller.signal.aborted) setSettingsError(failureMessage(failure)) })
    return () => controller.abort()
  }, [active, currency, timezone, localDate, revision])

  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    const options = { method: 'GET' as const, signal: controller.signal }
    setTodayError('')
    accountRequest<AllowanceDay>(allowanceTodayPath, options).then(value => {
      if (!controller.signal.aborted) setToday(value)
    }).catch(failure => { if (!controller.signal.aborted) setTodayError(failureMessage(failure)) })
    return () => controller.abort()
  }, [active, currency, timezone, localDate, revision, financeRevision])

  const todayDate = today?.localDate
  const todayCurrency = today?.currency
  useEffect(() => {
    if (!active || !showHistory || !todayDate || !todayCurrency) return
    const controller = new AbortController()
    const from = new Date(`${todayDate}T12:00:00Z`)
    from.setUTCDate(from.getUTCDate() - 6)
    const query = new URLSearchParams({ from: from.toISOString().slice(0, 10), to: todayDate, currency: todayCurrency })
    setDays(undefined)
    setHistoryError('')
    accountRequest<{ items: AllowanceDay[] }>(`${allowanceHistoryPath}?${query}`, { method: 'GET', signal: controller.signal }).then(value => {
      if (!controller.signal.aborted) setDays(value.items)
    }).catch(failure => { if (!controller.signal.aborted) setHistoryError(failureMessage(failure)) })
    return () => controller.abort()
  }, [active, showHistory, todayDate, todayCurrency, revision, financeRevision])

  useEffect(() => {
    if (!active || draft.mode !== 'automatic' || !localDate) return
    const controller = new AbortController()
    setMatchingBudget(undefined)
    setBudgetError('')
    readCurrentBudget(localDate, draft.currency, controller.signal).then(value => {
      if (!controller.signal.aborted) setMatchingBudget(value)
    }).catch(failure => { if (!controller.signal.aborted) setBudgetError(failureMessage(failure)) })
    return () => controller.abort()
  }, [active, draft.mode, draft.currency, localDate, revision, financeRevision])

  function changeDraft(fields: Partial<typeof draft>) {
    dirty.current = true
    setDraft(current => ({ ...current, ...fields }))
    setSaveError('')
    setFieldErrors({})
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!settings || busy.current) return
    const { mode } = draft
    const amount = mode === 'manual' ? decimalAmountFromInput(draft.amount, draft.currency) : null
    setSaveError('')
    setFieldErrors({})
    setNotice('')
    if (mode === 'manual' && !amount) {
      setFieldErrors({ dailyamount: ['Enter a positive daily amount with up to two decimal places.'] })
      return
    }
    busy.current = true
    setPending(true)
    try {
      const result = await accountRequest<AllowanceSettings>(allowanceSettingsPath, {
        method: 'PUT',
        body: { mode, currency: mode === 'none' ? null : draft.currency, dailyAmount: amount,
          rolloverEnabled: mode !== 'none' && draft.rollover },
        serialize: serializeAllowance,
      })
      const unchanged = JSON.stringify(result) === JSON.stringify(settings)
      setSettings(result)
      dirty.current = false
      setDraft(allowanceDraft(result.pending ?? result.current, currency))
      setNotice(unchanged ? 'Your allowance settings are already up to date.'
        : result.pending?.effectiveOn ? `Change scheduled for ${planDate(result.pending.effectiveOn)}.` : 'Allowance settings saved.')
      reload()
      onPlanChange()
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 400) {
        setFieldErrors(Object.fromEntries(Object.entries(failure.fields).map(([name, messages]) => [name.toLowerCase(), messages])))
      }
      setSaveError(failureMessage(failure, 'Check your allowance settings.', 'These settings conflict with a saved spending plan. Review your current and scheduled settings, then try again.'))
      if (failure instanceof ApiError && failure.status === 409) reload()
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  const fieldError = (name: string) => fieldErrors[name]?.length
    ? <span className="auth-error" role="alert">{fieldErrors[name].join(' ')}</span>
    : null
  return (
    <section className="settings-section allowance-settings" aria-label="Daily allowance">
      {todayError && <p className="auth-error" role="alert">{todayError}{' '}<button className="auth-text-action" onClick={reload}>Retry today</button></p>}
      {today && !todayError && <AllowanceTodayHero day={today} />}
      {settingsError && <p className="auth-error" role="alert">{settingsError}{' '}<button className="auth-text-action" onClick={reload}>Retry settings</button></p>}
      {!settings && !settingsError && <AllowanceLoadingSkeleton hero={!today && !todayError} />}
      {settings && <>
        {settings.pending && <p className="plan-note allowance-scheduled"><strong>Scheduled:</strong> <ConfigurationValue value={settings.pending} /></p>}
        <form className="plan-editor" onSubmit={save}>
          <fieldset className="allowance-fields" disabled={pending || Boolean(settingsError)}>
            <div className="allowance-field">
              <span className="allowance-field-label" id="allowance-mode-label">Mode</span>
              <div className="allowance-segments" role="radiogroup" aria-labelledby="allowance-mode-label">
                {(Object.entries(allowanceModeLabels) as [AllowanceMode, string][]).map(([key, label]) => (
                  <label key={key} className="allowance-segment">
                    <input type="radio" name="mode" value={key} checked={draft.mode === key}
                      onChange={() => changeDraft({ mode: key })} />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              {fieldError('mode')}
            </div>
            {draft.mode !== 'none' && <>
              {draft.mode === 'manual' && <label className="allowance-field">
                <span className="allowance-field-label">Daily amount</span>
                <input name="dailyAmount" inputMode="decimal" required value={draft.amount}
                  onChange={event => changeDraft({ amount: event.target.value })} />
                {fieldError('dailyamount')}
              </label>}
              <div className="allowance-field-row">
                <label className="allowance-field">
                  <span className="allowance-field-label">Currency</span>
                  <select name="currency" value={draft.currency} onChange={event => changeDraft({ currency: event.target.value as Currency })}>
                    {currencies.map(code => <option key={code}>{code}</option>)}
                  </select>
                  {fieldError('currency')}
                </label>
                <div className="allowance-field">
                  <span className="allowance-field-label" id="allowance-rollover-label">Rollover</span>
                  <label className="allowance-switch-row">
                    <input className="allowance-switch" type="checkbox" role="switch" name="rolloverEnabled"
                      aria-labelledby="allowance-rollover-label" checked={draft.rollover}
                      onChange={event => changeDraft({ rollover: event.target.checked })} />
                    <span>{draft.rollover ? 'On' : 'Off'}</span>
                  </label>
                  {fieldError('rolloverenabled')}
                </div>
              </div>
            </>}
          </fieldset>
          {draft.mode === 'none' && <p className="allowance-helper">Record spending without a daily limit.</p>}
          {draft.mode === 'manual' && <p className="allowance-helper">Your own daily amount. A matching monthly budget can cap it.</p>}
          {draft.mode === 'automatic' && <p className="allowance-helper">
            {budgetError ? <span role="alert">{budgetError}{' '}<button type="button" className="auth-text-action" onClick={reload}>Retry budget check</button></span>
              : matchingBudget === undefined ? <span role="status">Checking this month’s budget…</span>
                : matchingBudget ? <>From your {planMonth(matchingBudget.month)} budget · {planMoney(matchingBudget.amount, matchingBudget.currency)}</>
                  : <>No active {draft.currency} budget for {localDate && planMonth(localDate)}.</>}
            {' '}<button className="auth-text-action" type="button" onClick={onOpenBudgets}>Open Budgets</button>
          </p>}
          {saveError && <p className="auth-error" role="alert">{saveError}</p>}
          {notice && <p role="status">{notice}</p>}
          <button className="welcome-action welcome-action-primary" disabled={pending || Boolean(settingsError)}>Save allowance</button>
          <p className="allowance-timing">Changes usually start the next day.</p>
        </form>
      </>}
      {today && !todayError && (
        <details className="allowance-history" onToggle={event => setShowHistory(event.currentTarget.open)}>
          <summary><span>Allowance history · Last 7 days</span><ChevronDown size={18} aria-hidden="true" /></summary>
          {historyError && <p className="auth-error" role="alert">{historyError}{' '}<button className="auth-text-action" onClick={reload}>Retry history</button></p>}
          {!days && !historyError && showHistory && (
            <SkeletonSection label="Loading allowance history…">
              <ul className="allowance-history-list">
                {[0, 1, 2].map(key => (
                  <li key={key} className="allowance-history-skeleton">
                    <SkeletonBar width="8rem" height=".95rem" radius=".4rem" />
                    <SkeletonBar width="5rem" height=".95rem" radius=".4rem" />
                  </li>
                ))}
              </ul>
            </SkeletonSection>
          )}
          {days?.length === 0 && <p className="text-muted">No allowance history available for this period.</p>}
          {days && days.length > 0 && <ul className="allowance-history-list">{days.map(day => (
            <AllowanceHistoryRow key={day.localDate} day={day} />
          ))}</ul>}
        </details>
      )}
    </section>
  )
}

export function AllowanceLoadingSkeleton({ hero = true }: { hero?: boolean }) {
  return (
    <SkeletonSection label="Loading allowance settings…" className="skeleton-stack">
      {hero && <>
        <SkeletonBar width="70%" height="2rem" radius=".55rem" />
        <SkeletonBar width="100%" height=".45rem" />
        <SkeletonBar width="60%" height=".8rem" />
      </>}
      <SkeletonBar width="100%" height="2.85rem" radius=".9rem" />
      <div className="allowance-field-row">
        <SkeletonBar width="100%" height="2.85rem" radius=".85rem" />
        <SkeletonBar width="100%" height="2.85rem" radius=".85rem" />
      </div>
      <SkeletonBar width="100%" height="2.85rem" radius=".9rem" />
    </SkeletonSection>
  )
}

function ConfigurationValue({ value }: { value: AllowanceConfiguration }) {
  return <>{allowanceModeLabels[value.mode]}
    {value.currency && (value.dailyAmount !== null ? ` · ${planMoney(value.dailyAmount, value.currency)}` : ` · ${value.currency}`)}
    {value.mode !== 'none' && ` · Rollover ${value.rolloverEnabled ? 'on' : 'off'}`}
    {value.effectiveOn && ` · Effective ${planDate(value.effectiveOn)}`}
  </>
}

function spentWording(day: AllowanceDay) {
  return day.budgetId && day.spendingScope !== 'account' ? 'spent from funded budget' : 'spent'
}

function AllowanceTodayHero({ day }: { day: AllowanceDay }) {
  const over = day.remaining?.startsWith('-')
  const limit = day.dailyLimit !== null && Number(day.dailyLimit) > 0 ? Number(day.dailyLimit) : undefined
  const percent = limit === undefined ? undefined
    : Math.min(100, Math.max(0, (Number(day.spent) / limit) * 100))
  const carried = day.rolloverAmount !== null && Number(day.rolloverAmount) !== 0
  const baseDiffers = day.baseAllowance !== null && day.dailyLimit !== null
    && Number(day.baseAllowance) !== Number(day.dailyLimit)
  return (
    <div className="allowance-today">
      <p className="allowance-today-figure" data-over={over || undefined}>
        {day.remaining === null ? 'No daily limit'
          : over ? `${planMoney(day.remaining.slice(1), day.currency)} over today’s limit`
            : `${planMoney(day.remaining, day.currency)} remaining today`}
      </p>
      {percent !== undefined && (
        <div className="allowance-progress" role="img"
          aria-label={`${Math.round(percent)} percent of today's daily allowance used`}>
          <span style={{ width: `${percent}%` }} />
        </div>
      )}
      <p className="allowance-today-line">
        {planMoney(day.spent, day.currency)} {spentWording(day)}
        {day.dailyLimit !== null && <> of {planMoney(day.dailyLimit, day.currency)} limit</>}
        {' · '}{planDate(day.localDate)}
      </p>
      {(carried || baseDiffers) && (
        <dl className="allowance-today-extra">
          {carried && <div><dt>Carried forward</dt><dd>{planMoney(day.rolloverAmount!, day.currency)}</dd></div>}
          {baseDiffers && <>
            <div><dt>Daily allowance</dt><dd>{planMoney(day.baseAllowance!, day.currency)}</dd></div>
            <div><dt>Effective limit</dt><dd>{planMoney(day.dailyLimit!, day.currency)}</dd></div>
          </>}
        </dl>
      )}
    </div>
  )
}

function AllowanceHistoryRow({ day }: { day: AllowanceDay }) {
  const over = day.remaining?.startsWith('-')
  const carried = day.rolloverAmount !== null && Number(day.rolloverAmount) !== 0
  const baseDiffers = day.baseAllowance !== null && day.dailyLimit !== null
    && Number(day.baseAllowance) !== Number(day.dailyLimit)
  return (
    <li className="allowance-history-row">
      <div className="allowance-history-main">
        <strong>{planDate(day.localDate)}</strong>
        <span className="allowance-history-remaining" data-over={over || undefined}>
          {day.remaining === null ? 'No limit'
            : over ? `${planMoney(day.remaining.slice(1), day.currency)} over`
              : `${planMoney(day.remaining, day.currency)} left`}
        </span>
      </div>
      <p className="allowance-history-line">
        {planMoney(day.spent, day.currency)} {spentWording(day)}
        {day.dailyLimit !== null && <> of {planMoney(day.dailyLimit, day.currency)} limit</>}
        {carried && <> · {planMoney(day.rolloverAmount!, day.currency)} carried forward</>}
        {baseDiffers && <> · {planMoney(day.baseAllowance!, day.currency)} allowance</>}
      </p>
    </li>
  )
}
