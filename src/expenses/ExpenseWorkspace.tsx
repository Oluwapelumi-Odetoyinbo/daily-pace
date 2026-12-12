import { type FormEvent, useEffect, useRef, useState } from 'react'
import { CategoryIcon, type Category } from '../CategoryPage'
import { failureMessage } from '../auth/accountFlows'
import { accountRequest, ApiError } from '../auth/session'
import {
  calendarToday, currencies, decimalAmount, detailPath, expensePath, formatExpenseAmount,
  parseExpense, paymentMethods, saveExpense, type Currency, type Expense, type ExpenseDraft,
  type ExpensePage, type ExpenseValues, type PaymentMethod,
} from './expenseApi'
import './expenses.css'

const emptyFilters = { Search: '', From: '', To: '', CategoryId: '', Currency: '', PaymentMethod: '' }
const pageSize = 20
const categoryListPath = '/api/categories?type=expense&includeArchived=true'
type Preferences = { currency: Currency; timezone: string }
type Editor = 'new' | Expense

export function ExpenseWorkspace({ visible, editorRequested, clearEditorRequest }: {
  visible: boolean
  editorRequested: boolean
  clearEditorRequest: () => void
}) {
  const [filters, setFilters] = useState(emptyFilters)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<ExpensePage>()
  const [revision, setRevision] = useState(0)
  const [categories, setCategories] = useState<Category[]>()
  const [preferences, setPreferences] = useState<Preferences>()
  const [editor, setEditor] = useState<Editor>()
  const [frozen, setFrozen] = useState<ExpenseDraft>()
  const [conflict, setConflict] = useState(false)
  const [loading, setLoading] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [listError, setListError] = useState('')
  const [setupError, setSetupError] = useState('')
  const [notice, setNotice] = useState('')
  const activeAction = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const invalidRange = Boolean(filters.From && filters.To && filters.From > filters.To)

  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(filters.Search.trim()); setPage(1) }, 300)
    return () => window.clearTimeout(timer)
  }, [filters.Search])

  const query = new URLSearchParams({ Page: String(page), PageSize: String(pageSize) })
  for (const [key, value] of Object.entries({ ...filters, Search: search })) if (value) query.set(key, value)
  const listPath = `${expensePath}?${query}`

  useEffect(() => {
    if (!visible || invalidRange) return
    const controller = new AbortController()
    setLoading(true)
    setResult(undefined)
    setListError('')
    accountRequest<ExpensePage>(listPath, { method: 'GET', signal: controller.signal, parse: parseExpense }).then(data => {
      if (controller.signal.aborted) return
      const finalPage = Math.max(1, Math.ceil(Number(data.totalCount) / Number(data.pageSize)))
      if (page > finalPage) setPage(finalPage)
      else setResult(data)
    }).catch(failure => {
      if (!controller.signal.aborted) setListError(failureMessage(failure))
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [visible, invalidRange, listPath, page, revision])

  useEffect(() => {
    if (!visible) return
    const controller = new AbortController()
    setSetupError('')
    Promise.all([
      accountRequest<Category[]>(categoryListPath, { method: 'GET', signal: controller.signal }),
      accountRequest<Preferences>('/api/users/me/preferences', { method: 'GET', signal: controller.signal }),
    ]).then(([rows, savedPreferences]) => {
      if (!controller.signal.aborted) {
        setCategories(rows)
        setPreferences(savedPreferences)
      }
    }).catch(failure => { if (!controller.signal.aborted) setSetupError(failureMessage(failure)) })
    return () => controller.abort()
  }, [visible, revision])

  useEffect(() => {
    if (visible && editorRequested) {
      setEditor('new')
      setError('')
      setFieldErrors({})
      clearEditorRequest()
    }
  }, [visible, editorRequested, clearEditorRequest])

  useEffect(() => { if (visible && editor) heading.current?.focus() }, [editor, visible])

  async function run(action: () => Promise<void>, handleFailure?: (failure: unknown) => void) {
    if (activeAction.current) return
    activeAction.current = true
    setPending(true)
    setNotice('')
    setError('')
    setFieldErrors({})
    try {
      await action()
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 404) {
        setError('This expense is unavailable. Refreshing your history.')
        setEditor(undefined)
        setRevision(current => current + 1)
      } else if (failure instanceof ApiError && failure.status === 400) {
        setFieldErrors(Object.fromEntries(Object.entries(failure.fields).map(([key, value]) => [key.toLowerCase(), value.join(' ')])))
        setError(failureMessage(failure))
      } else {
        setError(failureMessage(failure, undefined, 'This submission conflicts with an existing expense. Check your history before starting another.'))
      }
      handleFailure?.(failure)
    } finally {
      activeAction.current = false
      setPending(false)
    }
  }

  function openExpense(id: string) {
    void run(async () => setEditor(await accountRequest<Expense>(detailPath(id), { method: 'GET', parse: parseExpense })))
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editor || activeAction.current) return
    if (editor === 'new' && frozen) {
      if (!conflict) submitCreate(frozen)
      return
    }
    const data = new FormData(event.currentTarget)
    const read = (name: string) => String(data.get(name) ?? '').trim()
    const amount = decimalAmount(read('amount'))
    if (!amount) {
      setFieldErrors({ amount: 'Enter a positive amount with up to two decimal places.' })
      return
    }
    const values: ExpenseValues = {
      categoryId: read('categoryId'), amount, expenseDate: read('expenseDate'),
      paymentMethod: read('paymentMethod') as PaymentMethod,
      description: read('description') || null, notes: read('notes') || null,
    }
    if (editor === 'new') {
      submitCreate({ ...values, clientSubmissionId: crypto.randomUUID(), currency: read('currency') as Currency })
    } else {
      void run(async () => {
        await saveExpense(values, editor.id)
        finish('Expense updated.')
      })
    }
  }

  function submitCreate(draft: ExpenseDraft) {
    setFrozen(draft)
    void run(async () => {
      await saveExpense(draft)
      setFrozen(undefined)
      finish('Expense recorded.')
    }, failure => {
      if (failure instanceof ApiError && failure.status === 400) setFrozen(undefined)
      if (failure instanceof ApiError && failure.status === 409) {
        setConflict(true)
        setRevision(current => current + 1)
      }
    })
  }

  function finish(message: string) {
    setEditor(undefined)
    setNotice(message)
    setRevision(current => current + 1)
  }

  function deleteExpense(expense: Expense) {
    if (!window.confirm('Delete this expense from your history?')) return
    void run(async () => {
      await accountRequest<void>(detailPath(expense.id), { method: 'DELETE' })
      finish('Expense deleted.')
    })
  }

  const existing = editor && editor !== 'new' ? editor : undefined
  const initial = existing ?? frozen
  const activeCategories = categories?.filter(category => !category.isArchived) ?? []
  const fieldsDisabled = pending || (editor === 'new' && Boolean(frozen))
  const today = preferences ? calendarToday(preferences.timezone) : undefined
  const maxPage = Math.max(1, Math.ceil(Number(result?.totalCount ?? 0) / Number(result?.pageSize ?? pageSize)))

  function fieldError(name: string) {
    const message = fieldErrors[name.toLowerCase()]
    return message ? <span className="auth-error">{message}</span> : null
  }

  return (
    <section className="expense-workspace" hidden={!visible} aria-labelledby="expense-heading">
      <header className="expense-heading">
        <h1 id="expense-heading">Expenses</h1>
        <button className="welcome-action welcome-action-primary" type="button" disabled={pending}
          onClick={() => { setError(''); setFieldErrors({}); setEditor('new') }}>{frozen ? 'Resume expense' : 'Add expense'}</button>
      </header>
      {setupError && <p className="auth-error" role="alert">{setupError}{' '}
        <button className="auth-text-action" type="button" onClick={() => setRevision(value => value + 1)}>Retry</button>
      </p>}
      {error && <p className="auth-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {editor && (
        <form className="expense-editor" key={existing?.id ?? 'new'} onSubmit={submit}>
          <h2 ref={heading} tabIndex={-1}>{existing ? 'Expense details' : 'Record an expense'}</h2>
          {frozen && !existing && (
            <p role="status">{conflict
              ? 'This submission could not be replayed. Review your history before starting another.'
              : pending ? 'Saving expense…' : 'The save could not be confirmed. Retry to send the same expense without duplicating it.'}</p>
          )}
          {!categories || !preferences ? <p>{setupError ? 'Expense settings are unavailable.' : 'Loading expense settings…'}</p> : (
            <fieldset disabled={fieldsDisabled} className="expense-fields">
              <label>Amount<input name="amount" inputMode="decimal" defaultValue={initial?.amount} required />{fieldError('amount')}</label>
              <label>Currency
                {existing ? <input value={existing.currency} readOnly /> : (
                  <select name="currency" defaultValue={frozen?.currency ?? preferences.currency} required>
                    {currencies.map(code => <option key={code}>{code}</option>)}
                  </select>
                )}
                {fieldError('currency')}
              </label>
              <label>Category<select name="categoryId" required defaultValue={existing?.category.id ?? frozen?.categoryId ?? ''}>
                <option value="" disabled>Select a category</option>
                {existing && !activeCategories.some(category => category.id === existing.category.id) && (
                  <option value={existing.category.id}>{existing.category.name}{existing.category.isArchived ? ' (archived)' : ''}</option>
                )}
                {activeCategories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>{fieldError('categoryId')}</label>
              <label>Date<input name="expenseDate" type="date" max={today} defaultValue={initial?.expenseDate ?? today} required />{fieldError('expenseDate')}</label>
              <label>Payment method<select name="paymentMethod" required defaultValue={initial?.paymentMethod ?? ''}>
                <option value="" disabled>Select a payment method</option>
                {Object.entries(paymentMethods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>{fieldError('paymentMethod')}</label>
              <label>Description (optional)<input name="description" defaultValue={initial?.description ?? ''} maxLength={200} />{fieldError('description')}</label>
              <label className="expense-notes">Notes (optional)<textarea name="notes" defaultValue={initial?.notes ?? ''} maxLength={500} rows={2} />{fieldError('notes')}</label>
            </fieldset>
          )}
          <div className="expense-actions">
            <button className="welcome-action welcome-action-primary" type="submit" disabled={pending || !categories || !preferences || (!existing && conflict)}>
              {pending ? 'Working…' : frozen && !existing ? 'Retry same expense' : existing ? 'Save changes' : 'Save expense'}
            </button>
            <button className="auth-text-action" type="button" disabled={pending} onClick={() => { setEditor(undefined); setError('') }}>Close</button>
            {conflict && !existing && <button className="auth-text-action" type="button" onClick={() => {
              setFrozen(undefined); setConflict(false); setEditor(undefined); setError('')
            }}>Discard conflicting draft</button>}
            {existing && <button className="expense-delete" type="button" disabled={pending} onClick={() => deleteExpense(existing)}>Delete expense</button>}
          </div>
        </form>
      )}
      <div className="expense-history">
        <h2>Expense history</h2>
        <div className="expense-fields expense-filters">
          <label className="expense-notes">Search<input type="search" value={filters.Search} placeholder="Search descriptions or notes"
            onChange={event => setFilters({ ...filters, Search: event.target.value })} /></label>
          <label>From<input type="date" value={filters.From} onChange={event => { setPage(1); setFilters({ ...filters, From: event.target.value }) }} /></label>
          <label>To<input type="date" value={filters.To} onChange={event => { setPage(1); setFilters({ ...filters, To: event.target.value }) }} /></label>
          <label>Category<select value={filters.CategoryId} onChange={event => { setPage(1); setFilters({ ...filters, CategoryId: event.target.value }) }}>
            <option value="">All categories</option>
            {categories?.map(category => <option key={category.id} value={category.id}>{category.name}{category.isArchived ? ' (archived)' : ''}</option>)}
          </select></label>
          <label>Currency<select value={filters.Currency} onChange={event => { setPage(1); setFilters({ ...filters, Currency: event.target.value }) }}>
            <option value="">All currencies</option>
            {currencies.map(code => <option key={code}>{code}</option>)}
          </select></label>
          <label>Payment method<select value={filters.PaymentMethod} onChange={event => { setPage(1); setFilters({ ...filters, PaymentMethod: event.target.value }) }}>
            <option value="">All methods</option>
            {Object.entries(paymentMethods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
        </div>
        {invalidRange ? <p className="auth-error" role="alert">The end date must be on or after the start date.</p> : <>
          {loading && <p role="status">Loading expenses…</p>}
          {listError && <p className="auth-error" role="alert">{listError}{' '}
            <button className="auth-text-action" onClick={() => setRevision(value => value + 1)}>Retry</button>
          </p>}
          {result?.items.length === 0 && <p className="text-muted">No expenses match these filters.</p>}
          {result && result.items.length > 0 && (
            <ul className="expense-records">
              {result.items.map(expense => {
                const category = categories?.find(item => item.id === expense.category.id)
                return (
                  <li key={expense.id}>
                    <button type="button" disabled={pending} onClick={() => openExpense(expense.id)}>
                      <span className="expense-record-icon"><CategoryIcon icon={category?.icon} />
                        {category && <span className="expense-category-dot" style={{ backgroundColor: category.color }} aria-hidden="true" />}
                      </span>
                      <span className="expense-record-label"><strong>{expense.description || expense.category.name}</strong>
                        <span>{expense.category.name}{expense.category.isArchived ? ' (archived)' : ''} · <time dateTime={expense.expenseDate}>{expense.expenseDate}</time></span>
                      </span>
                      <strong className="tabular-nums">{formatExpenseAmount(expense.amount, expense.currency)}</strong>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          {result && maxPage > 1 && <nav className="expense-actions" aria-label="Expense pages">
            <button className="auth-text-action" type="button" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Previous</button>
            <span>Page {page} of {maxPage}</span>
            <button className="auth-text-action" type="button" disabled={page >= maxPage} onClick={() => setPage(value => value + 1)}>Next</button>
          </nav>}
        </>}
      </div>
    </section>
  )
}
