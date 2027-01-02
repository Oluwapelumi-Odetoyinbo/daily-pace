import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { accountRequest, ApiError } from '../auth/session'
import { failureMessage } from '../auth/accountFlows'
import { planDate, planMoney } from '../budgets/spendingPlanApi'
import { currencies, decimalAmountFromInput, serializeExpense, type Currency } from './expenseApi'
import { openingFundPath, openingFundsPath, parseFundingAmounts, readOpeningFunds, type FundingBalance } from './fundingApi'
import { SkeletonBar, SkeletonSection } from '../Skeleton'
import { AllocationBar } from './FundingSourceDetail'

type OpeningDraft = { clientSubmissionId: string; label: string; currency: Currency; amount: string; effectiveOn: string }

export function OpeningFunds({ active, currency, today, revision, onChange }: {
  active: boolean; currency: Currency; today: string; revision: number; onChange?: () => void
}) {
  const [page, setPage] = useState(1)
  const [list, setList] = useState<Awaited<ReturnType<typeof readOpeningFunds>>>()
  const [retry, setRetry] = useState(0)
  const [listError, setListError] = useState('')
  const [editor, setEditor] = useState<'new' | FundingBalance>()
  const [draft, setDraft] = useState<OpeningDraft>()
  const [conflict, setConflict] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const busy = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()

  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    setList(undefined)
    setListError('')
    readOpeningFunds(page, controller.signal).then(result => {
      if (controller.signal.aborted) return
      const last = Math.max(1, Math.ceil(Number(result.totalCount) / Number(result.pageSize)))
      if (page > last) setPage(last)
      else setList(result)
    }).catch(failure => { if (!controller.signal.aborted) setListError(failureMessage(failure)) })
    return () => controller.abort()
  }, [active, page, retry, revision])

  useEffect(() => {
    if (active && editor && !dialog.current?.open) dialog.current?.showModal()
    if ((!active || !editor) && dialog.current?.open) dialog.current.close()
  }, [active, editor])

  async function run(action: () => Promise<void>, conflictMessage?: string, failed?: (reason: unknown) => void) {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setError('')
    try { await action() }
    catch (reason) {
      setError(failureMessage(reason, 'Check the label, amount and available date.', conflictMessage))
      failed?.(reason)
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  function finish(message: string) {
    setEditor(undefined)
    setNotice(message)
    setRetry(value => value + 1)
    onChange?.()
  }

  function create(payload: OpeningDraft) {
    setDraft(payload)
    void run(async () => {
      await accountRequest(openingFundsPath, { method: 'POST', body: payload, serialize: serializeExpense })
      setDraft(undefined)
      setPage(1)
      finish('Opening funds recorded.')
    }, 'This submission conflicts with an existing record. Review the list before starting another.', reason => {
      if (reason instanceof ApiError && reason.status === 400) setDraft(undefined)
      if (reason instanceof ApiError && reason.status === 409) setConflict(true)
    })
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy.current || !editor) return
    if (editor === 'new' && draft) { if (!conflict) create(draft); return }
    const data = new FormData(event.currentTarget)
    const selectedCurrency = editor === 'new' ? data.get('currency') as Currency : editor.currency
    const amount = decimalAmountFromInput(String(data.get('amount') ?? ''), selectedCurrency)
    const label = String(data.get('label') ?? '').trim()
    const effectiveOn = String(data.get('effectiveOn') ?? '')
    if (!amount || !label || !effectiveOn) {
      setError('Enter a label, a positive amount with up to two decimal places, and an available date.')
      return
    }
    if (editor === 'new') create({ clientSubmissionId: crypto.randomUUID(), label, currency: selectedCurrency, amount, effectiveOn })
    else void run(async () => {
      await accountRequest(openingFundPath(editor.source.id), { method: 'PUT', body: { label, amount, effectiveOn }, serialize: serializeExpense })
      finish('Opening funds updated.')
    }, 'These changes conflict with spending or a budget funded from this source.')
  }

  const existing = editor && editor !== 'new' ? editor : undefined
  const lastPage = list ? Math.max(1, Math.ceil(Number(list.totalCount) / Number(list.pageSize))) : 1
  return <section className="expense-history opening-funds" hidden={!active} aria-label="Opening funds">
    <div className="expense-history-heading">
      <h2>Opening funds</h2>
      <button className="auth-text-action" type="button" aria-haspopup="dialog"
        onClick={() => { setError(''); setEditor('new') }}>{draft ? 'Resume opening funds' : 'Add opening funds'}</button>
    </div>
    <p className="text-muted">Money you already have on hand. It stays separate from income received.</p>
    {notice && <p role="status">{notice}</p>}
    {error && !editor && <p role="alert" className="auth-error">{error}</p>}
    {listError ? <p role="alert" className="auth-error">{listError}{' '}
      <button type="button" className="auth-text-action" onClick={() => setRetry(value => value + 1)}>Retry</button>
    </p> : !list ? (
      <SkeletonSection label="Loading opening funds…">
        <ul className="expense-records">
          {[0, 1, 2].map(key => (
            <li key={key} className="skeleton-row-between" style={{ paddingBlock: '.9rem' }}>
              <span>
                <SkeletonBar width="8rem" height=".95rem" radius=".4rem" />
                <SkeletonBar width="5.5rem" height=".7rem" style={{ marginTop: '.4rem' }} />
              </span>
              <SkeletonBar width="6.5rem" height=".95rem" radius=".4rem" />
            </li>
          ))}
        </ul>
      </SkeletonSection>
    )
      : list.items.length === 0 && <p className="text-muted">No opening funds recorded.</p>}
    {list && list.items.length > 0 && <ul className="expense-records">
      {list.items.map(row => <li key={row.source.id}>
        <button type="button" disabled={pending} onClick={() => void run(async () => {
          setEditor(await accountRequest<FundingBalance>(openingFundPath(row.source.id), { method: 'GET', parse: parseFundingAmounts }))
        })}>
          <span className="expense-record-label"><strong>{row.label}</strong>
            <span>{planDate(row.effectiveOn)}{row.archived ? ' · Archived' : ''}</span>
          </span>
          <strong>{planMoney(row.unallocated, row.currency)} unallocated</strong>
        </button>
      </li>)}
    </ul>}
    {lastPage > 1 && <nav className="expense-actions" aria-label="Opening funds pages">
      <button className="auth-text-action" type="button" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Previous</button>
      <span>Page {page} of {lastPage}</span>
      <button className="auth-text-action" type="button" disabled={page >= lastPage} onClick={() => setPage(value => value + 1)}>Next</button>
    </nav>}
    <dialog className="record-dialog" ref={dialog} aria-labelledby={title} onCancel={event => {
      event.preventDefault()
      if (!pending) setEditor(undefined)
    }}>
      {editor && <form className="expense-editor" key={existing?.source.id ?? 'new'} onSubmit={submit}>
        <h2 id={title}>{existing ? existing.label : 'Add opening funds'}</h2>
        {existing && <>
          <div className="funding-hero">
            <p>Remaining</p>
            <strong>{planMoney(existing.remaining, existing.currency)}</strong>
            <span>of {planMoney(existing.amount, existing.currency)} recorded{existing.archived ? ' · Archived' : ''}</span>
          </div>
          <AllocationBar currency={existing.currency} segments={[
            { key: 'spent', label: 'Spent', amount: existing.spent },
            { key: 'reserved', label: 'Reserved for budgets', amount: existing.reserved },
            { key: 'unallocated', label: 'Free to allocate', amount: existing.unallocated },
          ]} />
        </>}
        {error && <p className="auth-error" role="alert">{error}</p>}
        {!existing?.archived && <fieldset className="expense-fields" disabled={pending || Boolean(draft && !existing)}>
          <label>Label<input name="label" required defaultValue={existing?.label ?? draft?.label} /></label>
          <label>Amount<input name="amount" inputMode="decimal" required defaultValue={existing?.amount ?? draft?.amount} /></label>
          {existing ? <p>Currency · {existing.currency}</p> : <label>Currency<select name="currency" defaultValue={draft?.currency ?? currency}>
            {currencies.map(code => <option key={code}>{code}</option>)}
          </select></label>}
          <label>Available from<input name="effectiveOn" type="date" required defaultValue={existing?.effectiveOn ?? draft?.effectiveOn ?? today} /></label>
        </fieldset>}
        <div className="expense-actions">
          {!existing?.archived && <button type="submit" className="welcome-action welcome-action-primary" disabled={pending || (!existing && conflict)}>
            {draft && !existing ? 'Retry same submission' : existing ? 'Save changes' : 'Record opening funds'}
          </button>}
          {existing && !existing.archived && <button type="button" className="expense-delete" disabled={pending} onClick={() => {
            if (!window.confirm(`Archive “${existing.label}”?`)) return
            void run(async () => { await accountRequest(openingFundPath(existing.source.id), { method: 'DELETE' }); finish('Opening funds archived.') },
              'This source still has spending or budget commitments linked to it.')
          }}>Archive</button>}
          {conflict && !existing && <button type="button" className="auth-text-action" onClick={() => {
            setDraft(undefined); setConflict(false); setEditor(undefined)
          }}>Discard conflicting draft</button>}
          <button type="button" className="auth-text-action" disabled={pending} onClick={() => setEditor(undefined)}>Close</button>
        </div>
      </form>}
    </dialog>
  </section>
}
