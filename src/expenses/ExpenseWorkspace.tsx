import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Banknote, ChevronLeft, CreditCard, Landmark, Plus, Smartphone, Wallet, type LucideIcon } from 'lucide-react'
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
import { IncomeSourceDetails } from './IncomeSourceDetails'
import { FundingPicker, exceedsFunding } from './FundingPicker'
import { fundingLabel, recordedFunding, type FundingOption, type FundingSource } from './fundingApi'
import { FundingSourceDetail } from './FundingSourceDetail'
import { OpeningFunds } from './OpeningFunds'
import { readIncomeSource, type ExpenseSource } from './expenseSources'
import { readRecord, readRecords, recordPath, saveRecord, type FinanceRecord, type RecordDraft, type RecordKind, type RecordPage, type RecordValues } from './recordApi'
import { readTransactions, type HistoryRecord } from './transactionApi'
import { TransactionFilterOptions } from './TransactionFilterOptions'
import './expenses.css'

const emptyFilters = { Search: '', From: '', To: '', CategoryId: '', Currency: '', PaymentMethod: '', Type: '', IncomeSourceId: '' }
const pageSize = 20
type Preferences = { currency: Currency; timezone: string }
type Editor = 'new' | FinanceRecord

export function ExpenseWorkspace({ visible, editorRequest, clearEditorRequest, transactions = false, kind: workspaceKind = 'expense', historyRequest = 0, financeRevision = 0, onRecordChange, filterRequest, onViewLinkedExpenses }: {
  visible: boolean
  editorRequest?: { categoryId?: string }
  clearEditorRequest?: () => void
  transactions?: boolean
  kind?: RecordKind
  historyRequest?: number
  financeRevision?: number
  onRecordChange?: () => void
  filterRequest?: { categoryId?: string; from?: string; to?: string; currency?: string; type?: RecordKind; incomeSourceId?: string; nonce: number } | null
  onViewLinkedExpenses?: (incomeId: string) => void
}) {
  const headingId = useId()
  const editorId = useId()
  const sourceNameHintId = useId()
  const [filters, setFilters] = useState(emptyFilters)
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<RecordPage<HistoryRecord>>()
  const [revision, setRevision] = useState(0)
  const [categories, setCategories] = useState<Category[]>()
  const [preferences, setPreferences] = useState<Preferences>()
  const [editor, setEditor] = useState<Editor>()
  const existing = editor && editor !== 'new' ? editor : undefined
  const kind = existing?.kind ?? workspaceKind
  const income = kind === 'income'
  const label = income ? 'Income' : 'Expense'
  const historyName = transactions ? 'transactions' : income ? 'income' : 'expenses'
  const [editing, setEditing] = useState(false)
  const [editorCollapsed, setEditorCollapsed] = useState(false)
  const [requestedCategoryId, setRequestedCategoryId] = useState<string>()
  const [formVersion, setFormVersion] = useState(0)
  const [formCurrency, setFormCurrency] = useState<Currency>()
  const [fundingDetail, setFundingDetail] = useState<FundingSource>()
  const [formDate, setFormDate] = useState<string>()
  const [sourceChoice, setSourceChoice] = useState<FundingOption | null>()
  const [formAmount, setFormAmount] = useState<string>()
  const [linkedSources, setLinkedSources] = useState<Record<string, ExpenseSource>>({})
  const [frozen, setFrozen] = useState<RecordDraft>()
  const frozenSource = useRef<FundingOption | null | undefined>(undefined)
  const [conflict, setConflict] = useState(false)
  const [loading, setLoading] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [listError, setListError] = useState('')
  const [setupError, setSetupError] = useState('')
  const [notice, setNotice] = useState('')
  const activeAction = useRef(false)
  const dirty = useRef(false)
  const editorTrigger = useRef<HTMLElement | null>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const historyHeading = useRef<HTMLHeadingElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const handledHistory = useRef(historyRequest)
  const handledFilter = useRef(0)
  const query = new URLSearchParams({ Page: String(page), PageSize: String(pageSize) })
  for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value)
  const listQuery = query.toString()
  const createOpen = editor === 'new' && !editorCollapsed
  const needsSetup = visible || createOpen

  useEffect(() => {
    if (!visible) return
    const controller = new AbortController()
    setLoading(true)
    setResult(undefined)
    setListError('')
    const request = transactions
      ? readTransactions(listQuery, controller.signal)
      : readRecords(workspaceKind, new URLSearchParams(listQuery), controller.signal)
    request.then(data => {
      if (controller.signal.aborted) return
      const finalPage = Math.max(1, Math.ceil(Number(data.totalCount) / Number(data.pageSize)))
      if (page > finalPage) setPage(finalPage)
      else setResult(data)
    }).catch(failure => {
      if (!controller.signal.aborted) setListError(failureMessage(failure))
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [visible, workspaceKind, transactions, listQuery, page, revision, financeRevision, filters])

  const detailSourceId = existing?.incomeSourceId
  useEffect(() => {
    if (!visible || income) return
    const ids = new Set(transactions ? [] : result?.items.flatMap(record => record.incomeSourceId ? [record.incomeSourceId] : []))
    if (detailSourceId) ids.add(detailSourceId)
    const controller = new AbortController()
    void Promise.allSettled([...ids].map(async id => {
      const summary = await readIncomeSource(id, controller.signal)
      if (!controller.signal.aborted) setLinkedSources(current => ({ ...current, [id]: summary }))
    }))
    return () => controller.abort()
  }, [visible, income, transactions, result, detailSourceId])

  useEffect(() => {
    if (!needsSetup) return
    const controller = new AbortController()
    const options = { method: 'GET' as const, signal: controller.signal }
    const getCategories = (type: RecordKind) => accountRequest<Category[]>(`/api/categories?type=${type}&includeArchived=true`, options)
    setSetupError('')
    Promise.all([
      transactions ? Promise.all([getCategories('income'), getCategories('expense')]).then(groups => groups.flat()) : getCategories(workspaceKind),
      accountRequest<Preferences>('/api/users/me/preferences', options),
    ]).then(([rows, savedPreferences]) => {
      if (!controller.signal.aborted) {
        setCategories(rows)
        setPreferences(savedPreferences)
      }
    }).catch(failure => { if (!controller.signal.aborted) setSetupError(failureMessage(failure)) })
    return () => controller.abort()
  }, [needsSetup, revision, workspaceKind, transactions])

  useEffect(() => {
    if (historyRequest !== handledHistory.current) {
      handledHistory.current = historyRequest
      setEditing(false)
      setEditor(current => {
        if (current && current !== 'new') {
          dirty.current = false
          return undefined
        }
        return current
      })
      setEditorCollapsed(true)
    }
  }, [historyRequest])

  // Analytics category drill-down: apply the same filters to history once.
  useEffect(() => {
    if (!filterRequest || filterRequest.nonce === handledFilter.current) return
    handledFilter.current = filterRequest.nonce
    setFilters({
      ...emptyFilters,
      From: filterRequest.from ?? '', To: filterRequest.to ?? '',
      CategoryId: filterRequest.categoryId ?? '', Currency: filterRequest.currency ?? '',
      Type: filterRequest.type ?? '', IncomeSourceId: filterRequest.incomeSourceId ?? '',
    })
    setEditor(undefined)
    setPage(1)
  }, [filterRequest])

  useEffect(() => {
    if (editorRequest && !pending) {
      clearEditorRequest?.()
      if (editor && dirty.current && (editor !== 'new' || !frozen) && !window.confirm(`Discard unsaved ${kind} changes?`)) {
        setEditorCollapsed(false)
        return
      }
      const trigger = document.activeElement
      editorTrigger.current = trigger instanceof HTMLElement && trigger !== document.body ? trigger : addButton.current
      setEditor('new')
      setEditorCollapsed(false)
      setRequestedCategoryId(editorRequest.categoryId)
      setError('')
      setFieldErrors({})
      resetEditorFields()
    }
  }, [editorRequest, clearEditorRequest, editor, frozen, kind, pending])

  const editorOpen = createOpen || (visible && !editorCollapsed)
  useEffect(() => {
    if (editor && editorOpen && (editor === 'new' || editing)) heading.current?.focus()
  }, [editor, editorOpen, formVersion, editing])

  function resetEditorFields() {
    dirty.current = false
    setFormCurrency(undefined)
    setFormDate(undefined)
    setFormAmount(undefined)
    setSourceChoice(undefined)
    setFormVersion(value => value + 1)
  }

  function closeEditor() {
    if (editor && editor !== 'new' && editing) {
      if (dirty.current && !window.confirm(`Discard unsaved ${kind} changes?`)) return
      setEditing(false)
      setError('')
      resetEditorFields()
      return
    }
    if (dirty.current && (editor !== 'new' || !frozen) && !window.confirm(`Discard unsaved ${kind} changes?`)) return
    setEditor(undefined)
    setEditing(false)
    setError('')
    resetEditorFields()
    restoreFocus()
  }

  function closeDetail() {
    if (editing && dirty.current && !window.confirm(`Discard unsaved ${kind} changes?`)) return
    setEditing(false)
    setEditor(undefined)
    setError('')
    resetEditorFields()
    restoreFocus()
  }

  function restoreFocus() {
    requestAnimationFrame(() => {
      const trigger = editorTrigger.current
      if (trigger?.isConnected && trigger.getClientRects().length) trigger.focus()
      else (addButton.current ?? historyHeading.current)?.focus()
    })
  }

  async function run(action: () => Promise<void>, handleFailure?: (failure: unknown) => void, conflictMessage?: string) {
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
        setError('This record is unavailable. Refreshing your history.')
        setEditor(undefined)
        setRevision(current => current + 1)
      } else if (failure instanceof ApiError && failure.status === 400) {
        setFieldErrors(Object.fromEntries(Object.entries(failure.fields).map(([key, value]) => [key.toLowerCase(), value.join(' ')])))
        setError(failureMessage(failure))
      } else {
        setError(failureMessage(failure, undefined, conflictMessage ?? 'This submission conflicts with an existing record. Check your history before starting another.'))
      }
      handleFailure?.(failure)
    } finally {
      activeAction.current = false
      setPending(false)
    }
  }

  function openRecord(record: HistoryRecord, trigger: HTMLButtonElement) {
    if (dirty.current && (editor !== 'new' || !frozen) && !window.confirm(`Discard unsaved ${kind} changes?`)) return
    void run(async () => {
      setEditor(await readRecord(record.kind, record.id))
      setEditing(false)
      editorTrigger.current = trigger
      resetEditorFields()
      setEditorCollapsed(false)
    })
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
    const recordDate = read(kind + 'Date')
    if (!income && sourceChoice && (sourceChoice.currency !== currency
      || (sourceChoice.effectiveOn && sourceChoice.effectiveOn > recordDate)
      || (sourceChoice.month && sourceChoice.month !== recordDate.slice(0, 7)))) {
      setFieldErrors({ incomesourceid: 'Choose funding that matches the expense date and currency, or choose No funding source.' })
      return
    }
    const values: RecordValues = {
      categoryId: read('categoryId'), amount, recordDate,
      paymentMethod: read('paymentMethod') as PaymentMethod,
      description: read('description') || null, notes: read('notes') || null,
    }
    if (income) values.sourceName = read('sourceName') || null
    if (!income && sourceChoice !== undefined) {
      if (sourceChoice) values[sourceChoice.field] = sourceChoice.id
      else if (editor !== 'new') {
        values.incomeSourceId = null
        values.openingFundsId = null
        values.budgetId = null
      }
    }
    if (editor === 'new') {
      frozenSource.current = sourceChoice
      submitCreate({ ...values, clientSubmissionId: crypto.randomUUID(), currency })
    } else {
      void run(async () => {
        const saved = await saveRecord(kind, values, editor.id)
        finish(`${label} updated.`, saved)
      }, undefined, income && recordDate !== editor.recordDate
        ? 'The new income date conflicts with a linked expense. Use a date on or before the expense date, or change its income source first.'
        : undefined)
    }
  }

  function submitCreate(draft: RecordDraft) {
    setFrozen(draft)
    void run(async () => {
      await saveRecord(kind, draft)
      setFrozen(undefined)
      finish(`${label} recorded.`)
    }, failure => {
      if (failure instanceof ApiError && failure.status === 400) {
        setFormCurrency(draft.currency)
        setFormDate(draft.recordDate)
        setSourceChoice(frozenSource.current)
        dirty.current = true
        setFrozen(undefined)
      }
      if (failure instanceof ApiError && failure.status === 409) {
        setConflict(true)
        setRevision(current => current + 1)
      }
    })
  }

  function finish(message: string, saved?: FinanceRecord) {
    if (saved) {
      setEditor(saved)
      setEditing(false)
      resetEditorFields()
      setNotice(message)
      setRevision(current => current + 1)
      onRecordChange?.()
      return
    }
    setEditor(undefined)
    setEditing(false)
    resetEditorFields()
    restoreFocus()
    setNotice(message)
    setRevision(current => current + 1)
    onRecordChange?.()
  }

  function deleteExpense(expense: FinanceRecord) {
    if (!window.confirm(`Delete this ${kind} record from your history?`)) return
    void run(async () => {
      await accountRequest<void>(recordPath(kind, expense.id), { method: 'DELETE' })
      finish(`${label} deleted.`)
    }, undefined, income
      ? 'This income is linked to one or more expenses. Remove or change their income source before deleting this record.'
      : undefined)
  }

  const showDetail = Boolean(existing)
  const editorModal = editor === 'new' || editing
  const initial = existing ?? frozen
  const activeCategories = categories?.filter(category => !category.isArchived && (!transactions || category.type === kind)) ?? []
  const initialCategoryId = existing?.category.id ?? frozen?.categoryId
    ?? activeCategories.find(category => category.id === requestedCategoryId)?.id ?? ''
  const fieldsDisabled = pending || (editor === 'new' && Boolean(frozen))
  const today = preferences ? calendarToday(preferences.timezone) : undefined
  const sourceCurrency = existing?.currency ?? frozen?.currency ?? formCurrency ?? preferences?.currency
  const sourceDate = formDate ?? initial?.recordDate ?? today ?? ''
  const originalFunding = existing && recordedFunding(existing.funding, existing.incomeSourceId, existing.currency)
  const linkedIncome = existing?.incomeSourceId && linkedSources[existing.incomeSourceId]
  const selectedSource = editor === 'new' && frozen ? frozenSource.current
    : sourceChoice !== undefined ? sourceChoice
      : originalFunding && linkedIncome && !existing?.funding ? { ...originalFunding, label: linkedIncome.label } : originalFunding
  const typedAmount = sourceCurrency && decimalAmountFromInput(formAmount ?? initial?.amount ?? '', sourceCurrency)
  const overspending = typedAmount && sourceChoice && exceedsFunding(typedAmount, sourceChoice.available)
  const appliedCount = Object.values(filters).filter(Boolean).length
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
      Type: transactions ? read('Type') : '',
      IncomeSourceId: transactions ? read('IncomeSourceId') : '',
    }
    if (next.From && next.To && next.From > next.To) return 'The end date must be on or after the start date.'
    setPage(1)
    setFilters(next)
  }

  const detailCategory = categories?.find(item => item.id === existing?.category.id)
  const detailSourceLabel = fundingLabel(existing?.funding) ?? (existing?.incomeSourceId
    ? linkedSources[existing.incomeSourceId]?.label ?? result?.items.find(row => row.id === existing.id && row.kind === existing.kind
      && row.incomeSourceId === existing.incomeSourceId)?.incomeSourceLabel
    : undefined)
  const planScreen = !showDetail && (!income || !transactions)
  const incomeScreen = income && !transactions && planScreen
  const expenseScreen = planScreen && !income && !transactions
  const filterFields = (
    <div className="expense-fields">
      <label className="expense-notes">Search<input type="search" name="Search" defaultValue={filters.Search}
        placeholder={transactions ? 'Search descriptions, notes or source names' : 'Search descriptions or notes'} /></label>
      <label>From<input type="date" name="From" defaultValue={filters.From} /></label>
      <label>To<input type="date" name="To" defaultValue={filters.To} /></label>
      {transactions ? <TransactionFilterOptions categories={categories} filters={filters} /> : <>
      <label>Category<select name="CategoryId" defaultValue={filters.CategoryId}>
        <option value="">All categories</option>
        {categories?.map(category => <option key={category.id} value={category.id}>{category.name}{category.isArchived ? ' (archived)' : ''}</option>)}
      </select></label>
      <label>Currency<select name="Currency" defaultValue={filters.Currency}>
        <option value="">All currencies</option>
        {currencies.map(code => <option key={code}>{code}</option>)}
      </select></label>
      </>}
      <label>Payment method<select name="PaymentMethod" defaultValue={filters.PaymentMethod}>
        <option value="">All methods</option>
        {Object.entries(paymentMethods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
    </div>
  )

  function openCreateEditor() {
    setEditorCollapsed(false)
    if (editor && editorCollapsed) return
    if (!income && editor === 'new') { heading.current?.focus(); return }
    if (!income && dirty.current && !window.confirm('Discard unsaved expense changes?')) return
    editorTrigger.current = addButton.current
    setError('')
    setFieldErrors({})
    setRequestedCategoryId(undefined)
    setEditor('new')
    resetEditorFields()
  }

  return (
    <section className={[
      'expense-workspace',
      planScreen && 'record-plan-screen',
      incomeScreen && 'income-workspace',
    ].filter(Boolean).join(' ')} hidden={!visible} aria-labelledby={showDetail && existing ? headingId : 'dash-page-title'}>
      {showDetail && existing ? (
        <ExpenseDetail headingId={headingId} record={existing} category={detailCategory} sourceLabel={detailSourceLabel}
          income={income} backLabel={transactions ? 'Transactions' : income ? 'Income' : 'Expenses'} pending={pending}
          notice={notice} error={editing ? '' : error}
          onBack={closeDetail} onEdit={() => { setEditorCollapsed(false); setEditing(true); setError(''); setFieldErrors({}) }}
          onDelete={() => deleteExpense(existing)}
          onOpenFunding={setFundingDetail} onViewLinkedExpenses={onViewLinkedExpenses} />
      ) : <>
      {setupError && !(editor && editorModal && !editorCollapsed) && <p className="auth-error" role="alert">{setupError}{' '}
        <button className="auth-text-action" type="button" onClick={() => setRevision(value => value + 1)}>Retry</button>
      </p>}
      {error && !(editor && editorModal && !editorCollapsed) && <p className="auth-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {visible && incomeScreen && preferences && <IncomeOverview today={today} currency={preferences.currency} revision={revision} />}
      {planScreen && (
        <div className="income-history-header">
          <h2 ref={historyHeading} tabIndex={-1}>{transactions ? 'Transaction history' : `${label} history`}</h2>
          <FilterDialog title={transactions ? 'Filter transactions' : income ? 'Filter income' : 'Filter expenses'}
            triggerLabel="Filter" appliedCount={appliedCount} onApply={applyFilters}
            onClear={() => { setPage(1); setFilters({ ...emptyFilters }) }}>{filterFields}</FilterDialog>
        </div>
      )}
      <div className={planScreen ? 'income-history-panel' : 'expense-history'}>
          {loading && !result && !listError && (
            <RecordHistorySkeleton label={transactions ? 'Loading transaction history' : `Loading ${historyName}…`} />
          )}
          {listError && <p className="auth-error" role="alert">{listError}{' '}
            <button className="auth-text-action" onClick={() => setRevision(value => value + 1)}>Retry</button>
          </p>}
          {result?.items.length === 0 && <p className="text-muted">{appliedCount
            ? `No ${historyName} ${income ? 'matches' : 'match'} these filters.`
            : `No ${historyName} recorded yet.`}</p>}
          {result && result.items.length > 0 && (
            <ul className="expense-records">
              {result.items.map(expense => {
                const received = expense.kind === 'income'
                const category = categories?.find(item => item.id === expense.category.id)
                const sourceLabel = received ? expense.label?.trim() : undefined
                const categoryName = expense.category.name
                const title = (sourceLabel && sourceLabel.toLowerCase() !== categoryName.toLowerCase() ? sourceLabel : undefined)
                  || expense.description?.trim() || expense.sourceName?.trim() || sourceLabel || categoryName
                const showsCategory = title.toLowerCase() !== categoryName.toLowerCase()
                const allocation = fundingLabel(expense.funding) ?? (expense.incomeSourceId
                  ? expense.incomeSourceLabel ?? linkedSources[expense.incomeSourceId]?.label : undefined)
                const icon = expense.category.icon ?? category?.icon
                const color = expense.category.color ?? category?.color
                return (
                  <li key={`${expense.kind}:${expense.id}`}>
                    <button type="button" disabled={pending} onClick={event => openRecord(expense, event.currentTarget)}>
                      <span className="expense-record-icon" aria-hidden="true"><CategoryIcon icon={icon} />
                        {(transactions || !received) && color && <span className="expense-category-dot" style={{ backgroundColor: color }} aria-hidden="true" />}
                      </span>
                      <span className="expense-record-label"><strong>{title}</strong>
                        <span>{showsCategory ? `${categoryName}${expense.category.isArchived ? ' (archived)' : ''} · ` : expense.category.isArchived ? 'Archived category · ' : ''}
                          <time dateTime={expense.recordDate}>{recordDateLabel.format(new Date(`${expense.recordDate}T12:00:00Z`))}</time></span>
                        {!received && (allocation || expense.incomeSourceId) && <span>{allocation ? `Paid from: ${allocation}` : 'Linked income source'}</span>}
                      </span>
                      <strong className="tabular-nums" data-income={received ? true : undefined}>
                        {transactions && <><span className="sr-only">{received ? 'Income ' : 'Expense '}</span><span aria-hidden="true">{received ? '+' : '−'}</span></>}
                        {formatExpenseAmount(expense.amount, expense.currency)}
                      </strong>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          {result && maxPage > 1 && <nav className="expense-actions" aria-label={transactions ? 'Transaction pages' : `${label} pages`}>
            <button className="auth-text-action" type="button" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Previous</button>
            <span>Page {page} of {maxPage}</span>
            <button className="auth-text-action" type="button" disabled={page >= maxPage} onClick={() => setPage(value => value + 1)}>Next</button>
          </nav>}
      </div>
      {(incomeScreen || expenseScreen) && (
        <button className="income-create" ref={addButton} type="button" disabled={pending}
          aria-haspopup={editorCollapsed && existing && expenseScreen ? undefined : 'dialog'}
          onClick={openCreateEditor}><Plus size={18} aria-hidden="true" />
          {editorCollapsed && editor && editor !== 'new' ? 'Resume editing' : frozen || (editorCollapsed && editor)
            ? `Resume ${kind}` : income ? 'Add income' : 'Add expense'}</button>
      )}
      </>}
      {fundingDetail && <FundingSourceDetail source={fundingDetail} revision={financeRevision}
        onClose={() => setFundingDetail(undefined)}
        onViewLinkedExpenses={onViewLinkedExpenses ? id => { setFundingDetail(undefined); onViewLinkedExpenses(id) } : undefined} />}
      {editor && (editor === 'new' || editing) && (
        <div hidden={editorCollapsed}>
        <RecordEditor modal={editorModal} portal={editor === 'new' || editing} open={editorOpen} pending={pending} titleId={editorId} onClose={closeEditor}>
        <form className="expense-editor" key={formVersion} onSubmit={submit} onChange={() => { dirty.current = true }}>
          <h2 ref={heading} id={editorId} tabIndex={-1}>{existing ? `Edit ${kind}` : income ? 'Add income' : 'Add expense'}</h2>
          {editorModal && error && <p className="auth-error" role="alert">{error}</p>}
          {editorModal && setupError && <p className="auth-error" role="alert">{setupError}{' '}
            <button className="auth-text-action" type="button" onClick={() => setRevision(value => value + 1)}>Retry</button>
          </p>}
          {frozen && !existing && (
            <p role="status">{conflict
              ? 'This submission could not be replayed. Review your history before starting another.'
              : pending ? 'Saving…' : 'The save could not be confirmed. Retry to send the same record without duplicating it.'}</p>
          )}
          {!categories || !preferences ? <p>{setupError ? 'Settings are unavailable.' : 'Loading settings…'}</p> : (
            <fieldset disabled={fieldsDisabled} className="expense-fields">
              <label>Amount<input name="amount" inputMode="decimal" autoComplete="off" defaultValue={initial?.amount}
                onChange={event => setFormAmount(event.currentTarget.value)} required />{fieldError('amount')}</label>
              <label>Currency
                {existing ? <input value={existing.currency} readOnly /> : (
                  <select name="currency" defaultValue={frozen?.currency ?? preferences.currency} required
                    onChange={event => setFormCurrency(event.currentTarget.value as Currency)}>
                    {currencies.map(code => <option key={code}>{code}</option>)}
                  </select>
                )}
                {fieldError('currency')}
              </label>
              <label>Category<select name="categoryId" required defaultValue={initialCategoryId}>
                <option value="" disabled>Select a category</option>
                {existing && !activeCategories.some(category => category.id === existing.category.id) && (
                  <option value={existing.category.id}>{existing.category.name}{existing.category.isArchived ? ' (archived)' : ''}</option>
                )}
                {activeCategories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>{fieldError('categoryId')}</label>
              <label>Date<input name={kind + 'Date'} type="date" max={today} defaultValue={initial?.recordDate ?? today} required
                onChange={event => setFormDate(event.currentTarget.value)} />{fieldError(kind + 'Date')}</label>
              <label>Payment method<select name="paymentMethod" required defaultValue={initial?.paymentMethod ?? ''}>
                <option value="" disabled>Select a payment method</option>
                {Object.entries(paymentMethods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>{fieldError('paymentMethod')}</label>
              {income && <label>Received from (optional)
                <input name="sourceName" defaultValue={initial?.sourceName ?? ''} maxLength={100} aria-describedby={sourceNameHintId} />
                <span id={sourceNameHintId} className="text-muted">For example, a gift sender, an employer, or a client.</span>
                {fieldError('sourceName')}
              </label>}
              {!income && sourceCurrency && <>
                <FundingPicker key={`${sourceCurrency}:${sourceDate.slice(0, 7)}`} currency={sourceCurrency} date={sourceDate}
                  value={selectedSource} onChange={source => {
                    setSourceChoice(source)
                    dirty.current = true
                    setFieldErrors(current => ({ ...current, incomesourceid: '', budgetid: '', openingfundsid: '' }))
                  }} />
                {fieldError('incomeSourceId')}{fieldError('budgetId')}{fieldError('openingFundsId')}
                {overspending && <p className="text-muted expense-notes" role="status">This exceeds the remaining funding shown. You can still record the expense.</p>}
              </>}
              <label>Description (optional)<input name="description" defaultValue={initial?.description ?? ''} maxLength={200} />{fieldError('description')}</label>
              <label className="expense-notes">Notes (optional)<textarea name="notes" defaultValue={initial?.notes ?? ''} maxLength={500} rows={2} />{fieldError('notes')}</label>
            </fieldset>
          )}
          <div className="expense-actions">
            <button className="welcome-action welcome-action-primary" type="submit" disabled={pending || !categories || !preferences || (!existing && conflict)}>
              {pending ? 'Working…' : frozen && !existing ? 'Retry same submission' : existing ? 'Save changes' : `Save ${kind}`}
            </button>
            <button className="auth-text-action" type="button" disabled={pending} onClick={closeEditor}>{existing ? 'Cancel' : 'Close'}</button>
            {conflict && !existing && <button className="auth-text-action" type="button" onClick={() => {
              setFrozen(undefined); setConflict(false); setEditor(undefined); setError('')
            }}>Discard conflicting draft</button>}
          </div>
        </form>
        </RecordEditor>
        </div>
      )}
      {incomeScreen && preferences && today && <OpeningFunds active={visible && !showDetail} currency={preferences.currency}
        today={today} revision={financeRevision} onChange={onRecordChange} />}
    </section>
  )
}

const recordDateLabel = new Intl.DateTimeFormat('en-NG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const paymentIcons: Record<string, LucideIcon> = {
  cash: Banknote, card: CreditCard, bank_transfer: Landmark, mobile_money: Smartphone, other: Wallet,
}

function RecordHistorySkeleton({ label }: { label: string }) {
  return (
    <div className="income-skeleton-history" aria-busy="true">
      <p className="income-sr" role="status">{label}</p>
      <ul className="expense-records income-skeleton-list">
      {[0, 1, 2].map(key => (
        <li key={key} className="income-skeleton-row">
          <span className="income-skeleton-icon" />
          <span className="income-skeleton-lines">
            <span className="income-skeleton-bar" data-w="history-title" />
            <span className="income-skeleton-bar" data-w="history-detail" />
          </span>
          <span className="income-skeleton-bar" data-w="history-amount" />
        </li>
      ))}
      </ul>
    </div>
  )
}

function ExpenseDetail({ headingId, record, category, sourceLabel, income = false, backLabel, pending, notice, error, onBack, onEdit, onDelete, onOpenFunding, onViewLinkedExpenses }: {
  headingId: string
  record: FinanceRecord
  category?: Category
  sourceLabel?: string | null
  income?: boolean
  backLabel: string
  pending: boolean
  notice: string
  error: string
  onBack: () => void
  onEdit: () => void
  onDelete: () => void
  onOpenFunding?: (source: FundingSource) => void
  onViewLinkedExpenses?: (incomeId: string) => void
}) {
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => { back.current?.focus() }, [record.id])
  const categoryName = record.category.name
  const incomeLabel = income ? record.label?.trim() : undefined
  const title = (incomeLabel && incomeLabel.toLowerCase() !== categoryName.toLowerCase() ? incomeLabel : undefined)
    || record.description?.trim() || incomeLabel || categoryName
  const showCategory = title.toLowerCase() !== categoryName.toLowerCase()
  const receivedFrom = record.sourceName?.trim()
  const showReceived = Boolean(receivedFrom && receivedFrom.toLowerCase() !== title.toLowerCase())
  const PaymentIcon = paymentIcons[record.paymentMethod] ?? Wallet
  const paidFrom = !income ? (sourceLabel?.trim() || 'Not assigned') : undefined
  const hasFacts = Boolean(!income || showReceived || record.notes?.trim())
  return (
    <article className="expense-detail">
      <button className="expense-detail-back" type="button" ref={back} onClick={onBack} aria-label={`Back to ${backLabel}`}>
        <ChevronLeft size={18} aria-hidden="true" />
      </button>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <div className="expense-detail-summary">
        <div className="expense-detail-identity">
          <span className="expense-record-icon" aria-hidden="true">
            {category ? <CategoryIcon icon={category.icon} size={22} /> : title.charAt(0).toUpperCase()}
            {category && <span className="expense-category-dot" style={{ backgroundColor: category.color }} />}
          </span>
          <div>
            <h2 id={headingId}>{title}</h2>
            {showCategory && <p className="expense-detail-kicker">{record.category.name}{record.category.isArchived ? ' · Archived' : ''}</p>}
            {!showCategory && record.category.isArchived && <p className="expense-detail-kicker">Archived category</p>}
          </div>
        </div>
        <p className="expense-detail-amount">{formatExpenseAmount(record.amount, record.currency)}</p>
        <div className="expense-detail-meta">
          <time dateTime={record.recordDate}>{recordDateLabel.format(new Date(`${record.recordDate}T12:00:00Z`))}</time>
          <span className="expense-detail-pill"><PaymentIcon size={15} aria-hidden="true" /><span className="sr-only">Payment method </span>{paymentMethods[record.paymentMethod] ?? record.paymentMethod}</span>
        </div>
      </div>
      {(hasFacts || paidFrom) && <dl className="expense-detail-facts">
        {paidFrom && <div><dt>Paid from</dt><dd>{record.funding?.source && onOpenFunding
          ? <button type="button" className="funding-link" onClick={() => onOpenFunding(record.funding!.source!)}>{paidFrom}</button>
          : paidFrom}</dd></div>}
        {showReceived && <div><dt>Received from</dt><dd>{receivedFrom}</dd></div>}
        {record.notes?.trim() && <div className="expense-detail-note"><dt>Notes</dt><dd>{record.notes}</dd></div>}
      </dl>}
      {income && <IncomeSourceDetails key={record.id} id={record.id} onViewLinkedExpenses={onViewLinkedExpenses} />}
      <div className="expense-detail-actions">
        <button className="welcome-action welcome-action-primary" type="button" disabled={pending} onClick={onEdit}>Edit {income ? 'income' : 'expense'}</button>
        <button className="expense-delete" type="button" disabled={pending} onClick={onDelete}>Delete {income ? 'income' : 'expense'}</button>
      </div>
    </article>
  )
}

function RecordEditor({ modal, portal, open, pending, titleId, onClose, children }: {
  modal: boolean
  portal: boolean
  open: boolean
  pending: boolean
  titleId: string
  onClose: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) element.showModal()
    if (!open && element.open) element.close()
  }, [modal, open])
  if (!modal) return <>{children}</>
  const content = <dialog className="record-dialog" ref={dialog} aria-labelledby={titleId}
    onCancel={event => {
      event.preventDefault()
      if (!pending) onClose()
    }}>
    {children}
  </dialog>
  return portal ? createPortal(content, document.body) : content
}
