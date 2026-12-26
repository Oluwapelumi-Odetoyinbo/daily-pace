import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { accountRequest, ApiError } from '../auth/session'
import { failureMessage } from '../auth/accountFlows'
import { currencies, decimalAmountFromInput, type Currency } from '../expenses/expenseApi'
import {
  allowanceHistoryPath, allowanceModeLabels, allowanceSettingsPath, allowanceTodayPath, planDate, planMoney, planMonth, readCurrentBudget,
  type AllowanceConfiguration, type AllowanceDay, type AllowanceMode, type AllowanceSettings, type Budget,
} from './spendingPlanApi'
import { usePlanDate } from './usePlanDate'
import { SkeletonBar, SkeletonSection } from '../Skeleton'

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
  const settingsTitle = useId()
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
    <section className="settings-section allowance-settings" aria-labelledby={settingsTitle}>
      <h2 id={settingsTitle}>Allowance settings</h2>
      <p className="text-muted">Set a daily spending limit. With rollover on, unused allowance can carry into the next eligible day.</p>
      {settingsError && <p className="auth-error" role="alert">{settingsError}{' '}<button className="auth-text-action" onClick={reload}>Retry settings</button></p>}
      {!settings && !settingsError && (
        <SkeletonSection label="Loading allowance settings…" className="skeleton-stack">
          <SkeletonBar width="55%" height=".85rem" />
          {[0, 1, 2].map(key => (
            <div key={key}>
              <SkeletonBar width="28%" height=".75rem" />
              <SkeletonBar width="100%" height="2.85rem" radius=".85rem" style={{ marginTop: '.4rem' }} />
            </div>
          ))}
          <SkeletonBar width="100%" height="2.85rem" radius=".9rem" />
        </SkeletonSection>
      )}
      {settings && <>
        <p className="text-muted"><strong>Current:</strong> <ConfigurationValue value={settings.current} /></p>
        {settings.pending && <p className="plan-note"><strong>Scheduled:</strong> <ConfigurationValue value={settings.pending} /></p>}
        <form className="plan-editor" onSubmit={save}>
          <fieldset className="expense-fields" disabled={pending || Boolean(settingsError)}>
            <label>Mode<select name="mode" value={draft.mode} onChange={event => changeDraft({ mode: event.target.value as AllowanceMode })}>
              {Object.entries(allowanceModeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>{fieldError('mode')}</label>
            {draft.mode !== 'none' && <>
              <label>Currency<select name="currency" value={draft.currency} onChange={event => changeDraft({ currency: event.target.value as Currency })}>
                {currencies.map(code => <option key={code}>{code}</option>)}
              </select>{fieldError('currency')}</label>
              {draft.mode === 'manual' && <label>Daily amount<input name="dailyAmount" inputMode="decimal" required value={draft.amount}
                onChange={event => changeDraft({ amount: event.target.value })} />{fieldError('dailyamount')}</label>}
              <label>Rollover<select name="rolloverSelection" value={draft.rollover ? 'on' : 'off'}
                onChange={event => changeDraft({ rollover: event.target.value === 'on' })}>
                <option value="off">Off</option><option value="on">On</option>
              </select>{fieldError('rolloverenabled')}</label>
            </>}
          </fieldset>
          {draft.mode === 'none' && <p className="text-muted">Record spending without a daily limit.</p>}
          {draft.mode === 'manual' && <p className="text-muted">Set your own daily amount. A matching monthly budget can cap your daily limit.</p>}
          {draft.mode === 'automatic' && <div className="plan-note">
            <p>Automatic uses a monthly budget in the same currency. Daily Pace calculates the limit from that budget for the effective date.</p>
            {budgetError ? <p role="alert">{budgetError}{' '}<button type="button" className="auth-text-action" onClick={reload}>Retry budget check</button></p>
              : matchingBudget === undefined ? <p role="status">Checking this month’s budget…</p>
                : matchingBudget ? <p>{planMonth(matchingBudget.month)} · {planMoney(matchingBudget.amount, matchingBudget.currency)} budget</p>
                  : <p>There’s no active {draft.currency} budget for {localDate && planMonth(localDate)}.</p>}
            <button className="auth-text-action" type="button" onClick={onOpenBudgets}>Open Budgets</button>
          </div>}
          <p className="text-muted">Initial setup can apply today. Later changes usually start the next day in your timezone.</p>
          {saveError && <p className="auth-error" role="alert">{saveError}</p>}
          {notice && <p role="status">{notice}</p>}
          <button className="welcome-action welcome-action-primary" disabled={pending || Boolean(settingsError)}>Save allowance</button>
        </form>
      </>}
      {todayError && <p className="auth-error" role="alert">{todayError}{' '}<button className="auth-text-action" onClick={reload}>Retry today</button></p>}
      {today && !todayError && <>
        <div className="plan-note"><strong>Today · {planDate(today.localDate)} · {today.currency}</strong><AllowanceAmounts day={today} /></div>
        <details onToggle={event => setShowHistory(event.currentTarget.open)}>
          <summary>Allowance history · Last 7 days</summary>
          {historyError && <p className="auth-error" role="alert">{historyError}{' '}<button className="auth-text-action" onClick={reload}>Retry history</button></p>}
          {!days && !historyError && showHistory && (
            <SkeletonSection label="Loading allowance history…">
              <ul className="allowance-history-list">
                {[0, 1, 2].map(key => (
                  <li key={key}>
                    <SkeletonBar width="8rem" height=".95rem" radius=".4rem" />
                    <SkeletonBar width="65%" height=".75rem" style={{ marginTop: '.45rem' }} />
                  </li>
                ))}
              </ul>
            </SkeletonSection>
          )}
          {days?.length === 0 && <p className="text-muted">No allowance history available for this period.</p>}
          {days && days.length > 0 && <ul className="allowance-history-list">{days.map(day => (
            <li key={day.localDate}><strong>{planDate(day.localDate)}</strong><AllowanceAmounts day={day} /></li>
          ))}</ul>}
        </details>
      </>}
    </section>
  )
}

function ConfigurationValue({ value }: { value: AllowanceConfiguration }) {
  return <>{allowanceModeLabels[value.mode]}
    {value.currency && (value.dailyAmount !== null ? ` · ${planMoney(value.dailyAmount, value.currency)}` : ` · ${value.currency}`)}
    {value.mode !== 'none' && ` · Rollover ${value.rolloverEnabled ? 'on' : 'off'}`}
    {value.effectiveOn && ` · Effective ${planDate(value.effectiveOn)}`}
  </>
}

function AllowanceAmounts({ day }: { day: AllowanceDay }) {
  const over = day.remaining?.startsWith('-')
  return <dl className="allowance-amounts">
    <div><dt>Daily allowance</dt><dd>{day.baseAllowance === null ? '—' : planMoney(day.baseAllowance, day.currency)}</dd></div>
    <div><dt>Carried forward</dt><dd>{day.rolloverAmount === null ? '—' : planMoney(day.rolloverAmount, day.currency)}</dd></div>
    <div><dt>Effective limit</dt><dd>{day.dailyLimit === null ? 'No limit' : planMoney(day.dailyLimit, day.currency)}</dd></div>
    <div><dt>{day.budgetId && day.spendingScope !== 'account' ? 'Spent from funded budget' : 'Spent'}</dt><dd>{planMoney(day.spent, day.currency)}</dd></div>
    <div><dt>Remaining</dt><dd data-over={over || undefined}>{day.remaining === null ? '—' : planMoney(day.remaining, day.currency)}</dd></div>
  </dl>
}
