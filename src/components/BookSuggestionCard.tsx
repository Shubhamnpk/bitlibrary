import React from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, Search } from 'lucide-react';
import { getBookHref, type LinkableBook } from '@/lib/blogBookLinks';

interface SuggestedBook extends LinkableBook {
  author: string;
  category: string;
  coverUrl?: string;
}

interface BookSuggestionCardProps {
  book: SuggestedBook;
}

const PLACEHOLDER_COVER = '/assets/book-cover-placeholder.svg';

const BookSuggestionCard = React.memo<BookSuggestionCardProps>(({ book }) => {
  const navigate = useNavigate();
  const href = getBookHref(book);
  const isSearchFallback = href.startsWith('/search');
  const coverSrc = book.coverUrl || PLACEHOLDER_COVER;

  return (
    <button
      type="button"
      onClick={() => navigate(href)}
      className="group flex w-full items-start gap-4 rounded-xl border border-bit-border bg-bit-panel/30 p-4 text-left transition-all hover:-translate-y-1 hover:border-bit-accent/30 hover:bg-bit-panel/50 hover:shadow-lg hover:shadow-bit-accent/5"
    >
      <div className="h-20 w-14 shrink-0 overflow-hidden rounded-lg border border-bit-border bg-bit-panel/50">
        <img
          src={coverSrc}
          alt={book.title}
          loading="lazy"
          className="h-full w-full object-cover opacity-80 transition-opacity group-hover:opacity-100"
          onError={(e) => {
            const img = e.currentTarget;
            if (img.dataset.fallbackApplied === 'true') return;
            img.dataset.fallbackApplied = 'true';
            img.src = PLACEHOLDER_COVER;
          }}
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-1">
        <div>
          <p className="text-sm font-semibold text-bit-text line-clamp-2 group-hover:text-bit-accent transition-colors leading-snug">
            {book.title}
          </p>
          <p className="mt-1 text-[10px] font-mono text-bit-muted truncate">
            {book.author}
          </p>
        </div>
        <div className="mt-1 flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full border border-bit-border bg-bit-panel/40 px-2 py-0.5 text-[8px] font-mono uppercase tracking-widest text-bit-muted/70">
            {book.category}
          </span>
          {isSearchFallback ? (
            <Search size={12} className="ml-auto text-bit-accent/60 transition-colors group-hover:text-bit-accent" aria-hidden="true" />
          ) : (
            <BookOpen size={12} className="ml-auto text-bit-accent/60 transition-colors group-hover:text-bit-accent" aria-hidden="true" />
          )}
        </div>
      </div>
    </button>
  );
});

export default BookSuggestionCard;
