import { type FormEvent, useEffect, useRef, useState } from 'react'
import { accountRequest } from '../auth/session'
import { failureMessage } from '../auth/accountFlows'
import { currencies, decimalAmountFromInput, type Currency } from '../expenses/expenseApi'
import {
  allowanceHistoryPath, allowanceModeLabels, allowanceSettingsPath, allowanceTodayPath, planDate, planMoney,
  type AllowanceConfiguration, type AllowanceDay, type AllowanceMode, type AllowanceSettings,
} from './spendingPlanApi'

export function AllowanceEditor({ active, currency, timezone, focusRequest }: {
  active: boolean
  currency: Currency
  timezone: string
  focusRequest: number
}) {
  const [settings, setSettings] = useState<AllowanceSettings>()
  const [today, setToday] = useState<AllowanceDay>()
  const [days, setDays] = useState<AllowanceDay[]>()
  const [showHistory, setShowHistory] = useState(false)
  const [settingsError, setSettingsError] = useState('')
  const [todayError, setTodayError] = useState('')
  const [historyError, setHistoryError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState(false)
  const [revision, setRevision] = useState(0)
  const [mode, setMode] = useState<AllowanceMode>('none')
  const [selectedCurrency, setSelectedCurrency] = useState(currency)
  const heading = useRef<HTMLHeadingElement>(null)
  const lastFocusRequest = useRef(0)
  const busy = useRef(false)
  const reload = () => setRevision(value => value + 1)

  useEffect(() => {
    if (active && focusRequest !== lastFocusRequest.current) {
      lastFocusRequest.current = focusRequest
      heading.current?.focus()
    }
  }, [active, focusRequest])

  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    const options = { method: 'GET' as const, signal: controller.signal }
    setSettingsError('')
    setTodayError('')
    accountRequest<AllowanceSettings>(allowanceSettingsPath, options).then(value => {
      if (controller.signal.aborted) return
      const configuration = value.pending ?? value.current
      setSettings(value)
      setMode(configuration.mode)
      setSelectedCurrency(configuration.currency ?? currency)
    }).catch(failure => { if (!controller.signal.aborted) setSettingsError(failureMessage(failure)) })
    accountRequest<AllowanceDay>(allowanceTodayPath, options).then(value => {
      if (!controller.signal.aborted) setToday(value)
    }).catch(failure => { if (!controller.signal.aborted) setTodayError(failureMessage(failure)) })
    return () => controller.abort()
  }, [active, currency, timezone, revision])

  useEffect(() => {
    if (!active || !showHistory || !today) return
    const controller = new AbortController()
    const from = new Date(`${today.localDate}T12:00:00Z`)
    from.setUTCDate(from.getUTCDate() - 6)
    const query = new URLSearchParams({ from: from.toISOString().slice(0, 10), to: today.localDate, currency: today.currency })
    setDays(undefined)
    setHistoryError('')
    accountRequest<{ items: AllowanceDay[] }>(`${allowanceHistoryPath}?${query}`, { method: 'GET', signal: controller.signal }).then(value => {
      if (!controller.signal.aborted) setDays(value.items)
    }).catch(failure => { if (!controller.signal.aborted) setHistoryError(failureMessage(failure)) })
    return () => controller.abort()
  }, [active, showHistory, today, revision])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!settings || busy.current) return
    const data = new FormData(event.currentTarget)
    const amount = mode === 'manual' ? decimalAmountFromInput(String(data.get('dailyAmount') ?? ''), selectedCurrency) : null
    setSaveError('')
    setNotice('')
    if (mode === 'manual' && !amount) {
      setSaveError('Enter a positive daily amount with up to two decimal places.')
      return
    }
    busy.current = true
    setPending(true)
    try {
      const result = await accountRequest<AllowanceSettings>(allowanceSettingsPath, {
        method: 'PUT',
        body: { mode, currency: mode === 'none' ? null : selectedCurrency, dailyAmount: amount,
          rolloverEnabled: mode !== 'none' && data.get('rolloverSelection') === 'on' },
      })
      setSettings(result)
      setNotice(result.pending?.effectiveOn ? `Change scheduled for ${planDate(result.pending.effectiveOn)}.` : 'Allowance settings saved.')
      reload()
    } catch (failure) {
      setSaveError(failureMessage(failure, 'Check your allowance settings.', 'These settings conflict with a saved spending plan. Review your current and scheduled settings, then try again.'))
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  const initial = settings?.pending ?? settings?.current
  return (
    <section className="settings-section allowance-settings" aria-labelledby="allowance-settings-title">
      <h3 id="allowance-settings-title" ref={heading} tabIndex={-1}>Daily allowance</h3>
      <p className="text-muted">Set a daily spending limit. With rollover on, unused allowance can carry into the next eligible day.</p>
      {settingsError && <p className="auth-error" role="alert">{settingsError}{' '}<button className="auth-text-action" onClick={reload}>Retry settings</button></p>}
      {!settings && !settingsError && <p role="status">Loading allowance settings…</p>}
      {settings && <>
        <p className="text-muted"><strong>Current:</strong> <ConfigurationValue value={settings.current} /></p>
        {settings.pending && <p className="plan-note"><strong>Scheduled:</strong> <ConfigurationValue value={settings.pending} /></p>}
        <form className="plan-editor" onSubmit={save} key={JSON.stringify(initial)}>
          <fieldset className="expense-fields" disabled={pending || Boolean(settingsError)}>
            <label>Mode<select value={mode} onChange={event => setMode(event.target.value as AllowanceMode)}>
              {Object.entries(allowanceModeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select></label>
            {mode !== 'none' && <>
              <label>Currency<select value={selectedCurrency} onChange={event => setSelectedCurrency(event.target.value as Currency)}>
                {currencies.map(code => <option key={code}>{code}</option>)}
              </select></label>
              {mode === 'manual' && <label>Daily amount<input name="dailyAmount" inputMode="decimal" required defaultValue={initial?.dailyAmount ?? ''} /></label>}
              <label>Rollover<select name="rolloverSelection" defaultValue={initial?.rolloverEnabled ? 'on' : 'off'}>
                <option value="off">Off</option><option value="on">On</option>
              </select></label>
            </>}
          </fieldset>
          {mode === 'automatic' && <p className="text-muted">Daily Pace calculates your daily allowance automatically. The effective limit appears in Today.</p>}
          <p className="text-muted">Initial setup can apply today. Later changes usually start the next day in your timezone.</p>
          {saveError && <p className="auth-error" role="alert">{saveError}</p>}
          {notice && <p role="status">{notice}</p>}
          <button className="welcome-action welcome-action-primary" disabled={pending || Boolean(settingsError)}>Save allowance</button>
        </form>
      </>}
      {todayError && <p className="auth-error" role="alert">{todayError}{' '}<button className="auth-text-action" onClick={reload}>Retry today</button></p>}
      {today && !todayError && <>
        <div className="plan-note"><strong>Today · {planDate(today.localDate)}</strong><AllowanceAmounts day={today} /></div>
        <details onToggle={event => setShowHistory(event.currentTarget.open)}>
          <summary>Allowance history · Last 7 days</summary>
          {historyError && <p className="auth-error" role="alert">{historyError}{' '}<button className="auth-text-action" onClick={reload}>Retry history</button></p>}
          {!days && !historyError && showHistory && <p role="status">Loading allowance history…</p>}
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
    <div><dt>Base</dt><dd>{day.baseAllowance === null ? '—' : planMoney(day.baseAllowance, day.currency)}</dd></div>
    <div><dt>Carry</dt><dd>{day.rolloverAmount === null ? '—' : planMoney(day.rolloverAmount, day.currency)}</dd></div>
    <div><dt>Limit</dt><dd>{day.dailyLimit === null ? 'No limit' : planMoney(day.dailyLimit, day.currency)}</dd></div>
    <div><dt>Spent</dt><dd>{planMoney(day.spent, day.currency)}</dd></div>
    <div><dt>{over ? 'Over limit' : 'Remaining'}</dt><dd>{day.remaining === null ? '—' : planMoney(over ? day.remaining.slice(1) : day.remaining, day.currency)}</dd></div>
  </dl>
}
