import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowUpRight, Filter, Loader2, Microscope, Search, X } from 'lucide-react';
import BookCard from '@/components/BookCard';
import Seo from '@/components/Seo';
import type { Book, ResourceFormat } from '@/types/index';
import { RESEARCH_SOURCES, searchAcademicResearch, type ResearchProviderStatus } from '@/services/bookService';
import { recordRecentSearch, useLocalUserState } from '@/lib/local-user';
import { getAccessMode } from '@/lib/access';
import { researchFormats, researchFacets, matchesResearchRow } from '@/lib/research-results';
import { readCacheEntry, writeCacheEntry } from '@/lib/storage-manager';

const CACHE_KEY = 'research-v2';
const CACHE_TTL = 20 * 60 * 1000;
const PAGE_SIZE = 12;
const TOPICS = ['Nepal education', 'climate adaptation', 'renewable energy', 'public health', 'neural networks', 'soil microbiome'];
const FORMATS: ResourceFormat[] = ['pdf', 'xml', 'text', 'html', 'epub', 'package', 'audio', 'video'];
const FORMAT_LABELS: Record<string, string> = { pdf: 'PDF', xml: 'XML', text: 'Text', html: 'Web text', epub: 'EPUB', package: 'Dataset / files', audio: 'Audio', video: 'Video' };
type AccessFilter = 'all' | 'read' | 'download' | 'none';
type Order = 'relevance' | 'newest' | 'oldest';
type FilterKey = 'source' | 'format' | 'access' | 'year' | 'order' | 'saved';
const FILTER_KEYS: FilterKey[] = ['source', 'format', 'access', 'year', 'order', 'saved'];
type ProviderState = Record<string, ResearchProviderStatus>;
interface CacheEntry { results: Book[]; timestamp: number; }
interface SearchState { query: string; results: Book[]; providers: ProviderState; loading: boolean; cached: boolean; error: boolean; }

interface ResearchPageProps {
  onBookClick: (book: Book) => void;
  onRead: (book: Book) => void;
  onResultsChange: (books: Book[]) => void;
}

const initialProviders = (): ProviderState => Object.fromEntries(RESEARCH_SOURCES.map(source => [source, 'pending']));
const emptySearch = (query: string): SearchState => ({ query, results: [], providers: initialProviders(), loading: query.length >= 2, cached: false, error: false });
const cacheKey = (query: string) => 'q:' + query.toLowerCase();
const getCache = () => readCacheEntry<Record<string, CacheEntry>>('page', CACHE_KEY, CACHE_TTL) || {};
function readCache(query: string): Book[] | null {
  try {
    const entry = getCache()[cacheKey(query)];
    return entry && Date.now() - entry.timestamp <= CACHE_TTL && Array.isArray(entry.results) ? entry.results : null;
  } catch { return null; }
}
function writeCache(query: string, results: Book[]) {
  try {
    const next = { ...getCache(), [cacheKey(query)]: { results, timestamp: Date.now() } };
    const fresh = Object.fromEntries(Object.entries(next).filter(([, entry]) => Date.now() - entry.timestamp <= CACHE_TTL)
      .sort((a, b) => b[1].timestamp - a[1].timestamp).slice(0, 16));
    writeCacheEntry('page', CACHE_KEY, fresh, CACHE_TTL);
  } catch { /* Search remains usable without storage. */ }
}
// Retain the compact image-card layout. Citation/source actions belong in the
// detail page; reader access is the single primary card action.
const ResearchPaperCard = React.memo(function ResearchPaperCard({ book, query, onBookClick, onRead }: { book: Book; query: string; onBookClick: (book: Book) => void; onRead: (book: Book) => void }) {
  return <div className="min-w-0" data-research-paper={book.id}>
    <BookCard book={book} variant="compact" researchResult onClick={onBookClick} onRead={onRead} searchQuery={query} />
  </div>;
});
const sortSelectClass = 'h-9 rounded-lg border border-bit-border bg-bit-bg px-2 text-xs text-bit-text focus:outline-none focus:border-bit-accent';
const formatCount = (value: number) => new Intl.NumberFormat('en').format(value);
const filterChipClass = (active: boolean) => `rounded-full border px-3 py-1.5 text-[10px] font-mono uppercase tracking-widest transition-all ${active ? 'border-bit-accent bg-bit-accent text-white' : 'border-bit-border bg-bit-panel/30 text-bit-muted hover:border-bit-accent/35 hover:text-bit-text'}`;
const filterRowLabelClass = 'inline-flex items-center gap-2 text-[10px] font-mono font-bold uppercase tracking-[0.22em] text-bit-muted';
const ResearchPage: React.FC<ResearchPageProps> = ({ onBookClick, onRead, onResultsChange }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get('q')?.trim() || '';
  const [draft, setDraft] = useState(query);
  const [search, setSearch] = useState<SearchState>(() => emptySearch(query));
  const [attempt, setAttempt] = useState(0);
  // Keep result refinements in the URL so opening a paper and coming back
  // restores the search, not just the search term. Defaults remain clean.
  const source = RESEARCH_SOURCES.find(item => item === searchParams.get('source')) || 'all';
  const format: ResourceFormat | 'all' = FORMATS.find(item => item === searchParams.get('format')) || 'all';
  const accessParam = searchParams.get('access');
  const access: AccessFilter = accessParam === 'read' || accessParam === 'download' || accessParam === 'none' ? accessParam : 'all';
  const orderParam = searchParams.get('order');
  const order: Order = orderParam === 'newest' || orderParam === 'oldest' ? orderParam : 'relevance';
  const yearParam = searchParams.get('year') || '';
  const year = /^\d{1,4}$/.test(yearParam) ? yearParam : 'all';
  const savedOnly = searchParams.get('saved') === '1';
  const requestedLimit = Number(searchParams.get('limit'));
  const limit = Number.isSafeInteger(requestedLimit) && requestedLimit >= PAGE_SIZE ? Math.min(requestedLimit, 600) : PAGE_SIZE;

  const { state: user } = useLocalUserState();
  const savedIds = useMemo(() => new Set(user.savedBooks.map(book => book.id)), [user.savedBooks]);
  const callback = useRef(onResultsChange);
  callback.current = onResultsChange;
  const activeSearch = search.query === query ? search : emptySearch(query);
  const { results, providers, loading, cached, error } = activeSearch;
  const searchStarted = query.length >= 2;

  function setOption(key: FilterKey | 'limit', value: string, defaultValue: string) {
    setSearchParams(previous => {
      const next = new URLSearchParams(previous);
      if (value === defaultValue) next.delete(key); else next.set(key, value);
      if (FILTER_KEYS.includes(key as FilterKey)) next.delete('limit');
      return next;
    }, { replace: true });
  }
  function resetFilters() {
    setSearchParams(previous => {
      const next = new URLSearchParams(previous);
      FILTER_KEYS.forEach(key => next.delete(key));
      next.delete('limit');
      return next;
    }, { replace: true });
  }
  useEffect(() => { setDraft(query); }, [query]);
  useEffect(() => {
    const controller = new AbortController();
    if (query.length < 2) {
      setSearch(emptySearch(query)); callback.current([]); return () => controller.abort();
    }
    const cachedResults = readCache(query);
    const base = { ...emptySearch(query), results: cachedResults || [], cached: !!cachedResults };
    setSearch(base); callback.current(base.results);
    let lastProviders = base.providers;
    void searchAcademicResearch(query, controller.signal, progress => {
      if (controller.signal.aborted) return;
      lastProviders = progress.providers;
      // Retain cached entries only while their provider is pending or unavailable.
      const retained = (cachedResults || []).filter(book => lastProviders[book.source || ''] !== 'complete' && !progress.results.some(item => item.id === book.id));
      const next = [...progress.results, ...retained];
      setSearch({ ...base, results: next, providers: lastProviders, cached: retained.length > 0 });
      callback.current(next);
    }).then(fresh => {
      if (controller.signal.aborted) return;
      const unavailable = Object.values(lastProviders).filter(status => status === 'unavailable').length;
      const retained = (cachedResults || []).filter(book => lastProviders[book.source || ''] === 'unavailable' && !fresh.some(item => item.id === book.id));
      const useCache = retained.length > 0;
      const next = [...fresh, ...retained];
      setSearch({ query, results: next, providers: lastProviders, loading: false, cached: useCache, error: unavailable === RESEARCH_SOURCES.length });
      callback.current(next);
      if (unavailable === 0 || (!cachedResults && fresh.length)) writeCache(query, fresh);
    }).catch(() => {
      if (!controller.signal.aborted) setSearch(previous => ({ ...previous, loading: false, error: true }));
    });
    return () => controller.abort();
  }, [query, attempt]);

  const enriched = useMemo(() => results.map(book => ({ book, formats: researchFormats(book), access: getAccessMode(book) })), [results]);
  const selection = useMemo(() => ({ source, format, access, year, savedOnly, savedIds }), [source, format, access, year, savedOnly, savedIds]);
  const facets = useMemo(() => researchFacets(enriched, selection, RESEARCH_SOURCES, FORMATS), [enriched, selection]);
  const availableYears = facets.years;
  const filtered = useMemo(() => {
    const matches = enriched.filter(row => matchesResearchRow(row, selection));
    return order === 'relevance' ? matches : matches.slice().sort((a,b) => {
      if (!a.book.year) return b.book.year ? 1 : 0;
      if (!b.book.year) return -1;
      return order === 'newest' ? b.book.year - a.book.year : a.book.year - b.book.year;
    });
  }, [enriched, selection, order]);
  const shown = filtered.slice(0, limit);

  const savedMatches = enriched.filter(row => matchesResearchRow(row, selection, 'saved') && savedIds.has(row.book.id)).length;
  const filteredReadable = filtered.filter(row => row.access === 'read').length;
  const filteredPdf = filtered.filter(row => row.formats.includes('pdf')).length;
  const statsReadable = enriched.filter(row => row.access === 'read').length;
  const statsPdfXml = enriched.filter(row => row.formats.includes('pdf') || row.formats.includes('xml')).length;
  const hasPdf = enriched.some(row => row.formats.includes('pdf'));
  const hasXml = enriched.some(row => row.formats.includes('xml'));
  const completed = Object.values(providers).filter(status => status !== 'pending').length;
  const unavailable = Object.values(providers).filter(status => status === 'unavailable').length;
  const filtersActive = source !== 'all' || format !== 'all' || access !== 'all' || year !== 'all' || savedOnly || order !== 'relevance';
  const runSearch = (value: string) => {
    const trimmed = value.trim();
    if (trimmed.length < 2) return;
    recordRecentSearch(trimmed); setDraft(trimmed);
    if (trimmed === query) setAttempt(a => a + 1); else setSearchParams({ q: trimmed });
  };

  return <div className="animate-fade-in py-8 md:py-12">
    <Seo title="Research Search | BitLibrary" description="Discover academic papers, research datasets and open resources across scholarly catalogs." canonicalPath="/research" keywords={['research papers', 'open access', 'arXiv', 'OpenAlex', 'Crossref', 'DataCite', 'Nepal research']}/>
    <section className="mb-8 border-b border-bit-border pb-8 md:mb-10 md:pb-10">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-3xl">
          <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-bit-accent/25 bg-bit-accent/10 px-3 py-1 text-[10px] font-mono font-bold uppercase tracking-[0.24em] text-bit-accent">
            <Microscope size={13} />
            Research resources
          </p>
          <h1 className={`font-display font-bold tracking-tight text-bit-text ${searchStarted ? 'text-3xl' : 'text-3xl md:text-5xl'}`}>
            {searchStarted ? <>Results for &ldquo;{query}&rdquo;</> : 'Search scholarly full text.'}
          </h1>
          {searchStarted && <p className="mt-2 text-xs text-bit-muted">{filtered.length} of {results.length} records · {filteredReadable} readable{filteredPdf > 0 ? ' | ' + filteredPdf + ' with PDF' : ''}</p>}
        </div>

        <div className={'grid ' + (statsPdfXml > 0 ? 'grid-cols-3' : 'grid-cols-2') + ' gap-2 text-center sm:min-w-[25rem]'}>
          {[
            ['Results', results.length],
            ['Readable', statsReadable],
            ...(statsPdfXml > 0 ? [[hasPdf && hasXml ? 'PDF/XML' : hasPdf ? 'PDF' : 'XML', statsPdfXml]] : []),
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border border-bit-border bg-bit-panel/35 px-3 py-3">
              <p className="text-lg font-bold text-bit-text">{formatCount(Number(value))}</p>
              <p className="mt-1 text-[9px] font-mono uppercase tracking-[0.2em] text-bit-muted">{label}</p>
            </div>
          ))}
        </div>
      </div>

      <form onSubmit={event => { event.preventDefault(); runSearch(draft); }} className="mt-8 flex flex-col gap-3 rounded-xl border border-bit-border bg-bit-panel/30 p-3 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-bit-muted" size={18} />
          <input
            aria-label="Search research"
            value={draft}
            onChange={e => setDraft(e.target.value)}
            placeholder="Search papers, datasets, DOI titles, authors..."
            className="h-12 w-full rounded-lg border border-bit-border bg-bit-bg/55 pl-10 pr-11 text-sm text-bit-text outline-none transition-all placeholder:text-bit-muted/55 focus:border-bit-accent/45"
          />
          {(draft || query) && (
            <button
              type="button"
              onClick={() => { setDraft(''); setSearchParams({}); }}
              className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center text-bit-muted transition-colors hover:text-bit-text"
              aria-label="Clear research query"
            >
              <X size={16} />
            </button>
          )}
        </div>
        <button
          type="submit"
          disabled={draft.trim().length < 2}
          className="inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-bit-accent px-5 text-[10px] font-mono font-bold uppercase tracking-[0.22em] text-white transition-all hover:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {loading ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}
          Search
        </button>
      </form>

      {!query && (
        <div className="mt-4 flex flex-wrap gap-2">
          {TOPICS.map((topic) => (
            <button
              key={topic}
              type="button"
              onClick={() => runSearch(topic)}
              className="rounded-full border border-bit-border bg-bit-panel/30 px-3 py-2 text-[10px] font-mono uppercase tracking-widest text-bit-muted transition-all hover:border-bit-accent/40 hover:text-bit-text"
            >
              {topic}
            </button>
          ))}
        </div>
      )}
    </section>

    {searchStarted && (
      <div className="mb-6">
        <div className="flex flex-wrap items-center gap-2 border-b border-bit-border pb-3">
          {[
            ...(facets.access.includes('read') ? [{ label: 'Read in BitLibrary', active: access === 'read', action: () => setOption('access', access === 'read' ? 'all' : 'read', 'all') }] : []),
            ...(facets.formats.includes('pdf') ? [{ label: 'PDF', active: format === 'pdf', action: () => setOption('format', format === 'pdf' ? 'all' : 'pdf', 'all') }] : []),
            ...(savedMatches > 0 || savedOnly ? [{ label: 'Saved in results (' + savedMatches + ')', active: savedOnly, action: () => setOption('saved', savedOnly ? '0' : '1', '0') }] : []),
          ].map(item => <button key={item.label.split(' (')[0]} type="button" aria-pressed={item.active} onClick={item.action} className={filterChipClass(item.active)}>{item.label}</button>)}
          <span className="ml-auto flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-[10px] font-mono font-bold uppercase tracking-[0.22em] text-bit-muted">
              Sort
              <select aria-label="Sort research results" value={order} onChange={e => setOption('order', e.target.value, 'relevance')} className={sortSelectClass}>
                <option value="relevance">Discovery order</option>
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
              </select>
            </label>
          </span>
        </div>
        <div aria-live="polite" role="status" className="mt-2.5 text-xs text-bit-muted">
          <div className="flex flex-wrap items-center gap-2">
            <span>{loading ? `Checking sources · ${completed}/${RESEARCH_SOURCES.length}` : error ? 'Research sources are unavailable right now.' : `${completed} sources checked`}{cached ? ' · showing cached records' : ''}{unavailable > 0 ? ` · ${unavailable} unavailable` : ''}</span>
            {!loading && unavailable > 0 && <button onClick={() => setAttempt(a => a + 1)} type="button" className="min-h-9 font-semibold text-bit-accent hover:underline">Retry</button>}
          </div>
          {loading && <div aria-hidden="true" className="mt-1.5 h-0.5 overflow-hidden rounded-full bg-bit-border"><div className="h-full rounded-full bg-bit-accent transition-[width]" style={{ width: `${completed / RESEARCH_SOURCES.length * 100}%` }} /></div>}
        </div>
      </div>
    )}

    {!searchStarted ? (
      <div className="rounded-xl border border-dashed border-bit-border bg-bit-panel/20 px-5 py-14 text-center">
        <Microscope className="mx-auto mb-4 text-bit-accent" size={30} />
        <p className="font-display text-xl font-bold text-bit-text">Search for research resources.</p>
        <p className="mt-2 text-sm text-bit-muted">Papers, datasets and full text across scholarly catalogs. Read what is available, or follow the original source.</p>
      </div>
    ) : (
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <aside aria-label="Research tools" className="lg:col-start-2 lg:row-start-1 lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:self-start lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
          <div className="space-y-5">
            {(facets.sources.length > 0 || source !== 'all') && <section aria-label="Research sources filter">
              <h2 className={filterRowLabelClass}><Filter size={13} /> Sources</h2>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {['all', ...facets.sources].map(s => (
                  <button key={s} type="button" aria-pressed={source === s} onClick={() => setOption('source', s, 'all')} className={filterChipClass(source === s)}>
                    {s === 'all' ? 'All sources' : s}
                  </button>
                ))}
                {source !== 'all' && !facets.sources.includes(source) && <button type="button" onClick={() => setOption('source', 'all', 'all')} className={filterChipClass(true)}>Clear source filter</button>}
              </div>
            </section>}

            {(facets.formats.length > 0 || format !== 'all') && <section aria-label="Research format filter">
              <h2 className={filterRowLabelClass}>Format</h2>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {['all', ...facets.formats].map(f => (
                  <button key={f} type="button" aria-pressed={format === f} onClick={() => setOption('format', f, 'all')} className={filterChipClass(format === f)}>
                    {f === 'all' ? 'All formats' : FORMAT_LABELS[f]}
                  </button>
                ))}
                {format !== 'all' && !facets.formats.includes(format) && <button type="button" onClick={() => setOption('format', 'all', 'all')} className={filterChipClass(true)}>Clear format filter</button>}
              </div>
            </section>}

            {(facets.access.length > 0 || availableYears.length > 0 || filtersActive) && <section aria-label="Research access and year filters">
              <h2 className={filterRowLabelClass}>Filters</h2>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {[
                  { value: 'all', label: 'All records' },
                  { value: 'read', label: 'Read in BitLibrary' },
                  { value: 'download', label: 'Download only' },
                  { value: 'none', label: 'Source only' },
                ].filter(option => option.value === 'all' || facets.access.some(value => value === option.value)).map(option => (
                  <button key={option.value} type="button" aria-pressed={access === option.value} onClick={() => setOption('access', option.value, 'all')} className={filterChipClass(access === option.value)}>
                    {option.label}
                  </button>
                ))}
                {access !== 'all' && !facets.access.includes(access) && <button type="button" onClick={() => setOption('access', 'all', 'all')} className={filterChipClass(true)}>Clear access filter</button>}
              </div>
              {(availableYears.length > 0 || year !== 'all') && <label className="mt-3 block space-y-1.5 text-[10px] font-mono font-bold uppercase tracking-[0.22em] text-bit-muted">
                Publication year
                <select aria-label="Filter research year" value={year} onChange={e => setOption('year', e.target.value, 'all')} className={`${sortSelectClass} w-full`}>
                  <option value="all">All years</option>
                  {year !== 'all' && !availableYears.includes(Number(year)) && <option value={year}>Unavailable year</option>}
                  {availableYears.map(y => <option key={y}>{y}</option>)}
                </select>
              </label>}
              {filtersActive && <button type="button" onClick={resetFilters} className="mt-3 min-h-9 text-[10px] font-mono font-bold uppercase tracking-widest text-bit-accent hover:underline">Reset all filters</button>}
            </section>}

            <p className="hidden border-t border-bit-border/60 pt-3 text-xs leading-5 text-bit-muted lg:block">
              Researching Nepal? Census and official datasets live on{' '}
              <a href="https://drishti.bitnepal.net/datasets" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-bit-accent hover:underline">Drishti <ArrowUpRight size={12} /></a>.
            </p>
          </div>
        </aside>

        <section aria-label="Research results" className="min-w-0 lg:col-start-1 lg:row-start-1">
          <div data-research-view="cards" className="bit-card-grid">
            {shown.map(({ book }) => <ResearchPaperCard key={book.id} book={book} query={query} onBookClick={onBookClick} onRead={onRead} />)}
          </div>
          {loading && filtered.length === 0 && results.length > 0 && <p className="mt-4 rounded-lg border border-bit-border p-4 text-sm text-bit-muted">No matching records yet. Checking the remaining sources.</p>}
          {loading && results.length === 0 && <div className="bit-card-grid" aria-hidden="true">{[0, 1, 2, 3, 4, 5].map(i => <div key={i} className="h-80 animate-pulse rounded-xl border border-bit-border bg-bit-panel/45" />)}</div>}
          {!loading && filtered.length === 0 && <div className="rounded-xl border border-dashed border-bit-border p-8 text-center"><Search size={29} className="mx-auto mb-3 text-bit-accent" /><h3 className="font-display text-lg font-bold">{error ? 'Search temporarily unavailable' : filtersActive ? 'No matches with these filters' : 'No research records found'}</h3><p className="mt-2 text-sm text-bit-muted">{filtersActive ? 'Change or clear your active refinements to see more records.' : error ? 'Retry when the sources are available.' : 'Try a broader subject or a different spelling.'}</p>{filtersActive && <button onClick={resetFilters} className="mt-4 text-sm font-semibold text-bit-accent" type="button">Clear filters</button>}</div>}
          {filtered.length > limit && <button type="button" onClick={() => setOption('limit', String(limit + PAGE_SIZE), String(PAGE_SIZE))} className="mt-5 w-full rounded-lg border border-bit-border px-4 py-3 text-sm font-semibold text-bit-text hover:border-bit-accent">Show more · {Math.min(limit, filtered.length)} of {filtered.length}</button>}
        </section>
      </div>
    )}
  </div>;
};
export default ResearchPage;
