import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Book } from '@/types/index';
import { BookOpen, Bookmark, Files, Download } from 'lucide-react';
import { toggleSavedBook, useLocalUserState } from '@/lib/local-user';
import { readReaderEntry, getPdfReaderProgressKey } from '@/lib/storage-manager';
import { isPdfLikeUrl } from '@/lib/url-utils';
import { getStudyId } from '@/lib/pdf-reader-storage';
import { GeneratedBookCover } from './GeneratedBookCover';
import { HighlightedText } from './HighlightedText';
import { formatCompactAuthors, getBookAuthors } from '@/lib/authors';
import { getAccessMode } from '@/lib/access';
import { downloadResource, getBookDownloadOptions } from '@/lib/downloads';

interface BookCardProps {
  book: Book;
  onClick: (book: Book) => void;
  onRead?: (book: Book) => void;
  onAuthorClick?: (name: string) => void;
  variant?: 'compact' | 'full';
  searchQuery?: string;
  showProgress?: boolean;
  researchResult?: boolean;
  /** Course shelf cards use readable document fallback and uncropped publisher covers. */
  courseResource?: boolean;
}

const RESEARCH_SOURCES = new Set([
  'arXiv',
  'Semantic Scholar',
  'PubMed Central',
  'Europe PMC',
  'OpenAlex',
  'Crossref',
  'DataCite',
  'Unpaywall',
  'YoBook Research',
]);

const BookCard = React.memo<BookCardProps>(({ 
  book, 
  onClick, 
  onRead, 
  onAuthorClick, 
  variant = 'full',
  searchQuery,
  showProgress,
  researchResult = false,
  courseResource = false,
}) => {
  const navigate = useNavigate();
  const { state } = useLocalUserState();
  const [failedCover, setFailedCover] = React.useState<string | null>(null);
  const [failedProxy, setFailedProxy] = React.useState<string | null>(null);
  const isSaved = state.savedBooks.some((entry) => entry.id === book.id);
  const savedProgress = showProgress ? readReaderEntry<{ chapterIndex?: number; totalChapters?: number }>(getPdfReaderProgressKey(book.id)) : null;
  const hasChapterProgress = typeof savedProgress?.chapterIndex === 'number';
  const chapterIndex = hasChapterProgress ? (savedProgress!.chapterIndex ?? 0) : 0;
  const totalChapters = savedProgress?.totalChapters || (showProgress ? (book.chapterPdfUrls?.length || 0) : 0);
  const pdfUrl = showProgress && (chapterIndex === 0) ? (book.chapterPdfUrls?.[0]?.pdfUrl || (isPdfLikeUrl(book.downloadUrl) ? book.downloadUrl : null)) : null;
  const pageStudy = pdfUrl ? (() => {
    const storage = readReaderEntry<{ studies?: Record<string, { lastPage?: number; pageCount?: number }> }>('pdf');
    const s = storage?.studies?.[getStudyId(pdfUrl)];
    return s ? { lastPage: s.lastPage ?? null, pageCount: s.pageCount ?? null } : null;
  })() : null;

  const progressCurrent = hasChapterProgress ? chapterIndex : (pageStudy?.lastPage ?? 0);
  const progressTotal = hasChapterProgress ? totalChapters : (pageStudy?.pageCount || book.pages || 0);
  const hasProgress = showProgress && (hasChapterProgress || (pageStudy?.lastPage ?? 0) > 0);
  const progressLabel = hasChapterProgress ? 'ch' : 'p';
  const questionPaperCount = book.questionPaperCount || book.question_papers?.length || 0;
  const isQuestionPaperCollection = questionPaperCount > 0;
  const accessMode = getAccessMode(book);
  const downloadOptions = getBookDownloadOptions(book);
  const primaryDownloadOption = downloadOptions[0];
  const hidesResourceFormatBadges = book.source === 'YoBook'
    || book.source === 'Gutendex'
    || book.id.startsWith('yobook-')
    || book.id.startsWith('gutenberg-');
  const resourceFormats = Array.from(new Set(
    (hidesResourceFormatBadges ? [] : (book.resourceLinks || []))
      .map((link) => link.format)
      .filter((format) => ['html', 'pdf', 'text', 'xml', 'epub', 'package'].includes(format))
  )).slice(0, 4);
  const displayAuthors = getBookAuthors(book);
  const compactAuthorText = book.collection_name
    ? book.collection_name
    : formatCompactAuthors(displayAuthors, { maxVisible: variant === 'compact' ? 1 : 2 });
  const fullAuthorText = displayAuthors.map((author) => author.name).join(', ');
  const primaryAuthor = displayAuthors[0]?.name || book.author;
  const isResearchCover = !courseResource && (researchResult || RESEARCH_SOURCES.has(book.source || '') || /^(arxiv|s2|pmc|epmc|openalex|crossref|datacite|yobook-research)-/.test(book.id));

  // Generate a deterministic aesthetic gradient based on ID
  const gradients = [
    "from-orange-500/20 to-purple-900/40",
    "from-blue-500/20 to-cyan-900/40",
    "from-emerald-500/20 to-teal-900/40",
    "from-rose-500/20 to-pink-900/40",
    "from-amber-500/20 to-orange-900/40",
  ];
  const bgGradient = gradients[book.title.length % gradients.length];

  // Optimization: Image Proxy for better performance & WebP compression
  const originalCoverUrl = book.coverUrl && !/\/assets\/book-cover-placeholder\.svg(?:[?#]|$)/.test(book.coverUrl) ? book.coverUrl : null;
  const proxiedCoverUrl = originalCoverUrl && !courseResource && /^https?:\/\//i.test(originalCoverUrl)
    ? `https://images.weserv.nl/?url=${encodeURIComponent(originalCoverUrl)}&w=300&h=450&fit=cover&output=webp` : originalCoverUrl;
  // A failed image proxy is not proof that the real publisher artwork is unavailable.
  const visibleCoverUrl = failedProxy === proxiedCoverUrl ? originalCoverUrl : proxiedCoverUrl;
  const showOriginalCover = !!visibleCoverUrl && failedCover !== visibleCoverUrl;


  return (
    <div
      onClick={() => {
        onClick(book);
      }}
      className={`group relative flex h-full w-full flex-col overflow-hidden rounded-xl border border-bit-border bg-bit-panel/30 hover:bg-bit-panel/50 transition-all duration-300 cursor-pointer hover:-translate-y-1 hover:border-bit-accent/30 ${variant === 'compact' ? 'p-0' : 'shadow-sm'}`}
    >
      <div className={`absolute inset-0 bg-gradient-to-br ${bgGradient} opacity-0 group-hover:opacity-100 transition-opacity duration-500`} />

      {/* Decorative lines */}
      <div className="absolute top-0 right-0 p-3 opacity-20 group-hover:opacity-40 transition-opacity">
        <div className="w-16 h-[1px] bg-bit-text mb-1 ml-auto"></div>
        <div className="w-8 h-[1px] bg-bit-text ml-auto"></div>
      </div>

      <div className="relative z-10 flex flex-col h-full">
        {/* Cover Aspect Ratio container */}
        <div className="aspect-[4/5] w-full bg-gradient-to-b from-bit-panel/40 to-transparent flex items-center justify-center border-b border-bit-border shadow-md overflow-hidden group-hover:scale-[1.01] transition-transform duration-500 relative">

          {showOriginalCover ? (
            <img
              src={visibleCoverUrl!}
              loading="lazy"
              className={courseResource ? "w-full h-full object-contain bg-bit-panel/50" : researchResult ? "w-full h-full object-cover group-hover:scale-110 transition-transform duration-[3s] ease-out opacity-80 group-hover:opacity-100" : "w-full h-full object-cover opacity-100 transition-opacity duration-300"}
              alt={book.title}
              onError={() => {
                if (visibleCoverUrl === proxiedCoverUrl && proxiedCoverUrl !== originalCoverUrl) setFailedProxy(proxiedCoverUrl);
                else setFailedCover(visibleCoverUrl);
              }}
            />
          ) : (
            <GeneratedBookCover book={book} searchQuery={searchQuery} research={isResearchCover} paper={isQuestionPaperCollection} courseResource={courseResource} cardChrome={courseResource ? 'bookmark' : 'both'} />
          )}

          {/* Category is already shown in the course shelf header. */}
          {!courseResource && <button
            onClick={(e) => { e.stopPropagation(); navigate(`/category/${encodeURIComponent(book.category)}`); }}
            className="absolute top-3 left-3 z-30 max-w-[calc(100%-4.5rem)] truncate bg-bit-panel/80 backdrop-blur-md px-2 py-0.5 rounded border border-bit-border text-[9px] uppercase tracking-wider font-mono text-bit-accent shadow-sm hover:bg-bit-accent hover:text-white hover:border-bit-accent transition-all active:scale-95"
          >
            {book.category}
          </button>}
          
          <button
            onClick={(e) => { e.stopPropagation(); toggleSavedBook(book); }}
            className={`absolute top-3 right-3 z-30 h-9 w-9 rounded-full border backdrop-blur-md flex items-center justify-center transition-all active:scale-95 ${
              isSaved
                ? 'bg-bit-accent text-white border-bit-accent shadow-lg shadow-bit-accent/30'
                : 'bg-bit-panel/80 text-bit-muted border-bit-border hover:border-bit-accent hover:text-bit-accent'
            }`}
            aria-label={isSaved ? 'Remove bookmark' : 'Save bookmark'}
          >
            <Bookmark size={16} className={isSaved ? 'fill-current' : ''} />
          </button>

          {isQuestionPaperCollection && (
            <div className="absolute bottom-3 left-3 z-30 inline-flex max-w-[calc(100%-1.5rem)] items-center gap-1.5 rounded border border-bit-accent/30 bg-bit-bg/85 px-2 py-1 font-mono text-[9px] font-bold uppercase tracking-widest text-bit-accent shadow-sm backdrop-blur-md">
              <Files size={12} />
              {questionPaperCount} {questionPaperCount === 1 ? 'Paper' : 'Papers'}
            </div>
          )}


          {hasProgress && (
            <div className="absolute bottom-2 right-2 z-30 flex items-center justify-center">
              <svg viewBox="0 0 46 46" className="h-12 w-12 -rotate-90">
                <circle cx="23" cy="23" r="19" fill="rgba(0,0,0,0.6)" stroke="rgba(255,255,255,0.08)" strokeWidth="3" />
                {progressTotal > 0 && (
                  <circle cx="23" cy="23" r="19" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"
                    className="text-bit-accent"
                    strokeDasharray={119.38}
                    strokeDashoffset={119.38 * (1 - Math.min(progressCurrent / progressTotal, 1))} />
                )}
              </svg>
              <span className="absolute text-[9px] font-bold font-mono leading-none text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.6)]">
                {progressTotal > 0
                  ? `${Math.round((progressCurrent / progressTotal) * 100)}%`
                  : `${progressLabel}.${progressCurrent}`}
              </span>
            </div>
          )}
          {!courseResource && showOriginalCover && <div className="absolute inset-0 bg-gradient-to-t from-bit-panel/60 via-transparent to-transparent opacity-60 pointer-events-none" />}
        </div>

        {/* Content Sector */}
        <div className={`${variant === 'compact' ? 'min-h-[5.75rem] p-3.5' : 'p-5'} flex flex-col flex-1`}>
          <div className="flex flex-col h-full">
            <div className={variant === 'full' ? 'mb-4' : ''}>
              <h3 className={`font-display font-bold text-bit-text leading-tight group-hover:text-bit-accent transition-colors mb-1 ${researchResult ? 'min-w-0 text-sm' : variant === 'full' ? 'text-base min-h-[2.5rem] line-clamp-2' : 'text-sm line-clamp-1'}`} title={book.title}>
                <button type="button" onClick={event => { event.stopPropagation(); onClick(book); }} className={`block w-full min-w-0 text-left hover:text-bit-accent focus-visible:text-bit-accent ${variant === "full" && !researchResult ? "line-clamp-2" : "truncate"}`} aria-label={book.title} title={book.title}><HighlightedText text={book.title} query={searchQuery} /></button>
              </h3>
              {(compactAuthorText.trim() && !/^(?:unknown(?: author)?|not recorded|not available|n\/?a|none|-)$/i.test(compactAuthorText.trim())) && <button 
                onClick={(e) => { e.stopPropagation(); onAuthorClick?.(primaryAuthor); }}
                className={`${variant === 'compact' ? 'line-clamp-1' : 'line-clamp-2 min-h-[2rem]'} text-left text-[9px] text-bit-muted/70 hover:text-bit-accent font-mono tracking-widest uppercase transition-colors`}
                title={fullAuthorText}
              >
                {book.collection_name ? 'Collection ' : 'By '}<HighlightedText text={compactAuthorText} query={searchQuery} />
              </button>}
              {(resourceFormats.length > 0 || isQuestionPaperCollection) && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {isQuestionPaperCollection && (
                    <span className="rounded-full border border-bit-accent/30 bg-bit-accent/10 px-2 py-0.5 text-[8px] font-mono font-bold uppercase tracking-widest text-bit-accent">
                      {questionPaperCount} {questionPaperCount === 1 ? 'Paper' : 'Papers'}
                    </span>
                  )}
                  {resourceFormats.map((format) => (
                    <span
                      key={format}
                      className="rounded-full border border-bit-border bg-bit-bg/60 px-2 py-0.5 text-[8px] font-mono font-bold uppercase tracking-widest text-bit-accent"
                    >
                      {format}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {!courseResource && !researchResult && (accessMode === 'read' && onRead || accessMode === 'download' && primaryDownloadOption) && (
              <div className="mt-auto pt-2">
                <button type="button" onClick={event => { event.stopPropagation(); if (accessMode === 'read') onRead?.(book); else if (primaryDownloadOption) downloadResource(primaryDownloadOption); }} className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-1.5 py-1.5 text-xs font-medium text-bit-muted transition-colors hover:text-bit-accent focus-visible:outline focus-visible:outline-bit-accent group-hover:text-bit-accent">
                  {accessMode === 'read' ? <><BookOpen size={14}/> Read</> : <><Download size={14}/> Download</>}
                </button>
              </div>
            )}
            {!courseResource && researchResult && (
              <div className="mt-auto pt-3">
                <button type="button" onClick={event => { event.stopPropagation(); if (accessMode === 'read' && onRead) onRead(book); else onClick(book); }} className="w-full min-h-10 rounded-md border border-bit-accent/35 px-2 py-2 text-center text-xs font-semibold leading-tight text-bit-accent hover:bg-bit-accent/10 focus-visible:outline focus-visible:outline-bit-accent">
                  {accessMode === 'read' && onRead ? 'Read in BitLibrary' : 'View details'}
                </button>
              </div>
            )}
            {variant === 'full' && (
              <div className="mt-auto">
                <div className="flex items-center justify-between text-[9px] text-bit-muted/50 font-mono pt-2 border-t border-bit-border group-hover:border-bit-accent/20 transition-colors">
                  <span className="flex items-center gap-1 uppercase">NODE_{book.year || 'UNK'}</span>
                  <span className="flex items-center gap-1 uppercase">{book.pages || 'INF'}_PAGES</span>
                  <span className="flex items-center gap-1 uppercase">{book.popularity}%_RANK</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

export default BookCard;
