import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { CategoryIcon, type Category } from '../CategoryPage'
import { failureMessage } from '../auth/accountFlows'
import { accountRequest, ApiError } from '../auth/session'
import { FilterDialog } from '../components/ui/FilterDialog'
import {
  calendarToday, currencies, decimalAmountFromInput, formatExpenseAmount,
  paymentMethods, type Currency,
  type PaymentMethod,
} from './expenseApi'
import { IncomeOverview } from './IncomeOverview'
import { readRecord, readRecords, recordPath, saveRecord, type FinanceRecord, type RecordDraft, type RecordKind, type RecordValues } from './recordApi'
import './expenses.css'

const emptyFilters = { Search: '', From: '', To: '', CategoryId: '', Currency: '', PaymentMethod: '' }
const pageSize = 20
type Preferences = { currency: Currency; timezone: string }
type Editor = 'new' | FinanceRecord

export function ExpenseWorkspace({ visible, editorRequest, clearEditorRequest, transactions = false, kind = 'expense' }: {
  visible: boolean
  editorRequest?: { categoryId?: string }
  clearEditorRequest: () => void
  transactions?: boolean
  kind?: RecordKind
}) {
  const income = kind === 'income'
  const label = income ? 'Income' : 'Expense'
  const headingId = useId()
  const editorId = useId()
  const [filters, setFilters] = useState(emptyFilters)
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<Awaited<ReturnType<typeof readRecords>>>()
  const [revision, setRevision] = useState(0)
  const [categories, setCategories] = useState<Category[]>()
  const [preferences, setPreferences] = useState<Preferences>()
  const [editor, setEditor] = useState<Editor>()
  const [requestedCategoryId, setRequestedCategoryId] = useState<string>()
  const [frozen, setFrozen] = useState<RecordDraft>()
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
  const query = new URLSearchParams({ Page: String(page), PageSize: String(pageSize) })
  for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value)
  const listQuery = query.toString()

  useEffect(() => {
    if (!visible) return
    const controller = new AbortController()
    setLoading(true)
    setResult(undefined)
    setListError('')
    readRecords(kind, new URLSearchParams(listQuery), controller.signal).then(data => {
      if (controller.signal.aborted) return
      const finalPage = Math.max(1, Math.ceil(Number(data.totalCount) / Number(data.pageSize)))
      if (page > finalPage) setPage(finalPage)
      else setResult(data)
    }).catch(failure => {
      if (!controller.signal.aborted) setListError(failureMessage(failure))
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [visible, kind, listQuery, page, revision, filters])

  useEffect(() => {
    if (!visible) return
    const controller = new AbortController()
    setSetupError('')
    Promise.all([
      accountRequest<Category[]>(`/api/categories?type=${kind}&includeArchived=true`, { method: 'GET', signal: controller.signal }),
      accountRequest<Preferences>('/api/users/me/preferences', { method: 'GET', signal: controller.signal }),
    ]).then(([rows, savedPreferences]) => {
      if (!controller.signal.aborted) {
        setCategories(rows)
        setPreferences(savedPreferences)
      }
    }).catch(failure => { if (!controller.signal.aborted) setSetupError(failureMessage(failure)) })
    return () => controller.abort()
  }, [visible, revision, kind])

  useEffect(() => {
    if (visible && editorRequest) {
      setEditor('new')
      setRequestedCategoryId(editorRequest.categoryId)
      setError('')
      setFieldErrors({})
      clearEditorRequest()
    }
  }, [visible, editorRequest, clearEditorRequest])

  useEffect(() => { if (visible && editor && !income) heading.current?.focus() }, [editor, visible, income])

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
        setError(`This ${kind} record is unavailable. Refreshing your history.`)
        setEditor(undefined)
        setRevision(current => current + 1)
      } else if (failure instanceof ApiError && failure.status === 400) {
        setFieldErrors(Object.fromEntries(Object.entries(failure.fields).map(([key, value]) => [key.toLowerCase(), value.join(' ')])))
        setError(failureMessage(failure))
      } else {
        setError(failureMessage(failure, undefined, 'This submission conflicts with an existing record. Check your history before starting another.'))
      }
      handleFailure?.(failure)
    } finally {
      activeAction.current = false
      setPending(false)
    }
  }

  function openExpense(id: string) {
    void run(async () => setEditor(await readRecord(kind, id)))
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
    const currency = editor === 'new' ? read('currency') as Currency : editor.currency
    const amount = decimalAmountFromInput(read('amount'), currency)
    if (!amount) {
      setFieldErrors({ amount: `Enter a positive amount in ${currency} with up to two decimal places, such as 50,000.00.` })
      return
    }
    const values: RecordValues = {
      categoryId: read('categoryId'), amount, recordDate: read(kind + 'Date'),
      paymentMethod: read('paymentMethod') as PaymentMethod,
      description: read('description') || null, notes: read('notes') || null,
    }
    if (editor === 'new') {
      submitCreate({ ...values, clientSubmissionId: crypto.randomUUID(), currency })
    } else {
      void run(async () => {
        await saveRecord(kind, values, editor.id)
        finish(`${label} updated.`)
      })
    }
  }

  function submitCreate(draft: RecordDraft) {
    setFrozen(draft)
    void run(async () => {
      await saveRecord(kind, draft)
      setFrozen(undefined)
      finish(`${label} recorded.`)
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

  function deleteExpense(expense: FinanceRecord) {
    if (!window.confirm(`Delete this ${kind} record from your history?`)) return
    void run(async () => {
      await accountRequest<void>(recordPath(kind, expense.id), { method: 'DELETE' })
      finish(`${label} deleted.`)
    })
  }

  const existing = editor && editor !== 'new' ? editor : undefined
  const initial = existing ?? frozen
  const activeCategories = categories?.filter(category => !category.isArchived) ?? []
  const initialCategoryId = existing?.category.id ?? frozen?.categoryId
    ?? activeCategories.find(category => category.id === requestedCategoryId)?.id ?? ''
  const fieldsDisabled = pending || (editor === 'new' && Boolean(frozen))
  const today = preferences ? calendarToday(preferences.timezone) : undefined
  const maxPage = Math.max(1, Math.ceil(Number(result?.totalCount ?? 0) / Number(result?.pageSize ?? pageSize)))

  function fieldError(name: string) {
    const message = fieldErrors[name.toLowerCase()]
    return message ? <span className="auth-error">{message}</span> : null
  }

  function applyFilters(data: FormData) {
    const read = (key: keyof typeof emptyFilters) => String(data.get(key) ?? '').trim()
    const next = {
      Search: read('Search'), From: read('From'), To: read('To'),
      CategoryId: read('CategoryId'), Currency: read('Currency'), PaymentMethod: read('PaymentMethod'),
    }
    if (next.From && next.To && next.From > next.To) return 'The end date must be on or after the start date.'
    setPage(1)
    setFilters(next)
  }

  return (
    <section className={income ? "expense-workspace income-workspace" : "expense-workspace"} hidden={!visible} aria-labelledby={headingId}>
      <header className="expense-heading">
        <h1 id={headingId}>{transactions ? 'Transactions' : income ? 'Income' : 'Expenses'}</h1>
        {income && <p className="text-muted">Track money you receive</p>}
        <button className="welcome-action welcome-action-primary" type="button" disabled={pending}
          onClick={() => { setError(''); setFieldErrors({}); setRequestedCategoryId(undefined); setEditor('new') }}>{frozen ? `Resume ${kind}` : income ? '+ Add income' : 'Add expense'}</button>
      </header>
      {setupError && <p className="auth-error" role="alert">{setupError}{' '}
        <button className="auth-text-action" type="button" onClick={() => setRevision(value => value + 1)}>Retry</button>
      </p>}
      {error && !(income && editor) && <p className="auth-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {editor && (
        <RecordEditor modal={income} pending={pending} titleId={editorId} onClose={() => setEditor(undefined)}>
        <form className="expense-editor" key={existing?.id ?? 'new'} onSubmit={submit}>
          <h2 ref={heading} id={editorId} tabIndex={-1}>{existing ? `${label} details` : income ? 'Add income' : 'Record an expense'}</h2>
          {income && error && <p className="auth-error" role="alert">{error}</p>}
          {income && setupError && <button className="auth-text-action" type="button" onClick={() => setRevision(value => value + 1)}>Retry loading settings</button>}
          {frozen && !existing && (
            <p role="status">{conflict
              ? 'This submission could not be replayed. Review your history before starting another.'
              : pending ? 'Saving…' : 'The save could not be confirmed. Retry to send the same record without duplicating it.'}</p>
          )}
          {!categories || !preferences ? <p>{setupError ? 'Settings are unavailable.' : 'Loading settings…'}</p> : (
            <fieldset disabled={fieldsDisabled} className="expense-fields">
              <label>Amount<input name="amount" inputMode="decimal" autoComplete="off" defaultValue={initial?.amount} required />{fieldError('amount')}</label>
              <label>Currency
                {existing ? <input value={existing.currency} readOnly /> : (
                  <select name="currency" defaultValue={frozen?.currency ?? preferences.currency} required>
                    {currencies.map(code => <option key={code}>{code}</option>)}
                  </select>
                )}
                {fieldError('currency')}
              </label>
              <label>Category<select key={initialCategoryId} name="categoryId" required defaultValue={initialCategoryId}>
                <option value="" disabled>Select a category</option>
                {existing && !activeCategories.some(category => category.id === existing.category.id) && (
                  <option value={existing.category.id}>{existing.category.name}{existing.category.isArchived ? ' (archived)' : ''}</option>
                )}
                {activeCategories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>{fieldError('categoryId')}</label>
              <label>Date<input name={kind + 'Date'} type="date" max={today} defaultValue={initial?.recordDate ?? today} required />{fieldError(kind + 'Date')}</label>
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
              {pending ? 'Working…' : frozen && !existing ? 'Retry same submission' : existing ? 'Save changes' : `Save ${kind}`}
            </button>
            <button className="auth-text-action" type="button" disabled={pending} onClick={() => { setEditor(undefined); setError('') }}>Close</button>
            {conflict && !existing && <button className="auth-text-action" type="button" onClick={() => {
              setFrozen(undefined); setConflict(false); setEditor(undefined); setError('')
            }}>Discard conflicting draft</button>}
            {existing && <button className="expense-delete" type="button" disabled={pending} onClick={() => deleteExpense(existing)}>Delete {kind}</button>}
          </div>
        </form>
        </RecordEditor>
      )}
      {visible && income && preferences && <IncomeOverview today={today} currency={preferences.currency} revision={revision} />}
      <div className="expense-history">
        <div className="expense-history-heading">
        <h2>{transactions ? 'Transaction history' : `${label} history`}</h2>
        <FilterDialog title={transactions ? 'Filter transactions' : income ? 'Filter income' : 'Filter expenses'}
          appliedCount={Object.values(filters).filter(Boolean).length} onApply={applyFilters}>
          <div className="expense-fields">
          <label className="expense-notes">Search<input type="search" name="Search" defaultValue={filters.Search} placeholder="Search descriptions or notes" /></label>
          <label>From<input type="date" name="From" defaultValue={filters.From} /></label>
          <label>To<input type="date" name="To" defaultValue={filters.To} /></label>
          <label>Category<select name="CategoryId" defaultValue={filters.CategoryId}>
            <option value="">All categories</option>
            {categories?.map(category => <option key={category.id} value={category.id}>{category.name}{category.isArchived ? ' (archived)' : ''}</option>)}
          </select></label>
          <label>Currency<select name="Currency" defaultValue={filters.Currency}>
            <option value="">All currencies</option>
            {currencies.map(code => <option key={code}>{code}</option>)}
          </select></label>
          <label>Payment method<select name="PaymentMethod" defaultValue={filters.PaymentMethod}>
            <option value="">All methods</option>
            {Object.entries(paymentMethods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          </div>
        </FilterDialog>
        </div>
        {transactions && <p className="text-muted">Showing recorded expenses. Open Income to see income history.</p>}
          {loading && <p role="status">Loading {income ? 'income' : 'expenses'}…</p>}
          {listError && <p className="auth-error" role="alert">{listError}{' '}
            <button className="auth-text-action" onClick={() => setRevision(value => value + 1)}>Retry</button>
          </p>}
          {result?.items.length === 0 && <p className="text-muted">{income
            ? Object.values(filters).some(Boolean) ? 'No income matches these filters.' : 'No income recorded yet.'
            : 'No expenses match these filters.'}</p>}
          {result && result.items.length > 0 && (
            <ul className="expense-records">
              {result.items.map(expense => {
                const category = categories?.find(item => item.id === expense.category.id)
                const title = expense.description || (income && expense.label) || expense.category.name
                return (
                  <li key={expense.id}>
                    <button type="button" disabled={pending} onClick={() => openExpense(expense.id)}>
                      <span className="expense-record-icon" aria-hidden="true">{income ? title.charAt(0).toUpperCase() : <CategoryIcon icon={category?.icon} />}
                        {!income && category && <span className="expense-category-dot" style={{ backgroundColor: category.color }} aria-hidden="true" />}
                      </span>
                      <span className="expense-record-label"><strong>{title}</strong>
                        <span>{expense.category.name}{expense.category.isArchived ? ' (archived)' : ''} · <time dateTime={expense.recordDate}>{income ? incomeDateLabel.format(new Date(expense.recordDate + 'T12:00:00Z')) : expense.recordDate}</time></span>
                      </span>
                      <strong className="tabular-nums">{formatExpenseAmount(expense.amount, expense.currency)}</strong>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          {result && maxPage > 1 && <nav className="expense-actions" aria-label={`${label} pages`}>
            <button className="auth-text-action" type="button" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Previous</button>
            <span>Page {page} of {maxPage}</span>
            <button className="auth-text-action" type="button" disabled={page >= maxPage} onClick={() => setPage(value => value + 1)}>Next</button>
          </nav>}
      </div>
    </section>
  )
}

const incomeDateLabel = new Intl.DateTimeFormat('en-NG', { day: 'numeric', month: 'short', timeZone: 'UTC' })

function RecordEditor({ modal, pending, titleId, onClose, children }: {
  modal: boolean
  pending: boolean
  titleId: string
  onClose: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (modal && dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [modal])
  return modal ? <dialog className="income-dialog" ref={dialog} aria-labelledby={titleId} onClose={onClose}
    onCancel={event => { if (pending) event.preventDefault() }}>
    {children}
  </dialog> : <>{children}</>
}
