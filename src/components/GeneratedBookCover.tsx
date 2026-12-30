import React from 'react';
import { BookOpen, FileText, Search } from 'lucide-react';
import { Book } from '@/types/index';
import { getBookAuthors } from '@/lib/authors';
import { HighlightedText } from './HighlightedText';

export const recordedCoverMetadata = (value?: string | null) => {
  const text = value?.trim() || '';
  return /^(unknown(?: author)?|not recorded|not available|n\/?a|none|untitled|-)$/i.test(text) ? '' : text;
};

type CoverKind = 'book' | 'paper' | 'research';
const folioPalette = {
  book: { accent: '#eda17e', ink: '#ffe6d5', medium: '#613729', deep: '#402118' },
  paper: { accent: '#b3c8ff', ink: '#dce8ff', medium: '#394c79', deep: '#202941' },
  research: { accent: '#a9dbbf', ink: '#d4f7e4', medium: '#326050', deep: '#18382f' },
};

interface FolioCoverProps {
  kind: CoverKind;
  title: string;
  label: string;
  author?: string | null;
  metadata?: string | null;
  searchQuery?: string;
  /** Existing category and bookmark controls live in the top corners. */
  cardChrome?: 'both' | 'bookmark';
  children?: React.ReactNode;
  courseResource?: boolean;
}

/** A single editorial folio family for catalog-generated art; never publisher artwork. */
export function FolioCover({ kind, title, label, author, metadata, searchQuery, cardChrome, children, courseResource }: FolioCoverProps) {
  const palette = folioPalette[kind];
  const Icon = kind === 'paper' ? FileText : kind === 'research' ? Search : BookOpen;
  const byline = recordedCoverMetadata(author);
  const devanagari = /[\u0900-\u097f]/.test(title);
  const detail = recordedCoverMetadata(metadata);
  return (
    <div data-generated-cover={kind} data-generated-book-cover={kind === 'book' || undefined}
      data-paper-cover={kind === 'paper' ? 'Catalog-generated cover' : undefined}
      data-cover-unavailable={courseResource || undefined}
      className="relative h-full w-full overflow-hidden text-left"
      style={{ containerType:'inline-size', color:palette.ink, background:`linear-gradient(145deg,${palette.medium},${palette.deep} 60%,#12171b)` }}>
      <div aria-hidden="true" className="absolute inset-y-0 left-[3%] w-px opacity-75" style={{background:palette.accent}} />
      <div aria-hidden="true" className="absolute inset-0 opacity-10" style={{backgroundImage:'repeating-linear-gradient(90deg,transparent 0 32px,#fff1 33px,transparent 34px 36px)'}} />
      <div aria-hidden="true" className="absolute right-[-25%] top-[10%] aspect-square w-[79%] -rotate-[15deg] rounded-[50%_50%_0_50%] border opacity-20" style={{borderColor:palette.accent}} />
      <div aria-hidden="true" className="absolute right-[-13%] top-[15%] aspect-square w-[65%] -rotate-[15deg] rounded-[50%_50%_0_50%] border opacity-[.12]" style={{borderColor:palette.accent}} />
      {children || (
        <div className="relative flex h-full min-h-0 flex-col" style={{padding:'clamp(8px,5cqw,17px) clamp(8px,6.5cqw,18px) clamp(7px,5cqw,15px) clamp(12px,8.7cqw,24px)'}}>
          <div className="flex min-h-0 shrink-0 items-start justify-between gap-1 font-mono font-bold uppercase tracking-widest" style={{color:palette.accent, minHeight:cardChrome ? 'clamp(30px,18cqw,43px)' : 'clamp(14px,7cqw,19px)', fontSize:'clamp(7px,3.4cqw,10px)'}}>
            {cardChrome === 'both' ? <span aria-hidden="true" /> : <span className="line-clamp-2" title={label}>{label}</span>}
            {!cardChrome && <Icon aria-hidden="true" size={17} strokeWidth={1.55} className="shrink-0" />}
          </div>
          <div className="mt-auto min-h-0">
            <div aria-hidden="true" className="mb-2 h-[2px] w-[15%] rounded-full" style={{background:palette.accent}} />
            <p className="line-clamp-5 break-words font-display font-bold" style={{fontSize:'clamp(12.5px,8.4cqw,23px)',lineHeight:devanagari ? 1.35 : 1.2,letterSpacing:devanagari ? 'normal' : '-0.025em'}} title={title}>
              <HighlightedText text={title} query={searchQuery}/>
            </p>
            {byline && <p className="mt-1.5 line-clamp-2 break-words" title={byline} style={{color:palette.accent,fontSize:'clamp(9px,4cqw,11px)',lineHeight:1.28}}>{byline}</p>}
          </div>
          <div className="mt-2 flex shrink-0 items-end justify-between gap-1 border-t pt-1.5 font-mono uppercase" style={{borderColor:'rgba(255,255,255,.16)', color:palette.accent,fontSize:'clamp(7.5px,3.6cqw,10px)',lineHeight:1.2,letterSpacing:'.04em'}}>
            {detail ? <span className="min-w-0 truncate" title={detail}>{detail}</span> : <span aria-hidden="true" />}
            <span className="shrink-0 text-right" title="Catalog-generated cover">Catalog<br/>generated</span>
          </div>
        </div>
      )}
    </div>
  );
}

export function GeneratedBookCover({ book, searchQuery, children, research, paper, courseResource, cardChrome }: { book: Book; searchQuery?: string; children?: React.ReactNode; research?: boolean; paper?: boolean; courseResource?: boolean; cardChrome?: FolioCoverProps['cardChrome'] }) {
  const author = getBookAuthors(book).map(entry => recordedCoverMetadata(entry.name)).filter(Boolean).slice(0,2).join(', ');
  const grade = book.grade ? `Class ${book.grade}` : '';
  // YoBook's legacy book year is typically its scrape timestamp, not an edition.
  const year = (research || (book.source !== 'YoBook' && !book.id.startsWith('yobook-'))) && book.year ? String(book.year) : '';
  const researchType = book.bookshelves?.find(value => ['Thesis','Report'].includes(value)) || recordedCoverMetadata(book.category.split(',')[0]) || 'Research';
  const researchLevel = book.bookshelves?.find(value => /bachelor|masters|m\.phil|ph\.?d/i.test(value));
  return <FolioCover kind={research ? 'research' : paper ? 'paper' : 'book'} title={book.title} label={research ? researchType : paper ? 'Exam collection' : courseResource ? 'Cover unavailable' : 'Book'} author={author} metadata={research ? [researchLevel,year].filter(Boolean).join(' · ') : [grade,year].filter(Boolean).join(' · ')} searchQuery={searchQuery} cardChrome={cardChrome} courseResource={courseResource}>{children}</FolioCover>;
}
