import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, BookOpen, ChevronLeft, ChevronRight, FileText, Filter, Library, Loader2, Search, X } from 'lucide-react';
import type { Book } from '@/types/index';
import { HighlightedText } from '@/components/HighlightedText';
import { PAPER_FILTERS, PAPER_KIND_LABELS, PAPER_PAGE_SIZE, emptyPaperFacets, fetchPapers, paperCollectionPath, paperQueryParams, paperReaderBook, parsePaperQuery, type PaperFacet, type PaperFilter, type PaperQuery, type PaperRecord, type PaperResponse, type PaperSort } from '@/services/paperService';

const count = (value: number) => new Intl.NumberFormat('en').format(value);
const labels: Record<PaperFilter, string> = { collection:'Exam collection', subject: 'Subject / program', authority: 'Exam authority / institution', year: 'Exam year', kind: 'Resource type' };
const baseFilters: PaperFilter[] = ['subject', 'authority', 'year', 'kind'];
const chipClass = (active: boolean) => `inline-flex items-center gap-2 rounded-full border px-3 py-2 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-bit-accent ${active ? 'border-bit-accent bg-bit-accent/10 text-bit-accent' : 'border-bit-border bg-bit-panel/30 text-bit-muted hover:border-bit-accent/40 hover:text-bit-text'}`;
const actionClass = 'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-bit-border bg-bit-bg/45 px-3 py-2 text-xs font-semibold text-bit-muted transition-colors hover:border-bit-accent/40 hover:text-bit-accent focus-visible:outline focus-visible:outline-bit-accent';
const primaryActionClass = 'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-bit-accent/35 bg-bit-accent/10 px-3 py-2 text-xs font-semibold text-bit-accent transition-colors hover:bg-bit-accent/20 focus-visible:outline focus-visible:outline-bit-accent';
const kindOrder = ['past', 'model', 'supplementary', 'unknown'];
// Use a short form only when the exact acronym appears in the supplied name.
const compactAuthority = (authority: string | null) => authority?.match(/\(([A-Z][A-Z0-9 .&-]{1,13})\)$/)?.[1] || authority || '';

const paperThemes = {
  past: {background:'from-emerald-900/40 via-bit-panel to-cyan-700/20',accent:'text-emerald-300',border:'border-emerald-400/30'},
  model: {background:'from-amber-900/35 via-bit-panel to-orange-700/15',accent:'text-amber-300',border:'border-amber-400/30'},
  supplementary: {background:'from-violet-900/35 via-bit-panel to-fuchsia-700/15',accent:'text-violet-300',border:'border-violet-400/30'},
  unknown: {background:'from-slate-700/30 via-bit-panel to-blue-900/25',accent:'text-sky-300',border:'border-sky-400/25'},
};
function PaperCover({ paper }: { paper: PaperRecord }) {
  const theme = paperThemes[paper.kind];
  return <div data-paper-cover="Catalog-generated cover" className={`relative h-full w-full overflow-hidden bg-gradient-to-br ${theme.background} text-left`}>
    <div className="absolute inset-0 opacity-30" style={{backgroundImage:'linear-gradient(rgba(148,163,184,.13) 1px, transparent 1px),linear-gradient(90deg,rgba(148,163,184,.13) 1px,transparent 1px)',backgroundSize:'18px 18px'}}/>
    <div className="absolute right-[-1.75rem] top-8 h-24 w-24 rotate-12 rounded-lg border border-bit-border/60"/>
    <div className="absolute right-[-.8rem] top-6 h-24 w-24 rotate-12 rounded-lg border border-bit-border/40"/>
    <div className="relative flex h-full flex-col p-3">
      <div className="flex items-start justify-between gap-1">
        <span className={`max-w-[78%] rounded-md border ${theme.border} bg-bit-bg/55 px-1.5 py-1 text-[8px] font-mono font-bold uppercase leading-tight tracking-wide text-bit-text`}>{PAPER_KIND_LABELS[paper.kind]}</span>
        <FileText size={19} strokeWidth={1.5} className={`shrink-0 ${theme.accent}`}/>
      </div>
      <div aria-hidden="true" className="mt-auto flex items-center justify-start gap-1.5">
        <span className="h-1 w-8 rounded-full bg-bit-border"/><span className="h-1 w-3 rounded-full bg-bit-border"/>
      </div>
      <div className="mt-3">
        <p className="mb-1 line-clamp-1 text-[9px] font-mono font-semibold uppercase tracking-wide text-bit-muted">{paper.subject || 'Question paper'}</p>
        <p className="line-clamp-4 font-display text-sm font-bold leading-tight text-bit-text sm:text-base" title={paper.title}>{paper.title}</p>
        <div className="mt-2 flex items-center justify-between gap-1.5 border-t border-bit-border/70 pt-2">
          <span className="line-clamp-1 text-[8px] uppercase tracking-wide text-bit-muted">{compactAuthority(paper.authority) || '\u00a0'}</span>
          <span className="shrink-0 font-mono text-[9px] font-semibold text-bit-text">{paper.year || '\u00a0'} {paper.yearCalendar || ''}</span>
        </div>
        <span className="mt-2 block text-[8px] font-mono uppercase tracking-wide text-bit-muted">Catalog-generated cover</span>
      </div>
    </div>
  </div>;
}

function PaperCard({ paper, query, onRead, from }: { paper: PaperRecord; query: string; onRead: (book: Book) => void; from: string }) {
  const book = paperReaderBook(paper);
  const collectionPath = paperCollectionPath(paper);
  const directImage = paper.format === 'File' && /\.(?:png|jpe?g|gif|webp|avif|tiff?)(?:[?#]|$)/i.test(paper.readUrl || '');
  const originalFile = paper.readUrl && paper.readUrl !== paper.sourceUrl;
  const coverClass = 'relative block aspect-[4/5] w-full overflow-hidden border-b border-bit-border text-left focus-visible:outline focus-visible:outline-bit-accent';
  const primaryClass = 'inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-md border border-bit-accent/35 px-2 py-2 text-center text-xs font-semibold leading-tight text-bit-accent transition-colors hover:bg-bit-accent/10 focus-visible:outline focus-visible:outline-bit-accent';
  const secondaryClass = 'inline-flex min-h-8 items-center justify-center gap-1 text-[10px] font-medium text-bit-muted hover:text-bit-accent focus-visible:outline focus-visible:outline-bit-accent';
  const primaryUrl = paper.readUrl || paper.sourceUrl;
  const primaryLabel = book ? 'Read PDF' : paper.readUrl ? directImage ? 'Open image' : 'Open file' : 'Open source';
  const authorityLabel = paper.authority || 'Exam authority not recorded';
  return <article data-paper-id={paper.id} className="group relative flex h-full w-full min-w-0 flex-col overflow-hidden rounded-xl border border-bit-border bg-bit-panel/30 transition-all duration-300 hover:-translate-y-1 hover:border-bit-accent/30 hover:bg-bit-panel/50">
    {book ? <button type="button" className={coverClass} aria-label={'Read PDF: ' + paper.title} onClick={() => onRead(book)}><PaperCover paper={paper}/></button>
      : primaryUrl ? <a className={coverClass} aria-label={primaryLabel + ': ' + paper.title} href={primaryUrl} target="_blank" rel="noopener noreferrer"><PaperCover paper={paper}/></a>
      : <div className={coverClass}><PaperCover paper={paper}/></div>}
    <div className="flex min-w-0 flex-1 flex-col p-3 sm:p-3.5">
      <h3 className="mb-1 min-w-0 truncate font-display text-sm font-bold leading-5 text-bit-text group-hover:text-bit-accent" title={paper.title} aria-label={paper.title}><HighlightedText text={paper.title} query={query}/></h3>
      <div className="mt-2 space-y-1 text-[10px] leading-tight text-bit-muted">
        {paper.format && <p>{paper.format}</p>}
        <span className="inline-block max-w-full rounded-full border border-bit-border bg-bit-bg/40 px-2 py-1 text-[9px] font-mono leading-tight text-bit-muted">{PAPER_KIND_LABELS[paper.kind]}</span>
      </div>
      <div className="mt-auto pt-3">
        {book ? <button type="button" className={primaryClass} onClick={() => onRead(book)}><BookOpen size={13}/> Read PDF</button>
          : primaryUrl ? <a href={primaryUrl} target="_blank" rel="noopener noreferrer" className={primaryClass}><ArrowUpRight size={13}/> {primaryLabel}</a>
          : <span className="block rounded-md border border-bit-border px-2 py-2 text-center text-[10px] text-bit-muted">{paper.availabilityNote ? 'Archived file unavailable' : 'No file or source recorded'}</span>}
        <div className="mt-1 flex flex-wrap justify-between gap-x-2">
          {paper.sourceUrl && (book || paper.sourceUrl !== primaryUrl) && <a className={secondaryClass} href={paper.sourceUrl} target="_blank" rel="noopener noreferrer" title="Original source"><ArrowUpRight size={12}/> Source</a>}
          {collectionPath && !paper.availabilityNote && <Link to={collectionPath} state={{from}} className={secondaryClass}><Library size={12}/> Collection</Link>}
        </div>
        {(paper.publisher || paper.classification || paper.rightsNote || paper.availabilityNote || paper.groupCollection || (book && originalFile)) && <details className="mt-1 border-t border-bit-border/60 pt-1.5 text-[10px] leading-relaxed text-bit-muted">
          <summary className="cursor-pointer py-1 hover:text-bit-accent">Paper details</summary>
          <p className="break-words font-semibold text-bit-text">{paper.title}</p>
          {paper.authority && <p className="break-words">Exam authority: {authorityLabel}</p>}
          {paper.groupCollection && <p className="break-words">{paper.groupCollection}{paper.groupTitle && paper.groupTitle !== paper.groupCollection ? ' · ' + paper.groupTitle : ''}</p>}
          {paper.publisher && <p className="break-words">Archive: {paper.publisher}</p>}
          {paper.classification && <p className="break-words">{paper.classification}</p>}
          {paper.rightsNote && <p className="break-words italic">{paper.rightsNote}</p>}
          {paper.availabilityNote && <p className="break-words">{paper.availabilityNote}</p>}
          {book && originalFile && <a href={paper.readUrl!} target="_blank" rel="noopener noreferrer" className={secondaryClass}><ArrowUpRight size={12}/> Original PDF</a>}
        </details>}
      </div>
    </div>
  </article>;
}

function FacetSelect({ field, options, value, onChange, showCounts }: { field: PaperFilter; options: PaperFacet[]; value: string; onChange: (value: string) => void; showCounts: boolean }) {
  const hasValue = options.some(option => option.value === value);
  return <label className="block min-w-0">
    <span className="mb-1.5 block text-[10px] font-mono font-semibold uppercase tracking-[0.15em] text-bit-muted">{labels[field]}</span>
    <select aria-label={labels[field]} data-paper-filter={field} value={value} onChange={event => onChange(event.target.value)} className="min-h-11 w-full rounded-lg border border-bit-border bg-bit-bg px-3 py-2 text-sm text-bit-text outline-none focus:border-bit-accent">
      <option value="">All {field === 'collection' ? 'collections' : field === 'authority' ? 'institutions' : field === 'kind' ? 'types' : field === 'year' ? 'years' : 'subjects'}</option>
      {value && !hasValue && <option value={value}>{value === '__unknown__' ? 'Not recorded' : value}</option>}
      {options.filter(option => option.value !== '__unknown__' || option.value === value).map(option => <option key={option.value} value={option.value}>{option.label}{showCounts ? ` (${count(option.count)})` : ''}</option>)}
    </select>
  </label>;
}

type RequestState = { key: string; result: PaperResponse | null; error: boolean };
const PapersPage: React.FC<{ onRead: (book: Book) => void }> = ({ onRead }) => {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const selected = useMemo(() => parsePaperQuery(params), [params]);
  const { q: query, page } = selected;
  const key = useMemo(() => paperQueryParams(selected).toString(), [selected]);
  const [draft, setDraft] = useState(query);
  const [attempt, setAttempt] = useState(0);
  const [mobileFilters, setMobileFilters] = useState(false);
  const [showAllCategories, setShowAllCategories] = useState(false);
  const [request, setRequest] = useState<RequestState>({ key: '', result: null, error: false });
  const [lastFacets, setLastFacets] = useState(emptyPaperFacets);
  const result = request.key === key ? request.result : null;
  const error = request.key === key && request.error;
  const loading = !result && !error;
  const facets = result?.facets || lastFacets;
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestVersion = useRef(0);
  const latestQuery = useRef(selected);
  const latestLocationKey = useRef(key);
  if (latestLocationKey.current !== key) { latestLocationKey.current = key; latestQuery.current = selected; }

  const setSelection = (next: Partial<PaperQuery>, replace = true) => {
    const updated = { ...latestQuery.current, page: 1, ...next };
    latestQuery.current = updated;
    setParams(paperQueryParams(updated), { replace });
  };
  const cancelDebounce = () => { if (debounce.current !== null) { clearTimeout(debounce.current); debounce.current = null; } };
  useEffect(() => {
    cancelDebounce();
    setDraft(query);
  }, [query]);
  useEffect(() => {
    cancelDebounce();
    if (draft.trim() === query) return;
    debounce.current = setTimeout(() => {
      const updated = { ...latestQuery.current, q: draft.trim().slice(0, 250), page: 1 };
      latestQuery.current = updated;
      setParams(paperQueryParams(updated), { replace: true });
      debounce.current = null;
    }, 320);
    return cancelDebounce;
  }, [draft, query, setParams]);
  useEffect(() => {
    const version = ++requestVersion.current;
    const controller = new AbortController();
    setRequest({ key, result: null, error: false });
    const timer = setTimeout(() => {
      controller.abort();
      if (requestVersion.current === version) setRequest({ key, result: null, error: true });
    }, 18000);
    void fetchPapers(selected, controller.signal).then(response => {
      if (controller.signal.aborted || requestVersion.current !== version) return;
      setLastFacets(response.facets);
      if (selected.page > Math.max(response.meta.pages, 1)) {
        setParams(paperQueryParams({ ...selected, page: Math.max(response.meta.pages, 1) }), { replace: true });
        return;
      }
      setRequest({ key, result: response, error: false });
    }).catch(() => {
      if (!controller.signal.aborted && requestVersion.current === version) setRequest({ key, result: null, error: true });
    }).finally(() => clearTimeout(timer));
    return () => { clearTimeout(timer); controller.abort(); };
  }, [key, attempt, setParams]); // key encodes every requested filter and page

  const filters: PaperFilter[] = facets.collection.length || selected.collection ? ['collection', ...baseFilters] : baseFilters;
  const activeFilters = filters.filter(field => Boolean(selected[field]));
  const resultsView = Boolean(query || selected.browse === 'all' || activeFilters.length || page > 1);
  const categoryField: PaperFilter = facets.collection.length ? 'collection' : 'authority';
  // A missing authority is not an exam category. On an older server, known
  // authorities are the actual categories; Browse all retains unknown records.
  const categoryFacets = facets[categoryField].filter(facet => facet.value !== '__unknown__' && facet.count > 0)
    .sort((a,b) => b.count-a.count || a.label.localeCompare(b.label));
  const visibleCategories = showAllCategories ? categoryFacets : categoryFacets.slice(0, 12);
  const collectionLabel = selected.collection ? facets.collection.find(f=>f.value===selected.collection)?.label || selected.collection : '';
  const authorityCategory = selected.authority ? facets.authority.find(f=>f.value===selected.authority)?.label || selected.authority : '';

  const subjectCount = facets.subject.filter(option => option.value !== '__unknown__').length;
  const catalogTotal = result?.meta.catalogTotal ?? facets.kind.reduce((sum, option) => sum + option.count, 0);
  const pastCount = facets.kind.find(option => option.value === 'past')?.count || 0;
  const subjectShortcuts = [...(result?.meta.facetScope === 'filtered' ? result.facets.subject : [])].filter(facet => facet.value !== '__unknown__' && (!selected.subject || selected.subject === facet.value)).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)).slice(0, 6);
  const contextualCounts = result?.meta.facetScope === 'filtered';
  const kindFacets = [...facets.kind].sort((a,b) => kindOrder.indexOf(a.value) - kindOrder.indexOf(b.value));
  const displayYearFacets = [...facets.year].sort((a,b) => {
    if (a.value === '__unknown__') return 1;
    if (b.value === '__unknown__') return -1;
    const [aCalendar, aYear] = a.value.split(':');
    const [bCalendar, bYear] = b.value.split(':');
    return aCalendar.localeCompare(bCalendar) || Number(bYear) - Number(aYear) || a.label.localeCompare(b.label);
  });
  const from = location.pathname + location.search;
  const clear = () => {
    cancelDebounce(); setDraft(''); latestQuery.current = parsePaperQuery(new URLSearchParams()); setParams({}, { replace: false });
  };
  const resetFilters = () => setSelection({authority:'', subject:'', year:'', kind:'', browse: selected.collection ? '' : 'all'});
  const submit = (event: React.FormEvent) => {
    event.preventDefault(); cancelDebounce();
    if (draft.trim() === query) setAttempt(previous => previous + 1);
    else setSelection({q: draft.trim().slice(0, 250)});
  };
  const changePage = (next: number) => {
    if (!result || next < 1 || next > result.meta.pages) return;
    setSelection({page:next}, false);
    resultsHeading.current?.scrollIntoView({block:'start'});
  };
  const statCards = [['Catalog resources', catalogTotal], ['Past exams', resultsView && !contextualCounts ? null : pastCount], ['Subjects / programs', resultsView && !contextualCounts ? null : subjectCount]] as const;

  return <div className="animate-fade-in pb-12 pt-2 md:pt-10" data-papers-page>
    <section className="mb-4 border-b border-bit-border pb-3 md:mb-8 md:pb-8">
      <div className="flex flex-col gap-3 sm:gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-bit-accent/25 bg-bit-accent/10 px-3 py-1 text-[10px] font-mono font-bold uppercase tracking-[0.2em] text-bit-accent"><FileText size={13} /> Exam paper archive</p>
          <h1 className="font-display text-3xl font-bold tracking-tight text-bit-text md:text-5xl">Find question papers.</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed sm:mt-3 text-bit-muted">Explore question-paper collections by exam and institution, or search the whole archive for a particular subject, year or paper.</p>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center lg:min-w-[26rem]">
          {statCards.map(([label,value]) => <div key={label} className="flex min-w-0 flex-col justify-center rounded-lg border border-bit-border bg-bit-panel/35 px-2 py-2 sm:px-4 sm:py-3">
            <p className="font-display text-lg font-bold text-bit-text sm:text-2xl">{(catalogTotal || result) && value !== null ? count(value) : '—'}</p>
            <p className="mt-1 text-[9px] font-mono uppercase tracking-wide text-bit-muted">{label}</p>
          </div>)}
        </div>
      </div>
      {resultsView && <div className="mt-5 flex flex-wrap items-center gap-3">
      <button type="button" onClick={clear} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-bit-border px-3 py-2 text-xs font-bold text-bit-muted hover:text-bit-accent focus-visible:outline focus-visible:outline-bit-accent"><ChevronLeft size={15}/> All categories</button>
      <h2 className="min-w-0 break-words font-display text-xl font-semibold text-bit-text">{collectionLabel || (!query && authorityCategory) || (query ? 'Search all papers' : 'All papers')}</h2>
      {(selected.collection || selected.authority) && <button type="button" onClick={()=>setSelection({collection:'',authority:'',browse:'all'},false)} className="ml-auto text-xs font-semibold text-bit-accent hover:underline">Search across all papers</button>}
    </div>}
      <form onSubmit={submit} role="search" className="mt-4 flex gap-2 rounded-xl sm:mt-6 border border-bit-border bg-bit-panel/30 p-2 sm:gap-3 sm:p-3">
        <div className="relative min-w-0 flex-1">
          <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-bit-muted" />
          <input aria-label="Search question papers" maxLength={250} value={draft} onChange={event => setDraft(event.target.value)} placeholder={selected.collection ? 'Search this collection…' : 'Search title, subject, exam, year…'} className="h-12 w-full rounded-lg border border-bit-border bg-bit-bg/55 pl-10 pr-9 text-sm text-bit-text outline-none placeholder:text-bit-muted focus:border-bit-accent/60" />
          {draft && <button type="button" aria-label="Clear paper search" onClick={() => { cancelDebounce(); setDraft(''); setSelection({q:''}); }} className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center text-bit-muted hover:text-bit-text"><X size={16} /></button>}
        </div>
        <button className="inline-flex min-w-12 items-center justify-center gap-2 rounded-lg bg-bit-accent px-3 text-xs font-bold text-white hover:opacity-90 sm:px-5" type="submit">{loading ? <Loader2 size={16} className="animate-spin"/> : <Search size={16} />} <span className="hidden sm:inline">Search</span><span className="sr-only sm:hidden">Search</span></button>
      </form>
      {resultsView && subjectShortcuts.length > 0 && <div className="mt-4 hidden sm:block">
        <p className="mb-2 text-[10px] font-mono font-bold uppercase tracking-widest text-bit-muted">{selected.collection || selected.authority ? 'Subjects in this collection' : 'Subjects in these results'}</p>
        <div className="flex flex-wrap gap-2">
          {subjectShortcuts.map(facet => <button type="button" key={facet.value} aria-pressed={selected.subject === facet.value} onClick={() => setSelection({subject:selected.subject === facet.value ? '' : facet.value})} className={chipClass(selected.subject === facet.value)}>{facet.label}<span className="font-mono text-[10px] opacity-80">{contextualCounts ? count(facet.count) : ''}</span></button>)}
        </div>
      </div>}
    </section>

    {!resultsView ? <section aria-label="Exam categories" className="pb-8">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div><p className="mb-1 font-mono text-[10px] font-bold uppercase tracking-widest text-bit-muted">Browse the archive</p>
          <h2 className="font-display text-2xl font-bold text-bit-text">{categoryField === 'collection' ? 'Exam collections' : 'Exam authorities'}</h2>
          <p className="mt-1 text-xs text-bit-muted">Select a category to see its individual question papers.</p>
        </div>
        <button type="button" onClick={() => setSelection({browse:'all'}, false)} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-bit-accent/35 bg-bit-accent/10 px-4 py-2 text-xs font-semibold text-bit-accent hover:bg-bit-accent/20 focus-visible:outline focus-visible:outline-bit-accent">Browse all papers <ChevronRight size={15}/></button>
      </div>
      {error ? <div role="alert" className="rounded-xl border border-bit-border bg-bit-panel/35 p-8 text-center"><p className="font-semibold text-bit-text">The paper catalog is temporarily unavailable.</p><button onClick={()=>setAttempt(value=>value+1)} type="button" className={primaryActionClass+' mt-4'}>Try again</button></div>
      : loading && !categoryFacets.length ? <div role="status" aria-label="Loading exam categories" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">{Array.from({length:8},(_,i)=><div key={i} className="h-36 animate-pulse rounded-xl border border-bit-border bg-bit-panel/35"/>)}</div>
      : <div data-paper-categories className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
        {visibleCategories.map(facet=><button data-paper-category={facet.value} type="button" key={facet.value} onClick={()=>setSelection({[categoryField]:facet.value},false)} className="group relative flex min-h-36 min-w-0 flex-col overflow-hidden rounded-xl border border-bit-border bg-gradient-to-br from-bit-panel/70 to-bit-panel/20 p-3.5 text-left transition-all hover:-translate-y-1 hover:border-bit-accent/45 focus-visible:outline focus-visible:outline-bit-accent sm:p-5">
          <div className="mb-4 flex items-start justify-between gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-bit-accent/25 bg-bit-accent/10 text-bit-accent"><Library size={18} strokeWidth={1.7}/></span>
            <span className="rounded-full border border-bit-border bg-bit-bg/55 px-2 py-1 text-[10px] font-mono font-bold text-bit-muted">{count(facet.count)}</span>
          </div>
          <h3 className="mb-3 break-words font-display text-sm font-bold leading-snug text-bit-text group-hover:text-bit-accent" title={facet.label}>{facet.label}</h3>
          <span className="mt-auto inline-flex items-center gap-1 text-[10px] font-semibold text-bit-accent">Explore papers <ChevronRight size={13}/></span>
        </button>)}
      </div>}
      {categoryFacets.length > 12 && <button type="button" className={actionClass+' mt-5'} onClick={()=>setShowAllCategories(value=>!value)}>{showAllCategories ? 'Show fewer categories' : `Show all ${count(categoryFacets.length)} categories`}</button>}
      <p className="mt-5 text-xs leading-relaxed text-bit-muted">The archive is updated by YoBook. Browse all papers to include resources that do not have recorded category metadata.</p>
    </section> : <>
    <div className="mb-3 flex flex-wrap gap-1.5 sm:mb-5 sm:gap-2" aria-label="Paper classification">
      <button type="button" aria-pressed={!selected.kind} className={chipClass(!selected.kind)} onClick={() => setSelection({kind:''})}>All resources</button>
      {kindFacets.map(facet => <button type="button" key={facet.value} aria-pressed={selected.kind === facet.value} onClick={() => setSelection({kind:selected.kind === facet.value ? '' : facet.value})} className={chipClass(selected.kind === facet.value)}>{PAPER_KIND_LABELS[facet.value as keyof typeof PAPER_KIND_LABELS] || facet.label}<span className="font-mono text-[10px] opacity-80">{contextualCounts ? count(facet.count) : ''}</span></button>)}
    </div>
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_17.5rem]">
      <aside className="min-w-0 rounded-xl border border-bit-border bg-bit-panel/35 p-4 lg:sticky lg:top-24 lg:col-start-2 lg:row-start-1" aria-label="Papers filters">
        <div className="flex items-center justify-between gap-2">
          <h2 className="hidden items-center gap-2 text-sm font-semibold text-bit-text lg:flex"><Filter size={15} className="text-bit-accent"/> Filters</h2>
          <button type="button" className="inline-flex min-h-9 items-center gap-2 text-sm font-semibold text-bit-text lg:hidden" aria-expanded={mobileFilters} aria-controls="paper-filter-fields" onClick={() => setMobileFilters(value => !value)}><Filter size={16} className="text-bit-accent"/> Filters {activeFilters.length > 0 && <span className="rounded-full bg-bit-accent/10 px-2 py-1 text-xs text-bit-accent">{activeFilters.length}</span>}</button>
          {activeFilters.some(field=>field!=='collection') && <button type="button" onClick={resetFilters} className="min-h-9 text-xs font-semibold text-bit-accent hover:underline">Reset filters</button>}
        </div>
        <div id="paper-filter-fields" className={`mt-4 space-y-4 ${mobileFilters ? 'block' : 'hidden'} lg:block`}>
          {filters.map(field => <FacetSelect key={field} field={field} options={field === 'year' ? displayYearFacets : facets[field]} value={selected[field]} showCounts={contextualCounts} onChange={value => setSelection({[field]:value})} />)}
          <label className="block min-w-0">
            <span className="mb-1.5 block text-[10px] font-mono font-semibold uppercase tracking-[0.15em] text-bit-muted">Sorting</span>
            <select aria-label="Sorting" value={selected.sort} onChange={event => setSelection({sort: event.target.value as PaperSort})} disabled={!result?.meta.sort} className="min-h-11 w-full rounded-lg border border-bit-border bg-bit-bg px-3 py-2 text-sm text-bit-text outline-none focus:border-bit-accent disabled:opacity-60">
              <option value="latest">Newest first</option><option value="oldest">Oldest first</option><option value="title">Title A–Z</option>
            </select>
            {result && !result.meta.sort && <p className="mt-1 text-[10px] text-bit-muted">Sorting unavailable on this catalog version.</p>}
          </label>
          <p className="border-t border-bit-border pt-3 text-[11px] leading-relaxed text-bit-muted">{contextualCounts ? 'Counts reflect your search and other selected filters.' : 'Combine filters to narrow your results.'} BS and AD year labels remain separate.</p>
          <a href="https://yobook-api.vercel.app" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-bit-accent hover:underline">Catalog provided by YoBook <ArrowUpRight size={13}/></a>
        </div>
      </aside>

      <section aria-label="Paper results" className="min-w-0 lg:col-start-1 lg:row-start-1">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <h2 ref={resultsHeading} className="sr-only">Paper results</h2>
          <p role="status" aria-live="polite" className="text-xs text-bit-muted">{loading ? 'Loading papers…' : error ? 'Catalog unavailable' : result ? `${count(result.meta.total)} matching ${result.meta.total === 1 ? 'resource' : 'resources'} · ${count(result.meta.catalogTotal)} indexed` : ''}</p>
        </div>
        {Boolean(result?.meta.heldTotal) && <p className="mb-3 text-xs text-bit-muted">{count(result!.meta.heldTotal!)} archived resources temporarily hidden while their links are verified.</p>}
        {activeFilters.some(field => field !== 'collection' && field !== 'kind') && <div className="mb-4 flex flex-wrap gap-1.5" aria-label="Active paper filters">
          {activeFilters.filter(field => field !== 'collection' && field !== 'kind').map(field => <button className={chipClass(true)} type="button" key={field} onClick={() => setSelection({[field]:''})} aria-label={`Remove ${labels[field]} filter`}>{facets[field].find(option => option.value === selected[field])?.label || selected[field]} <X size={13}/></button>)}
        </div>}
        {loading ? <div role="status" className="bit-card-grid" aria-label="Loading paper cards">
          {Array.from({length:6}, (_, index) => <div key={index} className="min-w-0 animate-pulse rounded-xl border border-bit-border bg-bit-panel/40 p-4"><div className="mb-4 aspect-[4/5] w-full rounded bg-bit-border"/><div className="mb-2 h-4 w-4/5 rounded bg-bit-border"/><div className="h-3 w-3/5 rounded bg-bit-border"/></div>)}
        </div> : error ? <div role="alert" className="rounded-xl border border-bit-border bg-bit-panel/35 px-5 py-12 text-center">
          <FileText size={30} className="mx-auto mb-4 text-bit-accent"/><h3 className="font-display text-xl font-semibold text-bit-text">The paper catalog is temporarily unavailable.</h3>
          <p className="mx-auto mt-2 max-w-md text-sm text-bit-muted">Your search and filters have been kept. Try the live catalog again in a moment.</p><button onClick={() => setAttempt(value => value + 1)} type="button" className={primaryActionClass + ' mt-5'}>Try again</button>
        </div> : !result?.data.length ? <div className="rounded-xl border border-dashed border-bit-border bg-bit-panel/20 px-5 py-12 text-center">
          <Search size={28} className="mx-auto mb-4 text-bit-accent"/><h3 className="font-display text-xl font-semibold text-bit-text">No matching papers.</h3>
          <p className="mt-2 text-sm text-bit-muted">Try another search or remove a filter.</p><button className={primaryActionClass + ' mt-5'} type="button" onClick={clear}>Clear search and filters</button>
        </div> : <>
          <div className="bit-card-grid min-w-0" data-paper-view="cards">{result.data.map(paper => <PaperCard key={paper.id} paper={paper} query={query} onRead={onRead} from={from}/>)}</div>
          <nav aria-label="Paper catalog pagination" className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-bit-border bg-bit-panel/30 p-3">
            <div className="text-xs leading-relaxed text-bit-muted">
              <p>Showing {count((result.meta.page - 1) * PAPER_PAGE_SIZE + 1)}–{count(Math.min(result.meta.page * PAPER_PAGE_SIZE, result.meta.total))} of {count(result.meta.total)}</p>
              <p>{result.meta.sort === 'latest' ? 'Latest recorded dates first · undated last' : result.meta.sort === 'oldest' ? 'Oldest recorded dates first · undated last' : result.meta.sort === 'title' ? 'Title A–Z' : 'Catalog order'}</p>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" aria-label="Previous paper page" onClick={() => changePage(page - 1)} disabled={page <= 1} className={actionClass + ' disabled:opacity-40 disabled:cursor-not-allowed'}><ChevronLeft size={15}/><span className="hidden sm:inline">Previous</span></button>
              <span className="text-xs font-mono text-bit-muted">Page {page} / {result.meta.pages}</span>
              <button type="button" aria-label="Next paper page" onClick={() => changePage(page + 1)} disabled={page >= result.meta.pages} className={actionClass + ' disabled:opacity-40 disabled:cursor-not-allowed'}><span className="hidden sm:inline">Next</span><ChevronRight size={15}/></button>
            </div>
          </nav>
        </>}
      </section>
    </div></>}
  </div>;
};
export default PapersPage;
