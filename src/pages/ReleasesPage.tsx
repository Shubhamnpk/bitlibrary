import React, { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, Headphones, Sparkles, Github, RefreshCw, ExternalLink } from 'lucide-react';
import Seo from '@/components/Seo';
import { fetchGitHubReleases, GITHUB_RELEASES_PAGE, mergeReleaseHistory, readCachedGitHubReleases, type ReleaseNote } from '@/lib/github-releases';

interface ReleasesPageProps {
  onBack: () => void;
}

const localReleaseNotes: ReleaseNote[] = [
  {
    version: 'v0.6.0',
    title: 'Reading progress, cache system, and library UX',
    status: 'Beta',
    summary: 'BitLibrary enters beta with reading progress tracking across chapter-based and single-PDF books, a proper cache management system, Gutenberg audiobooks, blog content, SEO foundations, and a significantly improved My Library experience.',
    changes: [
      'Reading progress indicators — circular SVG rings on BookCard and BookDetails show chapter or page completion with percentage.',
      'Chapter-based progress for NCERT multi-chapter PDFs and page-based progress for single-PDF books both persisted and displayed.',
      'Total chapters and page count are stored alongside progress data for accurate percentage calculation.',
      'Continue Reading section now shows all recently viewed books (no progress filter required) with drag-scroll and view-all link.',
      'My Library tools collapsed into a slide-in sidebar drawer accessible from a floating tab.',
      'History tab shows progress rings on books that have saved reading data.',
      'Cache management system with IndexedDB storage, selective cleanup, and per-category reporting (account, reader, API cache, page cache).',
      'Storage-report UI in My Library showing cache sizes, age, and source groups with selective cleanup.',
      'Local data reset with confirmation in My Library tools.',
      'Gutenberg audio API integration — LibriVox audiobooks surfaced alongside Gutenberg texts.',
      'Blog engine — BlogPage, BlogPostPage, and BlogTableOfContents components with JSON content source.',
      'Sitemap generation script and robots.txt for search engine indexing.',
      'JSON-LD structured data on book detail, author, category, curriculum, and search pages for better SEO.',
      'Canonical URLs and meta description/keywords tags across all major pages.',
      'Conditional Downloads and Impact Score rendering on BookDetails (hide when data unavailable).',
      'Storage architecture documentation and encrypted-to-generic IndexedDB migration.',
      'Reader improvements: read-aloud sentence highlighting, PMC image fallback, HTML document rendering support.',
      'Various styling polish across book cards, navigation, footer, and curriculum pages.',
      'Library tools sidebar is now compact and collapsible.',
      'BookCard progress indicators visible in My Library favorites and history.',
    ],
  },
  {
    version: 'v0.5.0',
    title: 'Reader study tools and smarter search',
    status: 'Released',
    summary: 'Made the PDF reader more useful for study sessions and tightened search behavior across books, audiobooks, and YoBook-powered educational content.',
    changes: [
      'YoBook-powered books and curriculum audiobooks are integrated into search, curriculum, and audiobook discovery.',
      'Search now uses a 2-character minimum, 400ms debounce, safer fast-typing URL sync, result limits, and pagination.',
      'PDF reader gained page slider polish, focus mode, touch zoom improvements, hidden scrollbars, and stable Turn.js desktop behavior.',
      'Study sidebar now includes bookmarks, grouped expandable highlights, removable highlights, and highlight color choices.',
      'Reader look controls now support background presets and persisted highlight colors for new selections.',
    ],
  },
  {
    version: 'v0.4.0',
    title: 'Audiobooks and saved audio',
    status: 'Released',
    summary: 'Added public-domain audiobook discovery and made audio feel like a first-class library item.',
    changes: [
      'Audiobooks page and dedicated audiobook detail route.',
      'Custom player with chapters, skip controls, speed control, and local progress resume.',
      'Saved audiobooks now appear in My Library favorites.',
      'Suggested audiobook rows are responsive across mobile, tablet, and desktop.',
    ],
  },
  {
    version: 'v0.3.0',
    title: 'My Library registry',
    status: 'Released',
    summary: 'Added local saved books, recently viewed items, recent searches, and profile/theme preferences.',
    changes: [
      'Saved book controls on cards and detail pages.',
      'Local-first user state without requiring accounts.',
      'Library filters for all items, recent items, and saved archive.',
    ],
  },
  {
    version: 'v0.2.0',
    title: 'Discovery routes',
    status: 'Released',
    summary: 'Improved search, category, author, and book detail flows so browsing has clearer paths.',
    changes: [
      'Search and browse routes for archive discovery.',
      'Author and category detail pages.',
      'Richer book details with metadata and related items.',
    ],
  },
  {
    version: 'v0.1.0',
    title: 'Library foundation',
    status: 'Released',
    summary: 'Established the first usable archive interface with navigation, catalog display, and reader flow.',
    changes: [
      'Home discovery surface.',
      'Book cards and reader shell.',
      'Core visual system and responsive layout.',
    ],
  },
];

const releaseHighlights = [
  {
    title: 'Reading progress tracking',
    body: 'Books now show circular progress rings on cards and detail pages. Chapter-based (NCERT multi-PDF) and page-based (single PDF) progress are both tracked, stored, and displayed with percentages.',
    icon: CheckCircle2,
  },
  {
    title: 'My Library overhaul',
    body: 'Continue Reading shows all recent books with drag-scroll. History tab includes progress indicators. Library tools are now a collapsible sidebar drawer. Cache management with per-category reporting and selective cleanup.',
    icon: Sparkles,
  },
  {
    title: 'SEO, blog & Gutenberg audio',
    body: 'Sitemap generation, JSON-LD structured data, canonical URLs, and meta tags for search visibility. Blog engine with rich posts. Gutenberg audiobooks surfaced alongside classic texts.',
    icon: Headphones,
  },
];

const getReleaseAnchor = (version: string) => `release-${encodeURIComponent(version.replace(/\./g, '-'))}`;

const ReleasesPage: React.FC<ReleasesPageProps> = ({ onBack }) => {
  const [remote, setRemote] = useState<ReleaseNote[]>(readCachedGitHubReleases);
  const [state, setState] = useState<'loading' | 'live' | 'fallback'>('loading');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState('loading');
    void fetchGitHubReleases(controller.signal).then(releases => {
      if (controller.signal.aborted) return;
      setRemote(releases);
      setState(releases.length ? 'live' : 'fallback');
    }).catch(() => {
      if (!controller.signal.aborted) setState('fallback');
    });
    return () => controller.abort();
  }, [attempt]);
  const releaseNotes = useMemo(() => mergeReleaseHistory(remote, localReleaseNotes), [remote]);
  const releaseStats = [
    { label: 'Latest release', value: remote[0]?.version || localReleaseNotes[0].version },
    { label: 'Releases shown', value: String(releaseNotes.length) },
    { label: 'Source', value: state === 'live' ? 'GitHub' : remote.length ? 'Cached releases' : 'Local history' },
  ];
  return (
    <div className="animate-fade-in pb-24 pt-4 md:pt-6">
      <Seo
        title="Release History | BitLibrary"
        description="Follow BitLibrary version history, shipped improvements, small changes, and development direction."
        canonicalPath="/releases"
        keywords={['BitLibrary releases', 'BitLibrary changelog', 'digital library version history', 'BitLibrary development']}
      />

      <div className="mx-auto max-w-5xl">
        <button
          onClick={onBack}
          className="mb-6 inline-flex items-center gap-2 rounded-lg border border-bit-border bg-bit-panel/30 px-5 py-2 text-[10px] font-mono font-bold uppercase tracking-[0.18em] text-bit-muted transition-all hover:border-bit-accent/30 hover:text-bit-accent"
        >
          <ArrowLeft size={14} />
          Back
        </button>

        <header className="relative mb-8 overflow-hidden rounded-[2rem] border border-bit-border bg-[linear-gradient(160deg,rgba(var(--bit-accent-rgb),0.1),rgba(var(--bit-panel),0.24)_42%,rgba(var(--bit-bg),0.02))] px-5 py-8 md:px-8 md:py-10">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-bit-accent/45 to-transparent" />
          <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full border border-bit-accent/15" />
          <div className="pointer-events-none absolute -right-6 top-12 h-24 w-24 rounded-full border border-bit-border/80" />

          <div className="relative flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
            <div className="max-w-3xl">
              <p className="text-[10px] font-mono uppercase tracking-[0.24em] text-bit-accent">Release History</p>
              <h1 className="mt-3 text-4xl font-display font-bold leading-tight text-bit-text md:text-6xl">
                BitLibrary is getting sharper with every build.
              </h1>
              <p className="mt-4 max-w-2xl text-sm leading-7 text-bit-muted md:text-base md:leading-8">
                Follow the shipped work behind reading, listening, discovery, local library memory, and the small fixes that make the archive feel calmer to use.
              </p>
            </div>
            <Link
              to="/roadmap"
              className="inline-flex w-fit items-center gap-2 rounded-lg border border-bit-border bg-bit-panel/45 px-4 py-2 text-[10px] font-mono font-bold uppercase tracking-[0.18em] text-bit-muted transition-all hover:border-bit-accent/30 hover:text-bit-accent"
            >
              Roadmap
              <ArrowRight size={13} />
            </Link>
          </div>

          <dl className="relative mt-8 grid gap-3 sm:grid-cols-3">
            {releaseStats.map((stat) => (
              <div key={stat.label} className="border border-bit-border bg-bit-panel/30 p-4">
                <dt className="text-[9px] font-mono uppercase tracking-[0.2em] text-bit-muted">{stat.label}</dt>
                <dd className="mt-2 text-2xl font-display font-bold text-bit-text">{stat.value}</dd>
              </div>
            ))}
          </dl>
        </header>

        <main className="space-y-8">
          {remote.length === 0 && <section className="grid gap-4 md:grid-cols-3">
            {releaseHighlights.map((highlight) => {
              const Icon = highlight.icon;

              return (
                <article key={highlight.title} className="rounded-xl border border-bit-border bg-bit-panel/25 p-5 transition-colors hover:border-bit-accent/20">
                  <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-bit-accent/10 bg-bit-accent/10 text-bit-accent">
                    <Icon size={18} />
                  </div>
                  <h2 className="mt-5 text-lg font-display font-bold text-bit-text">{highlight.title}</h2>
                  <p className="mt-3 text-sm leading-7 text-bit-muted">{highlight.body}</p>
                </article>
              );
            })}
          </section>}

          <div className="grid gap-8 lg:grid-cols-[1fr_18rem]">
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-bit-border pb-4">
                <div>
                  <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-bit-accent">Version timeline</p>
                  <h2 className="mt-2 text-2xl font-display font-bold text-bit-text">Shipped changes</h2>
                </div>
                <div className="flex items-center gap-2">
                  <a href={GITHUB_RELEASES_PAGE} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-xs font-semibold text-bit-muted hover:text-bit-accent"><Github size={16} /> GitHub</a>
                  <button type="button" aria-label="Refresh releases" title="Refresh releases" disabled={state === 'loading'} onClick={() => setAttempt(value => value + 1)} className="rounded-lg border border-bit-border p-2 text-bit-muted hover:text-bit-accent disabled:opacity-50">
                    <RefreshCw size={15} className={state === 'loading' ? 'animate-spin' : ''}/>
                  </button>
                </div>
              </div>
              <p role="status" className="text-xs leading-5 text-bit-muted">
                {state === 'loading' ? 'Checking GitHub for new releases…' : state === 'live' ? 'Synced from GitHub · older local history retained' : remote.length ? 'GitHub is unavailable · showing cached releases and local history' : 'GitHub releases unavailable · showing local release history'}
              </p>

              {releaseNotes.map((release) => (
                <article
                  id={getReleaseAnchor(release.version)}
                  key={release.version}
                  className="relative scroll-mt-28 rounded-xl border border-bit-border bg-bit-panel/25 p-5 transition-colors hover:border-bit-accent/20 md:p-6"
                >
                  <div className="absolute left-0 top-6 h-8 w-1 bg-bit-accent" />
                  <div className="flex flex-col gap-3 pl-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="max-w-xl">
                      <div className="flex flex-wrap items-center gap-3">
                        <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-bit-accent">{release.version}</p>
                        <span className="rounded-md border border-bit-border bg-bit-panel/45 px-2.5 py-1 text-[9px] font-mono uppercase tracking-[0.16em] text-bit-muted">
                          {release.status}
                        </span>
                      </div>
                      <h3 className="mt-2 text-xl font-display font-bold text-bit-text md:text-2xl">{release.title}</h3>
                      {release.publishedAt && <p className="mt-2 text-xs text-bit-muted">{new Date(release.publishedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}</p>}
                    </div>
                    {release.githubUrl ? <a href={release.githubUrl} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1.5 text-xs text-bit-accent hover:text-bit-text">View release <ExternalLink size={13}/></a> : <span className="shrink-0 text-[10px] text-bit-muted">Local history</span>}
                  </div>
                  {release.githubUrl ? (
                    <div className="prose prose-bit mt-5 max-w-none [overflow-wrap:anywhere] pl-2 text-sm leading-7 text-bit-muted">
                      {release.markdown ? <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={{
                        a: ({node: _node, ...props}) => <a {...props} target="_blank" rel="noopener noreferrer"/>,
                        img: ({alt}) => <span>{alt || 'Release image — view on GitHub'}</span>,
                      }}>{release.markdown}</ReactMarkdown> : <p>View the release on GitHub for details.</p>}
                    </div>
                  ) : <>
                  <p className="mt-4 pl-2 text-sm leading-7 text-bit-muted">{release.summary}</p>
                  <ul className="mt-5 space-y-2 pl-2">
                    {(release.changes || []).map((change) => (
                      <li key={change} className="flex gap-3 text-sm leading-6 text-bit-muted">
                        <CheckCircle2 size={14} className="mt-1 shrink-0 text-bit-accent" />
                        <span>{change}</span>
                      </li>
                    ))}
                  </ul>
                  </>}
                </article>
              ))}
            </section>

            <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
              <section className="rounded-xl border border-bit-border bg-bit-panel/25 p-5">
                <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-bit-accent">Versions</p>
                <div className="mt-4 grid gap-2">
                  {releaseNotes.map((release) => (
                    <a
                      key={release.version}
                      href={`#${getReleaseAnchor(release.version)}`}
                      className="group flex items-center justify-between rounded-lg border border-bit-border bg-bit-panel/25 px-3 py-2 text-[10px] font-mono uppercase tracking-[0.16em] text-bit-muted transition-all hover:border-bit-accent/30 hover:text-bit-accent"
                    >
                      <span>{release.version}</span>
                      <span className="max-w-24 truncate text-[9px] text-bit-muted/70 transition-colors group-hover:text-bit-accent/80">
                        {release.status}
                      </span>
                    </a>
                  ))}
                </div>
              </section>

            </aside>
          </div>
        </main>
      </div>
    </div>
  );
};

export default ReleasesPage;
