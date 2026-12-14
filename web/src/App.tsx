import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowUpRight,
  ChartNoAxesColumn,
  Check,
  ChevronDown,
  Columns2,
  CornerDownLeft,
  FileSearch,
  Search,
  X,
} from 'lucide-react'
import { catalog, params, retrieve, type ResponseSet } from './client'
import {
  methods,
  names,
  type Catalog,
  type Filters,
  type Hit,
  type Mode,
  type Source,
} from './types'
import Benchmarks from './Benchmarks'
import './style.css'

const Reader = lazy(() => import('./Reader'))
const views = { search: 'Search', compare: 'Compare', benchmarks: 'Benchmarks' }
type View = keyof typeof views
const about = {
  semantic: 'Cosine similarity between question and passage embeddings.',
  keyword: 'BM25 scores favor uncommon terms shared with the question.',
  hybrid: 'Reciprocal rank fusion rewards pages that place high on both lists.',
}

function currentView(): View {
  const key = location.hash.slice(1)
  return key === 'compare' || key === 'benchmarks' ? key : 'search'
}

function Navigation({ view }: { view: View }) {
  return (
    <header>
      <div className="wrap top">
        <a className="brand" href="./" aria-label="Atlas home">
          <img alt="" width="38" height="38" src="./atlas.svg" />
          Atlas
        </a>
        <nav aria-label="Main">
          {([Search, Columns2, ChartNoAxesColumn] as const).map((Icon, i) => {
            const key = (Object.keys(views) as View[])[i]
            return (
              <a key={key} href={'#' + key} aria-current={key === view ? 'page' : undefined}>
                <Icon />
                {views[key]}
              </a>
            )
          })}
        </nav>
        <a
          className="repo"
          href="https://github.com/shreyvrj/atlas"
          target="_blank"
          rel="noreferrer"
          aria-label="View source on GitHub"
        >
          GitHub <ArrowUpRight size={16} />
        </a>
      </div>
    </header>
  )
}

type Option = [string, string]
function Picker({
  value,
  label,
  options,
  choose,
}: {
  value: string
  label: string
  options: Option[]
  choose: (val: string) => void
}) {
  const title = options.find(([k]) => k === value)?.[1] || label
  return (
    <label className="picker" data-active={!!value}>
      <span>{title}</span>
      <ChevronDown size={14} />
      <select aria-label={label} value={value} onChange={(e) => choose(e.target.value)}>
        {options.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )
}

function SearchBand({
  collection,
  query,
  filters,
  submit,
}: {
  collection: Catalog
  query: string
  filters: Filters
  submit: (q: string, f: Filters) => void
}) {
  const [draft, edit] = useState(query)
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => edit(query), [query])
  const many = (key: 'mission' | 'year') =>
    Array.from(new Set(collection.documents.map((d) => d[key])))
  const filter = (key: keyof Filters, val: string) =>
    submit(query, { ...filters, [key]: val ? (key === 'kind' ? val : Number(val)) : undefined })
  const run = () => {
    if (draft.trim()) submit(draft.trim(), filters)
  }
  const pages = collection.documents.reduce((sum, d) => sum + d.pages, 0)
  return (
    <section className="searchBand" aria-label="Archive search">
      <div className="wrap band">
        <div className="earth" aria-hidden="true" />
        <div className="formArea">
          <div className="collection">
            <h1>Apollo archive</h1>
            <span>
              {collection.documents.length} documents <b>·</b> {pages.toLocaleString('en-US')} pages
            </span>
          </div>
          <form
            role="search"
            className="searchBox"
            onSubmit={(e) => {
              e.preventDefault()
              run()
            }}
          >
            <Search className="glass" size={21} />
            <textarea
              ref={input}
              rows={1}
              aria-label="Search the archive"
              maxLength={240}
              value={draft}
              placeholder="Search Apollo mission records"
              onChange={(e) => edit(e.target.value.replaceAll('\n', ' '))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  run()
                }
              }}
            />
            {draft && (
              <button
                type="button"
                className="icon clear"
                aria-label="Clear search"
                onClick={() => {
                  edit('')
                  input.current?.focus()
                }}
              >
                <X />
              </button>
            )}
            <button
              disabled={!draft.trim()}
              type="submit"
              className="searchButton"
              aria-label="Submit search"
            >
              <span>Search</span>
              <CornerDownLeft size={16} />
              <Search className="smallSearch" />
            </button>
          </form>
          <div className="filters">
            <Picker
              label="Mission"
              value={String(filters.mission || '')}
              choose={(v) => filter('mission', v)}
              options={[
                ['', 'All missions'],
                ...many('mission').map((m): Option => [String(m), 'Apollo ' + m]),
              ]}
            />
            <Picker
              label="Year"
              value={String(filters.year || '')}
              choose={(v) => filter('year', v)}
              options={[
                ['', 'All years'],
                ...many('year').map((y): Option => [String(y), String(y)]),
              ]}
            />
            <Picker
              label="Document type"
              value={filters.kind || ''}
              choose={(v) => filter('kind', v)}
              options={[
                ['', 'All types'],
                ['report', 'Mission report'],
                ['press', 'Press kit'],
              ]}
            />
            {Object.values(filters).some(Boolean) ? (
              <button className="reset" onClick={() => submit(query, {})}>
                <X size={14} />
                Reset filters
              </button>
            ) : (
              <Picker
                label="Examples"
                value=""
                choose={(v) => {
                  if (v) {
                    edit(v)
                    submit(v, {})
                  }
                }}
                options={[['', 'Examples'], ...collection.examples.map((s): Option => [s, s])]}
              />
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

function excerpt(text: string, query: string) {
  const words = new Set(
    (query.toLowerCase().match(/[a-z]{4,}/g) || []).filter(
      (w) =>
        ![
          'what',
          'when',
          'where',
          'which',
          'from',
          'apollo',
          'were',
          'have',
          'with',
          'into',
          'that',
          'would',
          'does',
          'their',
          'this',
          'long',
          'after',
        ].includes(w),
    ),
  )
  const terms = [...words].filter((w) => text.toLowerCase().includes(w))
  if (!terms.length) return text
  const regex = new RegExp('\\b(' + terms.join('|') + ')\\b', 'ig')
  const i = text.search(regex)
  const start = i > 115 ? text.lastIndexOf(' ', i - 45) : 0
  const clip = start > 0 ? '…' + text.slice(start) : text
  return clip.split(regex).map((part, n) => (n % 2 ? <mark key={n}>{part}</mark> : part))
}

function Result({
  hit,
  source,
  mode,
  index,
  pick,
  active,
  query,
}: {
  hit: Hit
  source: Source
  mode: Mode
  index: number
  pick: () => void
  active: boolean
  query: string
}) {
  const score = hit.score.toFixed(mode === 'hybrid' ? 4 : 3)
  return (
    <button onClick={pick} className="hit" aria-pressed={active}>
      <span className="rank">{String(index + 1).padStart(2, '0')}</span>
      <span className="entry">
        <span className="citation">
          <strong>{source.title}</strong>
          <span className="page">p. {hit.page}</span>
        </span>
        <span className="excerpt">{excerpt(hit.text, query)}</span>
        <span className="hitMeta">
          <span>{source.year}</span>
          <span title={about[mode]}>
            {mode === 'semantic' ? 'Cosine' : mode === 'keyword' ? 'BM25' : 'RRF'} <b>{score}</b>
          </span>
          {active && (
            <span className="matched">
              <Check size={14} />
              Selected
            </span>
          )}
        </span>
      </span>
    </button>
  )
}

function Workspace({ collection }: { collection: Catalog }) {
  const [view, setView] = useState(currentView)
  const url = new URLSearchParams(location.search)
  const [query, setQuery] = useState(url.get('q')?.trim().slice(0, 240) || collection.examples[0])
  const [filters, setFilters] = useState<Filters>({
    mission: Number(url.get('mission')) || undefined,
    kind: url.get('kind') || undefined,
    year: Number(url.get('year')) || undefined,
  })
  const [mode, setMode] = useState<Mode>('semantic')
  const [selected, select] = useState(0)
  const [matches, setMatches] = useState<ResponseSet>()
  const [progress, setProgress] = useState('Searching the archive…')
  const [failed, fail] = useState(false)
  const [attempt, retry] = useState(0)
  const source = (id: string) => collection.documents.find((doc) => doc.id === id)!
  const submit = (q: string, f: Filters) => {
    setQuery(q)
    setFilters(f)
    select(0)
    if (view === 'benchmarks') location.hash = 'compare'
    const qs =
      q === collection.examples[0] && !Object.values(f).some(Boolean) ? '' : '?' + params(q, f)
    history.replaceState(null, '', location.pathname + qs + location.hash)
  }
  useEffect(() => {
    const change = () => {
      setView(currentView())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  useEffect(() => {
    let active = true
    setMatches(undefined)
    fail(false)
    setProgress('Searching the archive…')
    retrieve(collection, query, filters, (message) => {
      if (active) setProgress(message)
    })
      .then((result) => {
        if (active) {
          setMatches(result)
          if (result.fallback) setMode('keyword')
        }
      })
      .catch(() => {
        if (active) fail(true)
      })
    return () => {
      active = false
    }
  }, [query, filters, collection, attempt])
  const current = matches?.ranking[mode] || [],
    hit = current[selected]
  const pick = (method: Mode, i: number) => {
    setMode(method)
    select(i)
    if (view === 'compare') location.hash = 'search'
    if (window.matchMedia('(max-width: 820px)').matches)
      requestAnimationFrame(() =>
        document.querySelector('.reader')?.scrollIntoView({ block: 'start' }),
      )
  }
  const empty = (method: Mode) => (
    <div className="empty">
      <FileSearch />
      <h3>{method === 'keyword' ? 'No matching terms' : 'No matching documents'}</h3>
      <p>
        {Object.values(filters).some(Boolean)
          ? 'Try a wider selection of dates or missions.'
          : 'Try a different phrase or a mission name.'}
      </p>
      {Object.values(filters).some(Boolean) && (
        <button onClick={() => submit(query, {})}>Reset filters</button>
      )}
    </div>
  )
  const resultList = (method: Mode) =>
    matches!.ranking[method].map((item, i) => (
      <Result
        key={item.id}
        hit={item}
        source={source(item.doc)}
        index={i}
        mode={method}
        query={query}
        pick={() => pick(method, i)}
        active={view === 'search' && i === selected}
      />
    ))
  return (
    <div className="shell">
      <Navigation view={view} />
      {view === 'benchmarks' ? (
        <Benchmarks run={(q) => submit(q, {})} source={source} />
      ) : (
        <>
          <SearchBand collection={collection} query={query} filters={filters} submit={submit} />
          {matches?.fallback && (
            <div role="alert" className="fallback">
              The semantic model didn’t load. Showing keyword results.{' '}
              <button onClick={() => retry(attempt + 1)}>Retry</button>
            </div>
          )}
          {failed ? (
            <div className="empty" role="alert">
              <h2>Search unavailable</h2>
              <p>Check your connection and try again.</p>
              <button onClick={() => retry(attempt + 1)}>Retry</button>
            </div>
          ) : !matches ? (
            <div className="load" role="status">
              {progress}
            </div>
          ) : view === 'compare' && !matches.fallback ? (
            <main className="wrap comparison">
              {methods.map((method) => (
                <section key={method} aria-label={names[method] + ' ranking'}>
                  <h2>{names[method]}</h2>
                  <p>{about[method]}</p>
                  <div className="rows">
                    {matches.ranking[method].length ? resultList(method) : empty(method)}
                  </div>
                </section>
              ))}
            </main>
          ) : (
            <main className={'wrap workspace' + (!hit ? ' noMatch' : '')}>
              <section className="results" aria-label="Ranked results">
                <div className="resultHeader">
                  <h2>
                    Results <span>{current.length}</span>
                  </h2>
                  <Picker
                    value={mode}
                    label="Search method"
                    options={(matches.fallback ? (['keyword'] as const) : methods).map((m) => [
                      m,
                      names[m],
                    ])}
                    choose={(v) => {
                      setMode(v as Mode)
                      select(0)
                    }}
                  />
                </div>
                <div className="rows" key={mode + query}>
                  {current.length ? resultList(mode) : empty(mode)}
                </div>
              </section>
              {hit && (
                <Suspense
                  fallback={
                    <div className="load" role="status">
                      Opening scan…
                    </div>
                  }
                >
                  <Reader key={hit.id} hit={hit} source={source(hit.doc)} />
                </Suspense>
              )}
            </main>
          )}
        </>
      )}
    </div>
  )
}

function App() {
  const [index, set] = useState<Catalog>()
  const [error, showError] = useState(false)
  useEffect(() => {
    catalog()
      .then(set)
      .catch(() => showError(true))
  }, [])
  if (error)
    return (
      <div className="empty">
        <h1>Archive unavailable</h1>
        <button onClick={() => location.reload()}>Reload</button>
      </div>
    )
  return index ? (
    <Workspace collection={index} />
  ) : (
    <div role="status" className="load">
      Opening archive…
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
