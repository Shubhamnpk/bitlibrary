import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Bookmark, BookOpen, Check, ChevronDown, Clipboard, Database, FileText, Globe2, Loader2, Microscope, Search, SlidersHorizontal, X } from 'lucide-react';
import Seo from '@/components/Seo';
import type { Book, ResourceFormat } from '@/types/index';
import { RESEARCH_SOURCES, searchAcademicResearch, type ResearchProviderStatus } from '@/services/bookService';
import { recordRecentSearch, toggleSavedBook, useLocalUserState } from '@/lib/local-user';
import { getAccessMode } from '@/lib/access';
import { readCacheEntry, writeCacheEntry } from '@/lib/storage-manager';

const CACHE_KEY = 'research-v2';
const CACHE_TTL = 20 * 60 * 1000;
const PAGE_SIZE = 12;
const TOPICS = ['Nepal education', 'climate adaptation', 'renewable energy', 'public health', 'neural networks', 'soil microbiome'];
const FORMATS: ResourceFormat[] = ['pdf', 'xml', 'text', 'html', 'epub', 'package', 'audio', 'video'];
const FORMAT_LABELS: Record<string, string> = { pdf: 'PDF', xml: 'XML', text: 'Text', html: 'Web text', epub: 'EPUB', package: 'Dataset / files', audio: 'Audio', video: 'Video' };
type AccessFilter = 'all' | 'read' | 'download' | 'none';
type Order = 'relevance' | 'newest' | 'oldest';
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
function safeUrl(raw?: string): string | undefined {
  try {
    const url = new URL(raw || '');
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : undefined;
  } catch { return undefined; }
}
function resourceFormats(book: Book): ResourceFormat[] {
  return Array.from(new Set((book.resourceLinks || []).filter(link => safeUrl(link.url) && FORMATS.includes(link.format)).map(link => link.format)));
}
function sourceLink(book: Book): string | undefined {
  return safeUrl(book.resourceLinks?.find(link => link.relation === 'doi')?.url) || safeUrl(book.sourceUrl)
    || safeUrl(book.detailUrl) || safeUrl(book.resourceLinks?.find(link => link.relation === 'source')?.url);
}
function citation(book: Book) {
  const link = sourceLink(book);
  return [book.author || 'Unknown author', book.year ? '(' + book.year + ').' : '(n.d.).', book.title.replace(/\s+/g, ' ').trim() + '.', link].filter(Boolean).join(' ');
}

const PaperRow = React.memo(function PaperRow({ book, saved, onBookClick, onRead }: { book: Book; saved: boolean; onBookClick: (book: Book) => void; onRead: (book: Book) => void }) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [expanded, setExpanded] = useState(false);
  const access = getAccessMode(book);
  const link = sourceLink(book);
  const formats = resourceFormats(book);
  const download = safeUrl(book.downloadUrl) || safeUrl(book.resourceLinks?.find(item => item.downloadable !== false && !['source', 'doi', 'landing', 'metadata'].includes(item.relation || '') && FORMATS.includes(item.format))?.url);
  const copyCitation = async () => {
    try { await navigator.clipboard.writeText(citation(book)); setCopyState('copied'); }
    catch { setCopyState('failed'); }
  };
  return <article className="min-w-0 rounded-xl border border-bit-border bg-bit-panel/50 px-4 py-5 sm:px-6" data-research-paper={book.id}>
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-bit-muted">
          <span className="font-semibold text-bit-accent">{book.source || 'Research'}</span>
          {book.year && <><span aria-hidden="true">·</span><span>{book.year}</span></>}
          {book.category && <><span aria-hidden="true">·</span><span className="break-words">{book.category}</span></>}
        </div>
        <h3 className="break-words text-lg font-display font-bold leading-snug text-bit-text sm:text-xl">
          <button type="button" onClick={() => onBookClick(book)} className="text-left hover:text-bit-accent focus-visible:text-bit-accent">{book.title}</button>
        </h3>
        <p className="mt-2 break-words text-xs leading-5 text-bit-muted sm:text-sm">{book.author || 'Unknown author'}</p>
      </div>
      <button type="button" aria-label={saved ? 'Remove from My Library' : 'Save to My Library'} title={saved ? 'Remove from My Library' : 'Save to My Library'} aria-pressed={saved}
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-bit-border hover:border-bit-accent ${saved ? 'text-bit-accent' : 'text-bit-muted'}`} onClick={() => toggleSavedBook(book)}><Bookmark size={18} fill={saved ? 'currentColor' : 'none'}/></button>
    </div>
    {book.description && <div className="mt-3">
      <p className={`break-words text-sm leading-7 text-bit-muted ${expanded ? '' : 'line-clamp-3'}`}>{book.description}</p>
      {book.description.length > 120 && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)} className="mt-1 text-xs font-semibold text-bit-accent hover:underline">{expanded ? 'Show less' : 'Show full description'}</button>}
    </div>}
    <div className="mt-4 flex flex-wrap items-center gap-1.5">
      <span className={`rounded-full border px-2.5 py-1 text-xs font-medium ${access === 'read' ? 'border-bit-accent/30 bg-bit-accent/10 text-bit-accent' : 'border-bit-border text-bit-muted'}`}>{access === 'read' ? 'Read in BitLibrary' : access === 'download' ? 'Download available' : 'Source record'}</span>
      {formats.map(format => <span key={format} className="rounded-md border border-bit-border px-2 py-0.5 text-xs text-bit-muted">{FORMAT_LABELS[format]}</span>)}
    </div>
    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-bit-border pt-3 text-xs font-semibold">
      {access === 'read' && <button type="button" onClick={() => onRead(book)} className="inline-flex items-center gap-2 rounded-lg bg-bit-accent px-3.5 py-2.5 text-white"><BookOpen size={15}/> Read</button>}
      {access === 'download' && download && <a href={download} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-lg border border-bit-border px-3 py-2.5 hover:border-bit-accent"><FileText size={15}/> Open file <ArrowUpRight size={13}/></a>}
      {link && <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg px-2 py-2.5 text-bit-muted hover:text-bit-accent">Source / DOI <ArrowUpRight size={13}/></a>}
      <button type="button" onClick={copyCitation} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-2.5 text-bit-muted hover:text-bit-accent">{copyState === 'copied' ? <Check size={14}/> : <Clipboard size={14}/>} {copyState === 'copied' ? 'Copied' : 'Copy citation'}</button>
      {copyState === 'failed' && <p role="status" className="w-full select-all break-words text-bit-muted">{citation(book)}</p>}
    </div>
  </article>;
});

const selectClass = 'h-10 w-full min-w-0 rounded-lg border border-bit-border bg-bit-bg px-3 text-sm text-bit-text focus:outline-none focus:border-bit-accent';
const ResearchPage: React.FC<ResearchPageProps> = ({ onBookClick, onRead, onResultsChange }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get('q')?.trim() || '';
  const [draft, setDraft] = useState(query);
  const [search, setSearch] = useState<SearchState>(() => emptySearch(query));
  const [attempt, setAttempt] = useState(0);
  const [filterOpen, setFilterOpen] = useState(false);
  const [source, setSource] = useState('all');
  const [format, setFormat] = useState<ResourceFormat | 'all'>('all');
  const [access, setAccess] = useState<AccessFilter>('all');
  const [order, setOrder] = useState<Order>('relevance');
  const [year, setYear] = useState('all');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const { state: user } = useLocalUserState();
  const savedIds = useMemo(() => new Set(user.savedBooks.map(book => book.id)), [user.savedBooks]);
  const callback = useRef(onResultsChange);
  callback.current = onResultsChange;
  const activeSearch = search.query === query ? search : emptySearch(query);
  const { results, providers, loading, cached, error } = activeSearch;
  const searchStarted = query.length >= 2;

  function resetFilters() { setSource('all'); setFormat('all'); setAccess('all'); setYear('all'); setOrder('relevance'); setLimit(PAGE_SIZE); }
  useEffect(() => { setDraft(query); resetFilters(); setFilterOpen(false); }, [query]);
  useEffect(() => { setLimit(PAGE_SIZE); }, [source, format, access, order, year]);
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

  const enriched = useMemo(() => results.map(book => ({ book, formats: resourceFormats(book), access: getAccessMode(book) })), [results]);
  const stats = useMemo(() => ({ readable: enriched.filter(row => row.access === 'read').length, pdf: enriched.filter(row => row.formats.includes('pdf')).length,
    years: Array.from(new Set(results.map(book => book.year).filter((value): value is number => !!value))).sort((a,b) => b-a) }), [enriched, results]);
  const filtered = useMemo(() => {
    const matches = enriched.filter(row => (source === 'all' || row.book.source === source) && (format === 'all' || row.formats.includes(format)) && (access === 'all' || row.access === access) && (year === 'all' || String(row.book.year) === year));
    return order === 'relevance' ? matches : matches.slice().sort((a,b) => {
      if (!a.book.year) return b.book.year ? 1 : 0;
      if (!b.book.year) return -1;
      return order === 'newest' ? b.book.year - a.book.year : a.book.year - b.book.year;
    });
  }, [enriched, source, format, access, year, order]);
  const completed = Object.values(providers).filter(status => status !== 'pending').length;
  const unavailable = Object.values(providers).filter(status => status === 'unavailable').length;
  const filtersActive = source !== 'all' || format !== 'all' || access !== 'all' || year !== 'all';
  const runSearch = (value: string) => {
    const trimmed = value.trim();
    if (trimmed.length < 2) return;
    recordRecentSearch(trimmed); setDraft(trimmed);
    if (trimmed === query) setAttempt(a => a + 1); else setSearchParams({ q: trimmed });
  };

  return <div className="animate-fade-in py-6 md:py-10">
    <Seo title="Research Search | BitLibrary" description="Discover academic papers, research datasets and open resources across scholarly catalogs." canonicalPath="/research" keywords={['research papers', 'open access', 'arXiv', 'OpenAlex', 'Crossref', 'DataCite', 'Nepal research']}/>
    <header className={`relative overflow-hidden rounded-2xl border border-bit-border bg-bit-panel/50 ${searchStarted ? 'p-4 sm:p-6' : 'p-5 sm:p-8 lg:p-10'}`}>
      <div className="pointer-events-none absolute inset-y-0 right-0 w-2/5 bg-grid-pattern opacity-25 [mask-image:linear-gradient(to_left,black,transparent)]"/>
      <div className="relative max-w-3xl">
        {searchStarted ? <h1 className="flex items-center gap-2 font-display text-lg font-bold sm:text-xl"><Microscope size={20} className="text-bit-accent"/> Research</h1> : <>
          <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-bit-accent"><Microscope size={19}/> Research</div>
          <h1 className="font-display text-3xl font-bold leading-tight tracking-tight sm:text-5xl">Find the research<br className="hidden sm:block"/> behind the question.</h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-bit-muted sm:text-base">Discover papers, reports, theses and datasets across scholarly catalogs. Read available full text or follow the original source.</p>
        </>}
        <form onSubmit={event => { event.preventDefault(); runSearch(draft); }} className={`flex flex-col gap-2 sm:flex-row ${searchStarted ? 'mt-3' : 'mt-6'}`}>
          <div className="relative min-w-0 flex-1">
            <Search size={19} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-bit-muted"/>
            <input aria-label="Search research" value={draft} onChange={e => setDraft(e.target.value)} placeholder="Topic, author, paper title or DOI" className="h-14 w-full rounded-lg border border-bit-border bg-bit-bg pl-11 pr-11 text-base outline-none focus:border-bit-accent"/>
            {(draft || query) && <button type="button" aria-label="Clear research query" onClick={() => {setDraft('');setSearchParams({});}} className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-bit-muted hover:text-bit-text"><X size={18}/></button>}
          </div>
          <button type="submit" disabled={draft.trim().length < 2} className="inline-flex h-14 items-center justify-center gap-2 rounded-lg bg-bit-accent px-6 text-sm font-bold text-white disabled:opacity-45"><Search size={18}/> Search</button>
        </form>
        {!searchStarted && <div className="mt-5 flex flex-wrap items-center gap-2"><span className="text-xs text-bit-muted">Try a topic</span>{TOPICS.map(topic => <button key={topic} type="button" onClick={() => runSearch(topic)} className="rounded-full border border-bit-border bg-bit-bg/70 px-3 py-1.5 text-xs text-bit-muted hover:border-bit-accent hover:text-bit-text">{topic}</button>)}</div>}
      </div>
    </header>

    <div className="mt-6 grid min-w-0 gap-5 lg:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[17rem_minmax(0,1fr)]">
      <aside className="contents lg:block lg:min-w-0 lg:space-y-4 lg:self-start">
        {searchStarted && <section className="order-1 rounded-xl border border-bit-border bg-bit-panel/45 p-4 lg:order-none" aria-label="Research filters">
          <div className="flex items-center justify-between gap-3 lg:mb-4">
            <h2 className="hidden items-center gap-2 font-display text-base font-bold lg:flex"><SlidersHorizontal size={17}/> Refine results</h2>
            <button type="button" aria-expanded={filterOpen} aria-controls="research-filter-fields" onClick={()=>setFilterOpen(value=>!value)} className="flex min-w-0 flex-1 items-center gap-2 font-display text-sm font-bold lg:hidden"><SlidersHorizontal size={17}/> Refine results{filtersActive && <span className="text-xs font-normal text-bit-accent"> · Active</span>}<ChevronDown size={17} className={`ml-auto transition-transform ${filterOpen ? 'rotate-180' : ''}`}/></button>
            {filtersActive && <button type="button" onClick={resetFilters} className="text-xs text-bit-accent">Reset</button>}
          </div>
          <div id="research-filter-fields" className={`mt-4 grid-cols-2 gap-3 lg:mt-0 lg:grid lg:grid-cols-1 ${filterOpen ? 'grid' : 'hidden'}`}>
            <label className="min-w-0 space-y-1.5 text-xs text-bit-muted">Source<select aria-label="Filter research source" value={source} onChange={e => setSource(e.target.value)} className={selectClass}><option value="all">All sources</option>{RESEARCH_SOURCES.map(s => <option key={s} value={s}>{s} ({results.filter(book => book.source === s).length})</option>)}</select></label>
            <label className="min-w-0 space-y-1.5 text-xs text-bit-muted">Format<select aria-label="Filter research format" value={format} onChange={e => setFormat(e.target.value as typeof format)} className={selectClass}><option value="all">All formats</option>{FORMATS.map(f => <option key={f} value={f}>{FORMAT_LABELS[f]}</option>)}</select></label>
            <label className="min-w-0 space-y-1.5 text-xs text-bit-muted">Access<select aria-label="Filter research access" value={access} onChange={e => setAccess(e.target.value as AccessFilter)} className={selectClass}><option value="all">All records</option><option value="read">Read in app</option><option value="download">Download</option><option value="none">Source only</option></select></label>
            <label className="min-w-0 space-y-1.5 text-xs text-bit-muted">Publication year<select aria-label="Filter research year" value={year} onChange={e => setYear(e.target.value)} className={selectClass}><option value="all">All years</option>{year !== 'all' && !stats.years.includes(Number(year)) && <option>{year}</option>}{stats.years.map(y => <option key={y}>{y}</option>)}</select></label>
          </div>
        </section>}
        <section className={`rounded-xl border border-bit-border bg-bit-panel/30 p-4 lg:order-none ${searchStarted ? 'order-3' : 'order-2'}`}>
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Database size={17} className="text-bit-accent"/> Connected sources</h2>
          <ul className="grid grid-cols-2 gap-x-3 gap-y-3 text-xs lg:grid-cols-1">
            {RESEARCH_SOURCES.map(s => <li className="flex min-w-0 items-center justify-between gap-2 text-bit-muted" key={s}><span>{s}</span>{searchStarted && <span title={providers[s]} aria-label={providers[s]} className="shrink-0">{providers[s] === 'pending' ? <Loader2 size={12} className="animate-spin"/> : providers[s] === 'complete' ? <Check size={13} className="text-bit-accent"/> : <span className="text-[10px]">Unavailable</span>}</span>}</li>)}
          </ul>
          <Link to="/sources" className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-bit-accent hover:underline">Sources & credits <ArrowRight size={13}/></Link>
        </section>
        <section className="order-4 rounded-xl border border-bit-accent/20 bg-bit-accent/5 p-4 lg:order-none">
          <Globe2 size={22} className="mb-2 text-bit-accent"/>
          <h2 className="font-display font-bold">Researching Nepal?</h2>
          <p className="my-2 text-xs leading-5 text-bit-muted">Explore census, public datasets and official records on our sister platform, Drishti.</p>
          <a href="https://drishti.bitnepal.net/datasets" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-bit-accent hover:underline">Explore Drishti <ArrowUpRight size={13}/></a>
        </section>
      </aside>
      <main className={`min-w-0 lg:order-none ${searchStarted ? 'order-2' : 'order-1'}`}>
        {!searchStarted ? <div className="rounded-xl border border-bit-border bg-bit-panel/25 p-6 sm:p-9">
          <h2 className="font-display text-xl font-bold">Start with a question</h2>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            {[{ icon:FileText, title:'Papers and preprints',body:'Search research titles or a subject to compare studies and abstracts.' },{icon:Database,title:'Datasets and theses',body:'Discover deposited research records, academic reports and available files.'},{icon:BookOpen,title:'Read or save',body:'Open available full text in the reader, or save a record to My Library.'},{icon:Clipboard,title:'Cite original sources',body:'Copy a basic reference and check the original DOI or source record.'}].map(({icon:Icon,title,body})=><div key={title} className="border-t border-bit-border pt-4"><Icon size={21} className="mb-3 text-bit-accent"/><h3 className="font-semibold">{title}</h3><p className="mt-1 text-sm leading-6 text-bit-muted">{body}</p></div>)}
          </div>
        </div> : <>
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0"><h2 className="break-words font-display text-xl font-bold sm:text-2xl">Results for “{query}”</h2><p className="mt-1 text-xs text-bit-muted">{filtered.length} of {results.length} records · {stats.readable} readable · {stats.pdf} with PDF</p></div>
            <label className="flex shrink-0 items-center gap-2 text-xs text-bit-muted">Sort <select aria-label="Sort research results" value={order} onChange={e=>setOrder(e.target.value as Order)} className={selectClass}><option value="relevance">Discovery order</option><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select></label>
          </div>
          <div aria-live="polite" role="status" className="mb-4 rounded-lg border border-bit-border bg-bit-panel/40 p-3 text-xs text-bit-muted">
            <div className="flex flex-wrap items-center justify-between gap-2"><span>{loading ? `Checking sources · ${completed}/${RESEARCH_SOURCES.length}` : error ? 'Research sources are unavailable right now.' : `${completed} sources checked`}{cached ? ' · showing cached records' : ''}{unavailable > 0 ? ` · ${unavailable} unavailable` : ''}</span>{!loading && unavailable > 0 && <button onClick={()=>setAttempt(a=>a+1)} type="button" className="font-semibold text-bit-accent">Retry</button>}</div>
            {loading && <div aria-hidden="true" className="mt-2 h-1.5 overflow-hidden rounded-full bg-bit-border"><div className="h-full rounded-full bg-bit-accent transition-[width]" style={{width:`${completed/RESEARCH_SOURCES.length*100}%`}}/></div>}
          </div>
          <div className="space-y-3">{filtered.slice(0,limit).map(({book})=><PaperRow key={book.id} book={book} saved={savedIds.has(book.id)} onBookClick={onBookClick} onRead={onRead}/>)}</div>
          {loading && filtered.length === 0 && <div className="space-y-3" aria-hidden="true">{[0,1,2].map(i=><div key={i} className="h-44 animate-pulse rounded-xl border border-bit-border bg-bit-panel/45"/>)}</div>}
          {!loading && filtered.length === 0 && <div className="rounded-xl border border-dashed border-bit-border p-8 text-center"><Search size={29} className="mx-auto mb-3 text-bit-accent"/><h3 className="font-display text-lg font-bold">{error ? 'Search temporarily unavailable' : filtersActive ? 'No matches with these filters' : 'No research records found'}</h3><p className="mt-2 text-sm text-bit-muted">{filtersActive ? 'Try a different source, format or access type.' : error ? 'Retry when the sources are available.' : 'Try a broader subject or a different spelling.'}</p>{filtersActive && <button onClick={resetFilters} className="mt-4 text-sm font-semibold text-bit-accent" type="button">Clear filters</button>}</div>}
          {filtered.length > limit && <button type="button" onClick={()=>setLimit(n=>n+PAGE_SIZE)} className="mt-5 w-full rounded-lg border border-bit-border px-4 py-3 text-sm font-semibold text-bit-text hover:border-bit-accent">Show more · {Math.min(limit,filtered.length)} of {filtered.length}</button>}
        </>}
      </main>
    </div>
  </div>;
};
export default ResearchPage;
