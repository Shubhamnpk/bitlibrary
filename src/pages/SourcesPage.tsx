import React, { useMemo, useState } from 'react';
import { ArrowLeft, ArrowUpRight, BookOpenText, Database, FileAudio, FileText, Globe2, Github, Image, Library, Microscope, Search, Sparkles, X } from 'lucide-react';
import Seo from '@/components/Seo';

interface SourcesPageProps {
  onBack: () => void;
}

type SourceCategory = 'books' | 'research' | 'audio' | 'dictionary' | 'media' | 'ai' | 'software';

interface SourceCredit {
  category: SourceCategory;
  name: string;
  role: string;
  credit: string;
  url: string;
}

const categoryConfig: Record<SourceCategory, {
  label: string;
  short: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}> = {
  books: { short: 'Books', label: 'Books and catalog metadata', icon: Library },
  research: { short: 'Research', label: 'Academic research metadata', icon: Microscope },
  audio: { short: 'Audio', label: 'Audiobooks and audio files', icon: FileAudio },
  dictionary: { short: 'Language', label: 'Dictionary and language tools', icon: BookOpenText },
  media: { short: 'Media', label: 'Images and media helpers', icon: Image },
  ai: { short: 'AI', label: 'AI-assisted features', icon: Sparkles },
  software: { short: 'Software', label: 'Open-source infrastructure', icon: Database },
};

const sourceCredits: SourceCredit[] = [
  {
    category: 'books',
    name: 'YoBook API',
    role: 'Primary connected catalog for Nepali, curriculum, and locally indexed books.',
    credit: 'Used for book records, curriculum grouping, source links, covers, and readable file metadata when available.',
    url: 'https://yobook-api.vercel.app',
  },
  {
    category: 'books',
    name: 'Gutendex and Project Gutenberg',
    role: 'Public-domain ebook discovery and classic literature metadata.',
    credit: 'Used for public-domain titles, authors, subjects, covers, and source links to Project Gutenberg works.',
    url: 'https://gutendex.com',
  },
  {
    category: 'books',
    name: 'Open Library',
    role: 'Open book catalog metadata, author records, cover IDs, and archive links.',
    credit: 'Used to widen search results and provide book metadata where matching records are available.',
    url: 'https://openlibrary.org',
  },
  {
    category: 'books',
    name: 'Internet Archive',
    role: 'Archive records, embedded readers, downloadable files, covers, and item metadata.',
    credit: 'Used for archive-backed book access and metadata when an item is available through archive.org.',
    url: 'https://archive.org',
  },
  {
    category: 'books',
    name: 'Google Books API',
    role: 'Supplemental book search, previews, descriptions, identifiers, and cover thumbnails.',
    credit: 'Used as an additional discovery source when broader web-scale book metadata helps the search flow.',
    url: 'https://developers.google.com/books',
  },
  {
    category: 'books',
    name: 'IT Bookstore API',
    role: 'Technology and programming book search metadata.',
    credit: 'Used for technical-book discovery where the upstream API has matching records.',
    url: 'https://api.itbook.store',
  },
  {
    category: 'books',
    name: 'CDC Nepal, CEHRD, and NCERT references',
    role: 'Curriculum labels and educational-source context.',
    credit: 'Used as source context when connected catalog records identify school books, teacher guides, or curriculum resources.',
    url: 'https://moecdc.gov.np',
  },
  {
    category: 'research',
    name: 'arXiv API',
    role: 'Preprint search for physics, mathematics, computer science, quantitative biology, and related fields.',
    credit: 'Used on the Research page and when Research APIs is enabled in general search; provides paper metadata, authors, abstracts, subject classes, and PDF links.',
    url: 'https://info.arxiv.org/help/api/index.html',
  },
  {
    category: 'research',
    name: 'Semantic Scholar API',
    role: 'Scholarly paper discovery, citation counts, abstracts, fields of study, and open-access PDF metadata.',
    credit: 'Used on the Research page and in opt-in general research search to widen academic discovery beyond book catalogs.',
    url: 'https://www.semanticscholar.org/product/api',
  },
  {
    category: 'research',
    name: 'PubMed Central API',
    role: 'Open biomedical and life-science article discovery through NCBI E-utilities.',
    credit: 'Used on the Research page and in opt-in general research search for PMC records, article metadata, journal names, dates, and source article links.',
    url: 'https://www.ncbi.nlm.nih.gov/pmc/tools/developers/',
  },
  {
    category: 'research',
    name: 'Unpaywall API',
    role: 'Open-access DOI resolution for scholarly articles.',
    credit: 'Used only when a Unpaywall contact email is configured; enriches DOI-bearing academic results with open-access links when available.',
    url: 'https://unpaywall.org/products/api',
  },
  {
    category: 'research',
    name: 'Europe PMC API',
    role: 'Biomedical and life-science publication search across PubMed, PMC, Agricola, patents, and related sources.',
    credit: 'Used on the Research page and in opt-in general research search; records without usable PDF, text, XML, HTML, or EPUB resources are filtered out.',
    url: 'https://europepmc.org/RestfulWebService',
  },
  {
    category: 'research',
    name: 'OpenAlex API',
    role: 'Open scholarly index for works, authors, venues, institutions, topics, citations, and open-access locations.',
    credit: 'Used on the Research page and in opt-in general research search to add broad scholarly discovery and citation context.',
    url: 'https://docs.openalex.org/api-entities/works/search-works',
  },
  {
    category: 'research',
    name: 'Crossref REST API',
    role: 'DOI and publication metadata for scholarly works deposited by publishers and repositories.',
    credit: 'Used on the Research page and in opt-in general research search to add DOI-backed metadata that can be enriched with open-access links.',
    url: 'https://www.crossref.org/documentation/retrieve-metadata/rest-api/',
  },
  {
    category: 'research',
    name: 'DataCite REST API',
    role: 'DOI metadata for datasets, software, reports, preprints, and other research outputs.',
    credit: 'Used on the Research page and in opt-in general research search to discover research outputs beyond journal articles.',
    url: 'https://support.datacite.org/docs/api',
  },
  {
    category: 'research',
    name: 'YoBook Research',
    role: 'Locally indexed academic research and educational publications.',
    credit: 'Used to discover Nepali research, theses, reports and source file links when available through the connected catalog.',
    url: 'https://yobook-api.vercel.app',
  },
  {
    category: 'research',
    name: 'Zenodo',
    role: 'Research repository records and associated files.',
    credit: 'Used to discover repository file links for DataCite-backed research records; availability and licensing depend on the original record.',
    url: 'https://zenodo.org',
  },
  {
    category: 'audio',
    name: 'LibriVox',
    role: 'Public-domain volunteer audiobook catalog and chapter audio.',
    credit: 'Used for audiobook discovery, narrator metadata, durations, genres, and public-domain audio files.',
    url: 'https://librivox.org',
  },
  {
    category: 'audio',
    name: 'Internet Archive audio hosting',
    role: 'Audio file delivery and archive-hosted media assets.',
    credit: 'Used when LibriVox or archive metadata points to hosted audio files on archive.org.',
    url: 'https://archive.org',
  },
  {
    category: 'audio',
    name: 'Project Gutenberg audio books',
    role: 'Public-domain audiobook pages with direct MP3 and Ogg audio tracks.',
    credit: 'Used as a supplemental audiobook source for selected public-domain classics.',
    url: 'https://www.gutenberg.org/browse/categories/1',
  },
  {
    category: 'dictionary',
    name: 'dictionaryapi.dev',
    role: 'English dictionary definitions, phonetics, examples, synonyms, and audio pronunciation links.',
    credit: 'Used only for English-script dictionary lookups.',
    url: 'https://dictionaryapi.dev',
  },
  {
    category: 'dictionary',
    name: 'Yo Shabdakosh Static API',
    role: 'Nepali dictionary entries for Devanagari-script searches.',
    credit: 'Used for Nepali word definitions, grammar labels, etymology, and senses through the published static JSON API.',
    url: 'https://shubhamnpk.github.io/yoshabdakosh/openapi.yaml',
  },
  {
    category: 'dictionary',
    name: 'dictionary-ne and Hunspell data',
    role: 'Nepali spellcheck dictionary data inside the local spellcheck panel.',
    credit: 'Used for spelling checks and suggestions, separate from dictionary definitions.',
    url: 'https://www.npmjs.com/package/dictionary-ne',
  },
  {
    category: 'dictionary',
    name: 'dictionary-en and nspell',
    role: 'English spellcheck and Hunspell-compatible spelling engine.',
    credit: 'Used to provide spelling checks and suggestions in supported language tools, independently of dictionary definitions.',
    url: 'https://www.npmjs.com/package/nspell',
  },
  {
    category: 'dictionary',
    name: 'nepalibhasha / nepali-fonts',
    role: 'Reference for font-specific legacy Nepali character assignments.',
    credit: 'MIT-licensed character-mapping reference for Preeti, Kantipur, Sagarmatha and Fontasy Himali. BitLibrary implements its own Unicode conversion pipeline; attribution is recorded in the repository documentation.',
    url: 'https://github.com/nepalibhasha/nepali-fonts/tree/c2dcb305600be9591f341c3748a72cd903b55c5f',
  },
  {
    category: 'dictionary',
    name: 'Unicode Consortium',
    role: 'Unicode text and extended grapheme-cluster standards.',
    credit: 'Unicode Standard Annex #29 informs selection boundaries for Devanagari, combining signs and other Unicode text.',
    url: 'https://www.unicode.org/reports/tr29/',
  },
  {
    category: 'media',
    name: 'wsrv.nl image proxy',
    role: 'Responsive image optimization for remote book and audiobook covers.',
    credit: 'Used to resize and serve cover images from upstream catalogs more consistently in the UI.',
    url: 'https://images.weserv.nl',
  },
  {
    category: 'media',
    name: 'Unsplash fallback images',
    role: 'Fallback visual placeholder when a book cover is missing or fails to load.',
    credit: 'Used only as a generic fallback image, not as a replacement for source-provided covers.',
    url: 'https://unsplash.com',
  },
  {
    category: 'media',
    name: 'Transparent Textures',
    role: 'Subtle interface texture used in selected visual surfaces.',
    credit: 'Used as a decorative texture asset where referenced by the app styles.',
    url: 'https://www.transparenttextures.com',
  },
  {
    category: 'ai',
    name: 'OpenRouter',
    role: 'Optional AI gateway for assisted search and generated reading context when configured.',
    credit: 'Used only when the app has an OpenRouter API key; generated output should be checked against original sources.',
    url: 'https://openrouter.ai',
  },
  {
    category: 'software',
    name: 'PDF.js',
    role: 'PDF rendering and reader support.',
    credit: 'Used to power PDF viewing and worker/WASM-assisted document rendering in the reading experience.',
    url: 'https://mozilla.github.io/pdf.js',
  },
  {
    category: 'software',
    name: 'Turn.js and pdf-lib',
    role: 'Page-turn interaction and PDF document manipulation.',
    credit: 'Used for the desktop flipbook experience and PDF export workflows.',
    url: 'https://www.npmjs.com/package/@ksedline/turnjs',
  },
  {
    category: 'software',
    name: 'React Markdown and remark-gfm',
    role: 'Markdown and GitHub Flavored Markdown rendering.',
    credit: 'Used to display formatted release notes, blog posts and supported reading content without executing raw HTML from release notes.',
    url: 'https://github.com/remarkjs/react-markdown',
  },
  {
    category: 'software',
    name: 'GitHub Releases API',
    role: 'Published release notes and version history.',
    credit: 'Used to fetch the project’s public releases. Available cached or bundled history is shown if the service is unavailable.',
    url: 'https://github.com/Shubhamnpk/bitlibrary/releases',
  },
  {
    category: 'software',
    name: 'React, Vite, Tailwind CSS, and lucide-react',
    role: 'Frontend application framework, build tooling, styling, and icons.',
    credit: 'Used to build the BitLibrary interface and interaction layer.',
    url: 'https://github.com/Shubhamnpk/bitlibrary',
  },
  {
    category: 'software',
    name: 'Convex',
    role: 'Connected backend capability for app data workflows where configured.',
    credit: 'Used by the project integration layer when a Convex deployment URL is provided.',
    url: 'https://www.convex.dev',
  },
];

const categories = Object.keys(categoryConfig) as SourceCategory[];
const totalFor = (category: SourceCategory) => sourceCredits.filter(source => source.category === category).length;

const SourcesPage: React.FC<SourcesPageProps> = ({ onBack }) => {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState<SourceCategory | 'all'>('all');
  const matches = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return sourceCredits.filter(source => (active === 'all' || source.category === active) && terms.every(term => [source.name, source.role, source.credit, categoryConfig[source.category].label].join(' ').toLowerCase().includes(term)));
  }, [active, query]);
  const groups = categories.map(category => ({ category, ...categoryConfig[category], credits: matches.filter(source => source.category === category) })).filter(group => group.credits.length);
  return (
    <div className="animate-fade-in px-4 pb-24 sm:px-6">
      <Seo title="Sources and Credits | BitLibrary" description="Explore the catalogs, research APIs, dictionaries, audiobook sources, and open-source tools used by BitLibrary." canonicalPath="/sources" keywords={['BitLibrary sources', 'open data attribution', 'dictionary credits', 'audiobook credits', 'open source credits']}/>
      <div className="mx-auto max-w-6xl">
        <button type="button" onClick={onBack} className="mb-5 inline-flex items-center gap-2 rounded-lg border border-bit-border px-4 py-2 text-xs font-semibold text-bit-muted hover:border-bit-accent"><ArrowLeft size={15}/> Back</button>
        <header className="overflow-hidden rounded-2xl border border-bit-border bg-bit-panel/45 p-5 sm:p-8 lg:p-10">
          <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_14rem] md:items-end">
            <div>
              <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-bit-accent"><Database size={18}/> Sources & credits</div>
              <h1 className="max-w-3xl font-display text-3xl font-bold leading-tight tracking-tight sm:text-5xl">Good knowledge starts with good sources.</h1>
              <p className="mt-4 max-w-2xl text-sm leading-7 text-bit-muted sm:text-base">Meet the people, public catalogs, research indexes, language datasets and software behind BitLibrary. Find out what each source provides and follow the original record.</p>
            </div>
            <dl className="grid grid-cols-2 gap-2 md:grid-cols-1">
              <div className="rounded-xl border border-bit-border bg-bit-bg/50 p-4"><dd className="font-display text-3xl font-bold text-bit-text">{sourceCredits.length}</dd><dt className="mt-1 text-xs text-bit-muted">Credit entries</dt></div>
              <div className="rounded-xl border border-bit-border bg-bit-bg/50 p-4"><dd className="font-display text-3xl font-bold text-bit-text">{categories.length}</dd><dt className="mt-1 text-xs text-bit-muted">Categories</dt></div>
            </dl>
          </div>
          <div className="relative mt-6 max-w-2xl">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-bit-muted" size={18}/>
            <input value={query} onChange={e => setQuery(e.target.value)} aria-label="Search sources and credits" placeholder="Find a source, API, dataset or library" className="h-12 w-full rounded-lg border border-bit-border bg-bit-bg pl-10 pr-10 text-sm outline-none focus:border-bit-accent"/>
            {query && <button type="button" onClick={()=>setQuery('')} aria-label="Clear source search" className="absolute right-3 top-1/2 -translate-y-1/2 text-bit-muted hover:text-bit-text"><X size={17}/></button>}
          </div>
        </header>

        <div className="mt-6 grid min-w-0 gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
          <aside className="min-w-0 space-y-4 lg:sticky lg:top-24 lg:self-start">
            <nav aria-label="Source categories" className="flex flex-wrap gap-2 lg:flex-col">
              <button type="button" aria-pressed={active === 'all'} onClick={()=>setActive('all')} className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-sm font-medium ${active === 'all' ? 'border-bit-accent/40 bg-bit-accent/10 text-bit-accent' : 'border-bit-border text-bit-muted hover:text-bit-text'}`}><span>All sources</span><span className="text-xs">{sourceCredits.length}</span></button>
              {categories.map(category => {const {icon:Icon,short} = categoryConfig[category]; return <button key={category} type="button" aria-pressed={active === category} onClick={()=>setActive(category)} className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-sm font-medium ${active === category ? 'border-bit-accent/40 bg-bit-accent/10 text-bit-accent' : 'border-bit-border text-bit-muted hover:text-bit-text'}`}><span className="flex items-center gap-2"><Icon size={16}/>{short}</span><span className="text-xs">{totalFor(category)}</span></button>;})}
            </nav>
            <div className="hidden rounded-xl border border-bit-border bg-bit-panel/30 p-4 lg:block">
              <Github size={20} className="mb-2 text-bit-accent"/>
              <h2 className="font-display text-sm font-bold">Help us keep credits accurate.</h2>
              <p className="my-2 text-xs leading-5 text-bit-muted">Found an outdated attribution or a missing source?</p>
              <a href="https://github.com/Shubhamnpk/bitlibrary/issues" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-bit-accent hover:underline">Report a correction <ArrowUpRight size={12}/></a>
            </div>
          </aside>
          <main className="min-w-0">
            <div className="mb-5 flex items-center justify-between gap-2 border-b border-bit-border pb-3">
              <h2 className="font-display text-xl font-bold">Source directory</h2>
              <p role="status" className="text-xs text-bit-muted">{matches.length} of {sourceCredits.length} entries</p>
            </div>
            {groups.map(({category,label,icon:Icon,credits}) => <section key={category} className="mb-7">
              <h3 className="mb-3 flex items-center gap-2 font-display text-lg font-bold"><Icon size={19} className="text-bit-accent"/>{label}</h3>
              <div className="grid gap-3 xl:grid-cols-2">
                {credits.map(source => <article key={source.name} data-source-credit={source.name} className="flex min-w-0 flex-col rounded-xl border border-bit-border bg-bit-panel/40 p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <h4 className="min-w-0 break-words font-display text-base font-bold leading-snug sm:text-lg">{source.name}</h4>
                    <a href={source.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${source.name}`} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-bit-border text-bit-accent hover:border-bit-accent"><ArrowUpRight size={17}/></a>
                  </div>
                  <p className="mt-2 text-sm leading-6 text-bit-text/90">{source.role}</p>
                  <p className="mt-3 flex-1 border-t border-bit-border pt-3 text-xs leading-6 text-bit-muted">{source.credit}</p>
                </article>)}
              </div>
            </section>)}
            {!matches.length && <div className="rounded-xl border border-dashed border-bit-border p-10 text-center"><Search size={26} className="mx-auto mb-3 text-bit-accent"/><h3 className="font-display text-lg font-bold">No matching sources</h3><p className="mt-1 text-sm text-bit-muted">Try another term or reset the category.</p><button type="button" onClick={()=>{setActive('all');setQuery('');}} className="mt-4 text-sm font-semibold text-bit-accent">Reset filters</button></div>}
          </main>
        </div>

        <section className="mt-8 grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-bit-border bg-bit-panel/30 p-5"><div className="flex items-center gap-2"><FileText size={20} className="text-bit-accent"/><h2 className="font-display text-lg font-bold">Rights and attribution</h2></div><p className="mt-3 text-sm leading-7 text-bit-muted">Availability is not a blanket license. Individual records can have different access, copyright and reuse terms. Check the original source and its license before republishing, distributing or citing material. External services may change or be unavailable.</p><a href="https://github.com/Shubhamnpk/bitlibrary" target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-bit-accent">Project source & documentation <ArrowUpRight size={14}/></a></div>
          <div className="rounded-xl border border-bit-accent/25 bg-bit-accent/5 p-5"><div className="flex items-center gap-2"><Globe2 size={20} className="text-bit-accent"/><h2 className="font-display text-lg font-bold">Part of the BitNepal ecosystem</h2></div><p className="mt-3 text-sm leading-7 text-bit-muted">BitLibrary helps you discover and read knowledge. Drishti makes Nepal’s civic, geographic and public datasets easier to explore. Both link back to the original data sources.</p><div className="mt-3 flex flex-wrap gap-4"><a href="https://drishti.bitnepal.net" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm font-semibold text-bit-accent">Explore Drishti <ArrowUpRight size={14}/></a><a href="https://drishti.bitnepal.net/sources" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm font-semibold text-bit-accent">Drishti sources <ArrowUpRight size={14}/></a></div></div>
        </section>
      </div>
    </div>
  );
};
export default SourcesPage;
