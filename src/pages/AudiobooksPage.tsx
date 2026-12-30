import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Audiobook } from '@/types/index';
import {
  AUDIOBOOK_CATEGORIES,
  fetchAudiobooksByGenre,
  fetchInternetArchiveAudiobooks,
  fetchPopularAudiobooks,
  fetchProjectGutenbergAudiobooks,
  fetchYoBookAudiobooks,
  getAudiobookCategoryById,
  searchAudiobooks,
} from '@/services/audiobookService';
import AudiobookCard from '@/components/AudiobookCard';
import Seo from '@/components/Seo';
import { ArrowLeft, ArrowRight, Disc, Search, X } from 'lucide-react';
import { createItemListSchema } from '@/lib/seo';

interface AudiobooksPageProps {
  onAudiobookClick: (audiobook: Audiobook) => void;
}

const AUDIOBOOK_ROW_LIMIT = 6;
const AUDIOBOOK_CATEGORY_LIMIT = 6;
const AUDIOBOOK_CATEGORY_BATCH_SIZE = 24;
const AUDIOBOOK_CATEGORY_MAX_LIMIT = 120;
const AUDIOBOOK_SEARCH_LIMIT = 6;

interface ShelfDefinition {
  id: string;
  title: string;
  description: string;
  viewAllHref?: string;
  load: (signal: AbortSignal, onProgress: (items: Audiobook[]) => void) => Promise<Audiobook[]>;
}
interface ShelfState {
  items: Audiobook[];
  loading: boolean;
}
const EMPTY_SHELF: ShelfState = { items: [], loading: true };
const SHELVES: ShelfDefinition[] = [
  {
    id: 'popular', title: 'Popular listening',
    description: 'Well-known classics and public-domain recordings people return to often.',
    load: (signal, onProgress) => fetchPopularAudiobooks(AUDIOBOOK_ROW_LIMIT, signal, onProgress),
  },
  {
    id: 'gutenberg', title: 'Project Gutenberg audio',
    description: 'Public-domain Gutenberg audio books with direct MP3 and Ogg tracks.',
    load: (signal) => fetchProjectGutenbergAudiobooks(AUDIOBOOK_ROW_LIMIT, '', signal),
  },
  {
    id: 'archive', title: 'Internet Archive playable audio',
    description: 'Archive audio records filtered to only items with playable MP3 or Ogg files.',
    load: (signal) => fetchInternetArchiveAudiobooks(AUDIOBOOK_ROW_LIMIT, 'audio book', signal),
  },
  ...AUDIOBOOK_CATEGORIES.map((category): ShelfDefinition => ({
    id: category.id, title: category.label, description: category.description,
    viewAllHref: `/audiobooks/category/${category.id}`,
    load: () => fetchAudiobooksByGenre(category.genre, AUDIOBOOK_ROW_LIMIT),
  })),
  {
    id: 'yobook', title: 'YoBook education audio',
    description: 'Fast local-service learning audio from the YoBook education catalog.',
    load: (signal) => fetchYoBookAudiobooks(AUDIOBOOK_ROW_LIMIT, signal),
  },
];

const AudiobooksPage: React.FC<AudiobooksPageProps> = ({ onAudiobookClick }) => {
  const { categoryId } = useParams();
  const selectedCategory = getAudiobookCategoryById(categoryId);
  const isCategoryPage = Boolean(categoryId);
  const [shelves, setShelves] = useState<Record<string, ShelfState>>({});
  const shelfControllersRef = useRef(new Map<string, AbortController>());
  const [categoryResult, setCategoryResult] = useState<{ id: string; items: Audiobook[]; loading: boolean }>({ id: '', items: [], loading: true });
  const [categoryReload, setCategoryReload] = useState(0);
  const categoryAudiobooks = categoryResult.id === selectedCategory?.id ? categoryResult.items : [];
  const loading = categoryResult.id !== selectedCategory?.id || categoryResult.loading;
  const categoryLoadingMore = loading && categoryAudiobooks.length > 0;
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Audiobook[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const searchControllerRef = useRef<AbortController | null>(null);
  const [categoryRequest, setCategoryRequest] = useState({ categoryId: '', limit: AUDIOBOOK_CATEGORY_LIMIT });
  const currentCategoryLimit = selectedCategory && categoryRequest.categoryId === selectedCategory.id
    ? categoryRequest.limit
    : AUDIOBOOK_CATEGORY_LIMIT;

  const loadShelf = useCallback((shelf: ShelfDefinition) => {
    shelfControllersRef.current.get(shelf.id)?.abort();
    const controller = new AbortController();
    shelfControllersRef.current.set(shelf.id, controller);
    const { signal } = controller;
    setShelves((current) => ({ ...current, [shelf.id]: { items: current[shelf.id]?.items || [], loading: true } }));
    void Promise.resolve().then(() => shelf.load(signal, (items) => {
      if (!signal.aborted) setShelves((current) => ({ ...current, [shelf.id]: { items, loading: true } }));
    })).then((items) => {
      if (!signal.aborted) setShelves((current) => ({ ...current, [shelf.id]: { items, loading: false } }));
    }).catch(() => {
      if (!signal.aborted) setShelves((current) => ({
        ...current, [shelf.id]: { items: current[shelf.id]?.items || [], loading: false },
      }));
    }).finally(() => {
      if (shelfControllersRef.current.get(shelf.id) === controller) shelfControllersRef.current.delete(shelf.id);
    });
  }, []);

  useEffect(() => {
    if (isCategoryPage) return;
    // A slow archive, education provider or category must never block the
    // first available shelf. Cached shelves are also displayed immediately.
    SHELVES.forEach(loadShelf);
    return () => {
      shelfControllersRef.current.forEach((controller) => controller.abort());
      shelfControllersRef.current.clear();
    };
  }, [isCategoryPage, loadShelf]);

  useEffect(() => {
    if (!selectedCategory) return;
    let active = true;
    setCategoryResult((current) => ({
      id: selectedCategory.id, items: current.id === selectedCategory.id ? current.items : [], loading: true,
    }));
    void fetchAudiobooksByGenre(selectedCategory.genre, currentCategoryLimit)
      .then((items) => {
        if (active) setCategoryResult({ id: selectedCategory.id, items, loading: false });
      })
      .catch(() => {
        if (active) setCategoryResult((current) => ({ ...current, loading: false }));
      });
    return () => { active = false; };
  }, [selectedCategory, currentCategoryLimit, categoryReload]);

  useEffect(() => {
    setSearchResults([]);
    setHasSearched(false);
    setSearching(false);
    return () => searchControllerRef.current?.abort();
  }, [categoryId]);

  const handleLoadMoreCategoryAudiobooks = () => {
    if (!selectedCategory || categoryLoadingMore) return;
    setCategoryRequest({
      categoryId: selectedCategory.id,
      limit: Math.min(currentCategoryLimit + AUDIOBOOK_CATEGORY_BATCH_SIZE, AUDIOBOOK_CATEGORY_MAX_LIMIT),
    });
  };

  const clearSearch = () => {
    searchControllerRef.current?.abort();
    setSearchResults([]);
    setHasSearched(false);
    setSearching(false);
  };
  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = query.trim();
    clearSearch();
    if (!trimmed) return;
    const controller = new AbortController();
    searchControllerRef.current = controller;
    setSubmittedQuery(trimmed);
    setSearching(true);
    setHasSearched(true);
    void searchAudiobooks(trimmed, AUDIOBOOK_SEARCH_LIMIT, controller.signal)
      .then((items) => { if (!controller.signal.aborted) setSearchResults(items); })
      .catch(() => { if (!controller.signal.aborted) setSearchResults([]); })
      .finally(() => { if (!controller.signal.aborted) setSearching(false); });
  };

  const schemaItems = useMemo(() => (
    isCategoryPage ? (categoryResult.id === selectedCategory?.id ? categoryResult.items : []) : SHELVES.flatMap((shelf) => shelves[shelf.id]?.items || [])
  ), [categoryResult, isCategoryPage, selectedCategory, shelves]);
  const schema = useMemo(
    () => createItemListSchema(
      schemaItems.slice(0, 24).map((item) => ({
        name: item.title,
        path: `/audiobook/${item.id}`,
        image: item.coverUrl,
      })),
      selectedCategory ? `${selectedCategory.label} audiobooks on BitLibrary` : 'Public-domain audiobooks on BitLibrary'
    ),
    [schemaItems, selectedCategory]
  );

  const pageTitle = selectedCategory ? `${selectedCategory.label} Audiobooks` : 'Audiobooks';
  const pageDescription = selectedCategory
    ? selectedCategory.description
    : 'Browse public-domain audiobooks by category, or search by title and author.';

  return (
    <div className="animate-fade-in pb-24">
      <Seo
        title={`${pageTitle} | BitLibrary`}
        description={selectedCategory ? `Listen to ${selectedCategory.label.toLowerCase()} audiobooks on BitLibrary.` : 'Browse and listen to audiobooks from YoBook and LibriVox inside BitLibrary.'}
        canonicalPath={selectedCategory ? `/audiobooks/category/${selectedCategory.id}` : '/audiobooks'}
        keywords={['YoBook audiobooks', 'LibriVox audiobooks', 'free audiobooks', selectedCategory?.label || 'audiobook categories'].filter(Boolean)}
        structuredData={[schema]}
      />

      <header className="mb-6 border-b border-bit-border pb-6 md:mb-8 md:pb-7">
        {isCategoryPage && (
          <Link to="/audiobooks" className="mb-4 inline-flex items-center gap-2 text-xs font-semibold text-bit-muted transition-colors hover:text-bit-accent md:mb-5">
            <ArrowLeft size={14} />
            All audiobook categories
          </Link>
        )}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-5">
          <div>
            <p className="text-[10px] font-mono font-bold uppercase tracking-[0.24em] text-bit-accent">
              {selectedCategory ? 'Category' : 'Listen by category'}
            </p>
            <h1 className="mt-2 text-2xl font-display font-bold text-bit-text md:text-4xl">{pageTitle}</h1>
            <p className="mt-3 hidden max-w-2xl text-sm leading-7 text-bit-muted sm:block">{pageDescription}</p>
          </div>

          <form onSubmit={handleSubmit} className="w-full rounded-2xl border border-bit-border bg-bit-panel/35 p-2.5 lg:max-w-md md:p-3">
            <div className="flex gap-2">
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search title or author"
                className="min-w-0 flex-1 rounded-xl border border-bit-border bg-bit-bg/60 px-4 py-3 text-sm text-bit-text placeholder:text-bit-muted/60 focus:border-bit-accent/40 focus:outline-none"
              />
              <button className="inline-flex items-center justify-center rounded-xl bg-bit-accent px-4 py-3 text-white transition-transform active:scale-95" aria-label="Search audiobooks">
                {searching ? <Disc size={18} className="animate-spin" /> : <Search size={18} />}
              </button>
            </div>
          </form>
        </div>
      </header>

      {hasSearched && (
        <section className="mb-8 md:mb-10">
          <div className="mb-4 flex items-center justify-between gap-4 md:mb-5">
            <div>
              <p className="text-[10px] font-mono font-bold uppercase tracking-[0.2em] text-bit-accent">Search results</p>
              <h2 className="mt-2 text-2xl font-display font-bold text-bit-text">{submittedQuery}</h2>
            </div>
            <button
              type="button"
              onClick={() => {
                clearSearch();
                setQuery('');
              }}
              className="text-bit-muted transition-colors hover:text-bit-accent"
              aria-label="Clear search results"
            >
              <X size={16} />
            </button>
          </div>
          {searching ? (
            <AudiobookSkeletonGrid count={4} />
          ) : searchResults.length > 0 ? (
            <AudiobookGrid audiobooks={searchResults} onAudiobookClick={onAudiobookClick} />
          ) : (
            <div className="rounded-2xl border border-dashed border-bit-border bg-bit-panel/25 p-6 text-sm leading-6 text-bit-muted md:p-8 md:leading-7">
              No audiobooks found for that search. Try a title, author, or category name.
            </div>
          )}
        </section>
      )}

      {isCategoryPage ? (
        <section>
          {!selectedCategory ? (
            <div className="rounded-2xl border border-dashed border-bit-border bg-bit-panel/25 p-8 text-sm leading-7 text-bit-muted">
              This audiobook category was not found.
            </div>
          ) : loading && categoryAudiobooks.length === 0 ? (
            <AudiobookSkeletonGrid count={8} />
          ) : categoryAudiobooks.length ? (
            <>
              <AudiobookGrid audiobooks={categoryAudiobooks} onAudiobookClick={onAudiobookClick} />
              {(categoryLoadingMore || (categoryAudiobooks.length >= currentCategoryLimit && currentCategoryLimit < AUDIOBOOK_CATEGORY_MAX_LIMIT)) && (
                <div className="mt-6 flex justify-center md:mt-10">
                  <button
                    type="button"
                    onClick={handleLoadMoreCategoryAudiobooks}
                    disabled={categoryLoadingMore}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-bit-accent/30 bg-bit-panel/50 px-5 py-3 text-xs font-bold uppercase tracking-[0.18em] text-bit-accent transition-all hover:border-bit-accent hover:bg-bit-accent hover:text-white disabled:cursor-wait disabled:opacity-60"
                  >
                    {categoryLoadingMore ? <Disc size={16} className="animate-spin" /> : <ArrowRight size={16} />}
                    Load more
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="rounded-2xl border border-dashed border-bit-border bg-bit-panel/25 p-8 text-sm leading-7 text-bit-muted">
              No audiobooks are available in this category right now.
              <button type="button" className="ml-3 font-semibold text-bit-accent" onClick={() => setCategoryReload((attempt) => attempt + 1)}>Try again</button>
            </div>
          )}
        </section>
      ) : (
        <section className="space-y-8 md:space-y-12">
          <CategoryQuickLinks />
          {SHELVES.map((shelf) => {
            const state = shelves[shelf.id] || EMPTY_SHELF;
            return (
              <AudiobookShelf
                key={shelf.id}
                title={shelf.title}
                description={shelf.description}
                audiobooks={state.items}
                loading={state.loading}
                viewAllHref={shelf.viewAllHref}
                onRetry={() => loadShelf(shelf)}
                onAudiobookClick={onAudiobookClick}
              />
            );
          })}
        </section>
      )}
    </div>
  );
};

const CategoryQuickLinks = () => (
  <section>
    <p className="mb-2 text-[10px] font-mono font-bold uppercase tracking-[0.2em] text-bit-accent md:mb-3">Browse categories</p>
    <div className="flex gap-2 overflow-x-auto scrollbar-hide pb-1">
      {AUDIOBOOK_CATEGORIES.map((category) => (
        <Link
          key={category.id}
          to={`/audiobooks/category/${category.id}`}
          className="shrink-0 rounded-full border border-bit-border bg-bit-panel/35 px-4 py-2 text-xs font-semibold text-bit-muted transition-all hover:border-bit-accent/30 hover:text-bit-accent"
        >
          {category.label}
        </Link>
      ))}
    </div>
  </section>
);

interface AudiobookShelfProps {
  title: string;
  description: string;
  audiobooks: Audiobook[];
  loading: boolean;
  viewAllHref?: string;
  onRetry: () => void;
  onAudiobookClick: (audiobook: Audiobook) => void;
}

const AudiobookShelf: React.FC<AudiobookShelfProps> = ({ title, description, audiobooks, loading, viewAllHref, onRetry, onAudiobookClick }) => (
  <section>
    <div className="mb-4 flex items-center justify-between gap-3 md:mb-5 md:items-end md:gap-4">
      <div className="min-w-0 flex-1">
        <h2 className="text-lg font-display font-bold text-bit-text md:text-2xl">{title}</h2>
        <p className="mt-1 hidden text-sm leading-6 text-bit-muted sm:block md:mt-2">{description}</p>
      </div>
      {viewAllHref && (
        <Link to={viewAllHref} className="shrink-0 inline-flex items-center gap-1.5 text-[10px] font-semibold text-bit-accent transition-colors hover:text-bit-text md:gap-2 md:text-xs">
          View all
          <ArrowRight size={12} className="md:size-[14px]" />
        </Link>
      )}
    </div>

    {audiobooks.length > 0 ? (
      <div className="bit-card-grid" aria-busy={loading}>
        {audiobooks.slice(0, AUDIOBOOK_ROW_LIMIT).map((audiobook) => (
          <AudiobookCard key={audiobook.id} audiobook={audiobook} onClick={onAudiobookClick} variant="compact" />
        ))}
      </div>
    ) : loading ? (
      <AudiobookSkeletonRow />
    ) : (
      <div className="rounded-2xl border border-dashed border-bit-border bg-bit-panel/25 p-6 text-sm leading-7 text-bit-muted">
        This shelf is not available right now.
        <button type="button" className="ml-3 font-semibold text-bit-accent" onClick={onRetry}>Try again</button>
      </div>
    )}
  </section>
);

interface AudiobookGridProps {
  audiobooks: Audiobook[];
  onAudiobookClick: (audiobook: Audiobook) => void;
}

const AudiobookGrid: React.FC<AudiobookGridProps> = ({ audiobooks, onAudiobookClick }) => (
  <div className="bit-card-grid">
    {audiobooks.map((audiobook) => (
      <AudiobookCard key={audiobook.id} audiobook={audiobook} onClick={onAudiobookClick} variant="compact" />
    ))}
  </div>
);

const AudiobookSkeletonRow = () => (
  <div className="grid grid-cols-2 gap-x-3 gap-y-5 md:grid-cols-3 lg:grid-cols-6">
    {Array.from({ length: AUDIOBOOK_ROW_LIMIT }).map((_, index) => (
      <div key={index} className="h-[18rem] rounded-xl border border-bit-border bg-bit-panel/30 animate-shimmer" />
    ))}
  </div>
);

const AudiobookSkeletonGrid = ({ count }: { count: number }) => (
  <div className="grid grid-cols-2 gap-x-3 gap-y-6 md:grid-cols-3 lg:grid-cols-4 md:gap-x-6 md:gap-y-10">
    {Array.from({ length: count }).map((_, index) => (
      <div key={index} className="h-[22rem] rounded-xl border border-bit-border bg-bit-panel/30 animate-shimmer" />
    ))}
  </div>
);

export default AudiobooksPage;
