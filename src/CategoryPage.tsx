import {
  Briefcase, Bus, Coins, CreditCard, Ellipsis, Film, Fuel, Gift, GraduationCap,
  HeartHandshake, HeartPulse, House, Laptop, Plane, Repeat, ShoppingBag,
  ShoppingBasket, Smartphone, Sparkles, Star, Store, Tag, TrendingUp,
  Undo2, Users, Utensils, Wallet, Zap, type LucideIcon,
} from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { failureMessage } from './auth/accountFlows'
import { accountRequest, ApiError } from './auth/session'
import { SkeletonBar, SkeletonSection } from './Skeleton'

const icons = {
  utensils: Utensils, bus: Bus, 'shopping-basket': ShoppingBasket, fuel: Fuel,
  smartphone: Smartphone, house: House, zap: Zap, 'heart-pulse': HeartPulse,
  'graduation-cap': GraduationCap, 'shopping-bag': ShoppingBag, film: Film,
  'heart-handshake': HeartHandshake, users: Users, repeat: Repeat, plane: Plane,
  'credit-card': CreditCard, sparkles: Sparkles, ellipsis: Ellipsis, briefcase: Briefcase,
  store: Store, laptop: Laptop, wallet: Wallet, gift: Gift, 'trending-up': TrendingUp,
  star: Star, 'undo-2': Undo2, coins: Coins, tag: Tag,
} satisfies Record<string, LucideIcon>

type CategoryType = 'expense' | 'income'
export type Category = {
  id: string
  name: string
  type: CategoryType
  icon: string
  color: string
  isSystem: boolean
  isArchived: boolean
  createdAt: string
  updatedAt: string
}

const path = '/api/categories'
const categoryPath = (id: string) => `${path}/${encodeURIComponent(id)}`
export function CategoryIcon({ icon, size = 19 }: { icon?: string; size?: number }) {
  const Icon = icon && Object.hasOwn(icons, icon) ? icons[icon as keyof typeof icons] : Tag
  return <Icon size={size} aria-hidden="true" />
}
const buttonStyle = 'rounded-action border border-current px-4 py-2 text-sm font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50'

export function CategoryPage({ accountId }: { accountId: string }) {
  return <CategoryManager key={accountId} />
}

function CategoryManager() {
  const [categories, setCategories] = useState<Category[]>()
  const [type, setType] = useState<CategoryType>('expense')
  const [archived, setArchived] = useState(false)
  const [editor, setEditor] = useState<Category | 'new'>()
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const busy = useRef(false)
  const editorHeading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadError('')
    accountRequest<Category[]>(path + '?includeArchived=true').then(list => {
      if (active) setCategories(list)
    }).catch(failure => {
      if (active) setLoadError(failureMessage(failure))
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [revision])

  useEffect(() => { if (editor) editorHeading.current?.focus() }, [editor])

  async function run(action: () => Promise<void>, reconcile = false) {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setError('')
    setNotice('')
    try {
      await action()
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 403) setError('Shared categories can’t be changed.')
      else if (failure instanceof ApiError && failure.status === 404) setError('This category is unavailable. The list is being refreshed.')
      else setError(failureMessage(failure, undefined, 'That name is already in use, including shared and archived categories.'))
      if (reconcile || (failure instanceof ApiError && failure.status === 404)) setRevision(value => value + 1)
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editor) return
    const data = new FormData(event.currentTarget)
    const name = String(data.get('name')).trim()
    if (!name) {
      setError('Enter a category name.')
      return
    }
    const body = { name, icon: String(data.get('icon')), color: String(data.get('color')) }
    void run(async () => {
      const creating = editor === 'new'
      const saved = creating
        ? await accountRequest<Category>(path, { method: 'POST', body: { ...body, type: data.get('type') } })
        : await accountRequest<Category>(categoryPath(editor.id), { method: 'PUT', body })
      setType(saved.type)
      setArchived(saved.isArchived)
      setEditor(undefined)
      setNotice(creating ? 'Category created.' : 'Category saved.')
      setRevision(value => value + 1)
    }, true)
  }

  function changeArchive(category: Category) {
    const action = category.isArchived ? 'restore' : 'archive'
    const impact = category.isArchived
      ? 'It will be available for future entries again.'
      : 'It will disappear from future selections. Past entries will keep the category.'
    if (!window.confirm(`${category.isArchived ? 'Restore' : 'Archive'} “${category.name}”? ${impact}`)) return
    void run(async () => {
      await accountRequest<Category>(categoryPath(category.id) + '/' + action, { method: 'PATCH' })
      setNotice(category.isArchived ? 'Category restored.' : 'Category archived.')
      setRevision(value => value + 1)
    }, true)
  }

  const selected = categories?.filter(category => category.type === type && category.isArchived === archived)
  const controlsDisabled = pending || loading
  const edited = editor === 'new' ? undefined : editor

  return (
    <main className="pace-dashboard px-5 py-8 sm:px-8">
      <div className="mx-auto grid max-w-3xl gap-6">
        <header className="grid gap-2">
          <Link className="auth-text-action w-fit" to="/dashboard">Back to dashboard</Link>
          <h1 className="font-display text-4xl font-extrabold tracking-tight">Categories</h1>
          <p className="text-muted">Organize expenses and income with shared and custom categories.</p>
        </header>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2" role="group" aria-label="Category type">
            {(['expense', 'income'] as const).map(value => (
              <button className={buttonStyle + (type === value ? ' bg-ink text-page' : '')} type="button" key={value}
                aria-pressed={value === type} disabled={pending} onClick={() => setType(value)}>{value === 'expense' ? 'Expense' : 'Income'}</button>
            ))}
          </div>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={archived} disabled={pending} onChange={event => setArchived(event.currentTarget.checked)} />
            Archived only
          </label>
          <button className="welcome-action welcome-action-primary px-5" type="button" disabled={controlsDisabled}
            onClick={() => { setEditor('new'); setError('') }}>Add category</button>
        </div>
        {error && <p className="auth-error" role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {editor && (
          <form className="auth-form rounded-card border border-[var(--dash-line)] bg-surface p-5" onSubmit={submit} key={edited?.id ?? 'new'}>
            <h2 className="font-display text-2xl font-bold" ref={editorHeading} tabIndex={-1}>{edited ? 'Edit category' : 'Add category'}</h2>
            <label className="register-field">Name<input className="auth-field px-4" name="name" required maxLength={60} defaultValue={edited?.name} /></label>
            {edited ? <p>Type <strong className="capitalize">{edited.type}</strong></p> : (
              <label className="register-field">Type<select className="auth-field px-4" name="type" defaultValue={type}>
                <option value="expense">Expense</option><option value="income">Income</option>
              </select></label>
            )}
            <label className="register-field">Icon<select className="auth-field px-4 capitalize" name="icon" defaultValue={edited && Object.hasOwn(icons, edited.icon) ? edited.icon : 'tag'}>
              {Object.keys(icons).map(icon => <option key={icon} value={icon}>{icon.replaceAll('-', ' ')}</option>)}
            </select></label>
            <label className="register-field">Color<input name="color" type="color" defaultValue={edited?.color ?? '#176B4E'} /></label>
            <div className="flex flex-wrap gap-3">
              <button className="welcome-action welcome-action-primary px-5" disabled={controlsDisabled}>Save category</button>
              <button className={buttonStyle} type="button" disabled={pending} onClick={() => { setEditor(undefined); setError('') }}>Cancel</button>
            </div>
          </form>
        )}
        {loading && !selected && (
          <SkeletonSection label="Loading categories…">
            <ul className="divide-y divide-[var(--dash-line)] border-y border-[var(--dash-line)]">
              {[0, 1, 2, 3, 4].map(key => (
                <li className="flex items-center gap-3 py-3" key={key}>
                  <SkeletonBar width="2.5rem" height="2.5rem" radius="50%" />
                  <span className="min-w-0 flex-1">
                    <SkeletonBar width="8rem" height=".95rem" radius=".4rem" />
                    <SkeletonBar width="4.5rem" height=".7rem" style={{ marginTop: '.4rem' }} />
                  </span>
                </li>
              ))}
            </ul>
          </SkeletonSection>
        )}
        {loadError && <p className="auth-error" role="alert">{loadError}{' '}
          <button className="auth-text-action" type="button" onClick={() => setRevision(value => value + 1)}>Retry</button>
        </p>}
        {!loading && !loadError && selected?.length === 0 && <p className="text-muted">No {archived ? 'archived' : 'active'} {type} categories.</p>}
        {selected && selected.length > 0 && (
          <ul className="divide-y divide-[var(--dash-line)] border-y border-[var(--dash-line)]">
            {selected.map(category => {
              return (
                <li className="flex flex-wrap items-center gap-3 py-3" key={category.id}>
                  <span className="grid size-10 shrink-0 place-items-center rounded-full border border-[var(--dash-line)]" aria-hidden="true">
                    <CategoryIcon icon={category.icon} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-bold">{category.name}</span>
                    <span className="flex items-center gap-2 text-sm text-muted">
                      <span className="size-2 rounded-full" style={{ backgroundColor: category.color }} aria-hidden="true" />
                      {category.isSystem ? 'Shared' : 'Custom'}{category.isArchived && ' · Archived'}
                    </span>
                  </span>
                  {!category.isSystem && (
                    <div className="flex gap-3">
                      <button className="auth-text-action" type="button" disabled={controlsDisabled} aria-label={`Edit ${category.name}`}
                        onClick={() => void run(async () => { setEditor(await accountRequest<Category>(categoryPath(category.id))) })}>Edit</button>
                      <button className="auth-text-action" type="button" disabled={controlsDisabled} aria-label={`${category.isArchived ? 'Restore' : 'Archive'} ${category.name}`}
                        onClick={() => changeArchive(category)}>{category.isArchived ? 'Restore' : 'Archive'}</button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </main>
  )
}
