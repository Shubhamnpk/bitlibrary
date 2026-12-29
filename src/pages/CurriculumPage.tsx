import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Audiobook, Book } from '@/types/index';
import { CURRICULUM_GRADES } from '@/constants';
import { fetchYoBookGuideCollection, fetchYoBookTextbookCollection, isPriorCurriculumEdition } from '@/services/bookService';
import { fetchYoBookAudiobooks } from '@/services/audiobookService';
import BookCard from '@/components/BookCard';
import AudiobookCard from '@/components/AudiobookCard';
import { BookCardSkeleton, BookGridSkeleton } from '@/components/Skeletons';
import Seo from '@/components/Seo';
import AppSelect from '@/components/AppSelect';
import { ArrowRight, BookMarked, BookOpen, ChevronLeft, ChevronRight, GraduationCap, Headphones, LayoutGrid, LibraryBig, ListFilter, RotateCcw, Search } from 'lucide-react';
import { createFaqSchema, createItemListSchema, truncate } from '@/lib/seo';
import { dedupeBooks } from '@/lib/url-utils';
import { Link } from 'react-router-dom';
import {
  AudioGradeRows,
  CurriculumRegion,
  GradeRows,
  ResourceMode,
  dedupeAudiobooks,
  emptyAudioRows,
  emptyRows,
  filterAudiobooks,
  filterBooks,
  filterGuides,
  getAvailableCurriculumSubjects,
  matchesCurriculumRegion,
  modeLabels,
  regionLabels,
} from '@/lib/curriculum';
import MobileCurriculumFilters from '@/components/MobileCurriculumFilters';

interface CurriculumPageProps {
  onBookClick: (book: Book) => void;
  onAudiobookClick: (audiobook: Audiobook) => void;
  onRead: (book: Book) => void;
}

type LazyLoadStatus = 'idle' | 'loading' | 'loaded' | 'error';

const CurriculumPage: React.FC<CurriculumPageProps> = ({ onBookClick, onAudiobookClick, onRead }) => {
  const [curriculumRegion, setCurriculumRegion] = useState<CurriculumRegion>('nepal');
  const [selectedGrade, setSelectedGrade] = useState<number | 'all'>('all');
  const [selectedSubject, setSelectedSubject] = useState('all');
  const [resourceMode, setResourceMode] = useState<ResourceMode>('textbooks');
  const [gradeRows, setGradeRows] = useState<GradeRows>(() => emptyRows());
  const [ungradedBooks, setUngradedBooks] = useState<Book[]>([]);
  const [guideRows, setGuideRows] = useState<GradeRows>(() => emptyRows());
  const [ungradedGuides, setUngradedGuides] = useState<Book[]>([]);
  const [audioRows, setAudioRows] = useState<AudioGradeRows>(() => emptyAudioRows());
  const [curriculumAudiobooks, setCurriculumAudiobooks] = useState<Audiobook[]>([]);
  const [loading, setLoading] = useState(true);
  const [textbookAvailability, setTextbookAvailability] = useState<'fallback' | 'partial' | 'stale' | 'error' | null>(null);
  const [guideAvailability, setGuideAvailability] = useState<'fallback' | 'partial' | 'stale' | 'error' | null>(null);
  const [guidesStatus, setGuidesStatus] = useState<LazyLoadStatus>('idle');
  const [audioStatus, setAudioStatus] = useState<LazyLoadStatus>('idle');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();

    const loadTextbooks = async () => {
      setLoading(true);
      try {
        const textbookCollection = await fetchYoBookTextbookCollection(controller.signal);

        if (!isMounted) return;
        setTextbookAvailability(textbookCollection.availability ?? null);
        setGradeRows({ ...emptyRows(), ...textbookCollection.rows });
        setUngradedBooks(textbookCollection.ungraded);
      } catch (error) {
        if (!controller.signal.aborted) {
          console.error('[Curriculum Textbooks] Error:', error);
          setTextbookAvailability('error');
          setGradeRows(emptyRows());
          setUngradedBooks([]);
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    void loadTextbooks();

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, []);

  const loadTeacherGuides = useCallback(async (signal?: AbortSignal) => {
    if (guidesStatus === 'loading' || guidesStatus === 'loaded') return;

    setGuidesStatus('loading');
    try {
      const teacherGuides = await fetchYoBookGuideCollection(signal);
      setGuideAvailability(teacherGuides.availability ?? null);
      setGuideRows({ ...emptyRows(), ...teacherGuides.rows });
      setUngradedGuides(teacherGuides.ungraded);
      setGuidesStatus('loaded');
    } catch (error) {
      if (!signal?.aborted) {
        console.error('[Curriculum Guides] Error:', error);
        setGuideAvailability('error');
        setGuideRows(emptyRows());
        setUngradedGuides([]);
        setGuidesStatus('error');
      }
    }
  }, [guidesStatus]);

  const loadAudiobooks = useCallback(async (signal?: AbortSignal) => {
    if (audioStatus === 'loading' || audioStatus === 'loaded') return;

    setAudioStatus('loading');
    try {
      const featuredAudio = await fetchYoBookAudiobooks(100, signal);
      setAudioRows(emptyAudioRows());
      setCurriculumAudiobooks(dedupeAudiobooks(featuredAudio));
      setAudioStatus('loaded');
    } catch (error) {
      if (!signal?.aborted) {
        console.error('[Curriculum Audio] Error:', error);
        setAudioRows(emptyAudioRows());
        setCurriculumAudiobooks([]);
        setAudioStatus('error');
      }
    }
  }, [audioStatus]);

  useEffect(() => {
    const needsGuides = resourceMode === 'all' || resourceMode === 'teacher-guides';
    const needsAudio = curriculumRegion !== 'ncert' && (resourceMode === 'all' || resourceMode === 'audiobooks');
    if (!needsGuides && !needsAudio) return;

    if (needsGuides) void loadTeacherGuides();
    if (needsAudio) void loadAudiobooks();
  }, [curriculumRegion, loadAudiobooks, loadTeacherGuides, resourceMode]);

  const visibleRows = useMemo(() => {
    const grades = selectedGrade === 'all' ? CURRICULUM_GRADES : [selectedGrade];

    return grades.map((grade) => ({
      grade,
      books: filterBooks(gradeRows[grade] || [], selectedSubject, resourceMode, curriculumRegion),
      guides: filterGuides(guideRows[grade] || [], selectedSubject, resourceMode, curriculumRegion),
      audiobooks: filterAudiobooks(audioRows[grade] || [], selectedSubject, resourceMode, curriculumRegion),
      total: (gradeRows[grade] || []).filter((book) => matchesCurriculumRegion(book, curriculumRegion) && !isPriorCurriculumEdition(book)).length
        + (guideRows[grade] || []).filter((book) => matchesCurriculumRegion(book, curriculumRegion) && !isPriorCurriculumEdition(book)).length
        + (curriculumRegion === 'ncert' ? 0 : (audioRows[grade]?.length || 0)),
    }));
  }, [audioRows, curriculumRegion, gradeRows, guideRows, resourceMode, selectedGrade, selectedSubject]);

  const curriculumSubjects = useMemo(() => (
    getAvailableCurriculumSubjects(gradeRows, ungradedBooks, guideRows, ungradedGuides, curriculumAudiobooks, curriculumRegion)
  ), [curriculumAudiobooks, curriculumRegion, gradeRows, guideRows, ungradedBooks, ungradedGuides]);

  const {
    allVisibleBooks,
    allVisibleGuides,
    allVisibleAudiobooks,
    visibleUngradedBooks,
    visibleUngradedGuides,
    visibleCurriculumAudiobooks,
  } = useMemo(() => ({
    allVisibleBooks: visibleRows.flatMap((row) => row.books),
    allVisibleGuides: visibleRows.flatMap((row) => row.guides),
    allVisibleAudiobooks: visibleRows.flatMap((row) => row.audiobooks),
    visibleUngradedBooks: selectedGrade === 'all' ? filterBooks(ungradedBooks, selectedSubject, resourceMode, curriculumRegion) : [],
    visibleUngradedGuides: selectedGrade === 'all' ? filterGuides(ungradedGuides, selectedSubject, resourceMode, curriculumRegion) : [],
    visibleCurriculumAudiobooks: selectedGrade === 'all' ? filterAudiobooks(curriculumAudiobooks, selectedSubject, resourceMode, curriculumRegion) : [],
  }), [curriculumAudiobooks, curriculumRegion, resourceMode, selectedGrade, selectedSubject, ungradedBooks, ungradedGuides, visibleRows]);

  const hasActiveFilters = curriculumRegion !== 'all' || selectedGrade !== 'all' || selectedSubject !== 'all' || resourceMode !== 'textbooks';
  const activeCategory = `${regionLabels[curriculumRegion]} curriculum / ${selectedGrade === 'all' ? 'All grades' : `Grade ${selectedGrade}`}`;
  const guidesLoading = guidesStatus === 'loading';
  const audioLoading = audioStatus === 'loading';
  const supplementalLoading = guidesLoading || audioLoading;
  const availableBookCount = dedupeBooks(
    [...Object.values(gradeRows).flat(), ...ungradedBooks].filter((book) => matchesCurriculumRegion(book, curriculumRegion) && !isPriorCurriculumEdition(book))
  ).length;
  const availableGuideCount = dedupeBooks([
    ...Object.values(guideRows).flat(),
    ...ungradedGuides,
  ].filter((book) => matchesCurriculumRegion(book, curriculumRegion) && !isPriorCurriculumEdition(book))).length;
  const availableAudioCount = curriculumRegion === 'ncert' ? 0 : Object.values(audioRows).flat().length + curriculumAudiobooks.length;
  const availableCount = availableBookCount + availableGuideCount + availableAudioCount;
  const visibleResourceCount = allVisibleBooks.length + visibleUngradedBooks.length + allVisibleGuides.length + visibleUngradedGuides.length + allVisibleAudiobooks.length + visibleCurriculumAudiobooks.length;
  const guideCountLabel = guidesLoading ? '...' : guidesStatus === 'idle' ? 'on demand' : availableGuideCount;
  const audioCountLabel = curriculumRegion === 'ncert'
    ? 0
    : audioLoading
      ? '...'
      : audioStatus === 'idle'
        ? 'on demand'
        : availableAudioCount;

  const resetFilters = () => {
    setCurriculumRegion('nepal');
    setSelectedGrade('all');
    setSelectedSubject('all');
    setResourceMode('textbooks');
  };

  const scrollRow = (id: string, dir: 'left' | 'right') => {
    const el = document.getElementById(id);
    if (!el) return;
    const amount = el.clientWidth * 0.75;
    el.scrollBy({ left: dir === 'left' ? -amount : amount, behavior: 'smooth' });
  };

  const ScrollArrows = ({ id }: { id: string }) => (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={() => scrollRow(id, 'left')}
        className="flex h-7 w-7 items-center justify-center rounded-lg border border-bit-border text-bit-muted transition-all hover:border-bit-accent/40 hover:text-bit-text"
      >
        <ChevronLeft size={15} />
      </button>
      <button
        type="button"
        onClick={() => scrollRow(id, 'right')}
        className="flex h-7 w-7 items-center justify-center rounded-lg border border-bit-border text-bit-muted transition-all hover:border-bit-accent/40 hover:text-bit-text"
      >
        <ChevronRight size={15} />
      </button>
    </div>
  );

  return (
    <div className="animate-fade-in pb-20">
      <Seo
        title="Curriculum Books for Classes 1-12 | BitLibrary"
        description={truncate('Browse CDC Nepal and NCERT curriculum books by class, subject, textbooks, teacher guides, and learning resources inside BitLibrary.', 155)}
        canonicalPath="/curriculum"
        keywords={['curriculum books', 'NCERT books', 'CDC Nepal textbooks', 'CEHRD books', 'class 1 to 12 books', 'teacher guides']}
        structuredData={[
          {
            '@context': 'https://schema.org',
            '@type': 'CollectionPage',
            name: 'Curriculum Books',
            description: 'CDC Nepal and NCERT curriculum books for classes 1 through 12.',
            isPartOf: { '@type': 'Library', name: 'BitLibrary' },
          },
          ...(allVisibleBooks.length + visibleUngradedBooks.length > 0 ? [
            createItemListSchema(
              [...allVisibleBooks, ...visibleUngradedBooks].map((book) => ({
                name: book.title,
                path: `/book/${book.id}`,
                image: book.coverUrl,
              })),
              'Curriculum books on BitLibrary'
            ),
          ] : []),
          {
            '@context': 'https://schema.org',
            '@type': 'WebPage',
            speakable: { '@type': 'SpeakableSpecification', cssSelector: ['h1', 'h2'] },
          },
          createFaqSchema([
            { question: 'What are curriculum books?', answer: 'Curriculum books are textbooks and teacher guides published by educational boards like CDC Nepal and NCERT for school students.' },
            { question: 'Which classes are covered?', answer: 'BitLibrary covers curriculum books for classes 1 through 12 across subjects like Nepali, English, Mathematics, Science, and Social Studies.' },
            { question: 'Are teacher guides available?', answer: 'Yes, teacher guides and instructional manuals are available alongside textbooks for many grades and subjects.' },
          ]),
        ]}
      />

      <section className="mb-8 border-b border-bit-border pb-8">
        <div className="mb-5 hidden items-center gap-2 text-bit-accent sm:flex">
          <GraduationCap size={18} />
          <p className="text-[10px] font-mono font-bold uppercase tracking-[0.24em]">Curriculum</p>
        </div>
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="text-3xl font-display font-bold tracking-tight text-bit-text sm:text-5xl">Curriculum Library</h1>
            <p className="mt-4 hidden max-w-2xl text-sm leading-7 text-bit-muted sm:block">
              Browse CDC Nepal and NCERT school books grade by grade, with quick filters only when you need to narrow the shelf.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <span className="inline-flex items-center gap-2 rounded-lg border border-bit-border bg-bit-panel/25 px-3 py-2 text-[10px] font-mono uppercase tracking-widest text-bit-muted sm:px-4 sm:py-3 sm:text-xs">
              <LibraryBig size={13} className="text-bit-accent sm:size-[15px]" />
              {loading ? '...' : availableCount} resources
            </span>
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-bit-border bg-bit-panel/20 px-3 text-[10px] font-mono font-bold uppercase tracking-widest text-bit-text transition-all hover:border-bit-accent/50 lg:hidden"
            >
              <ListFilter size={14} />
              Filters
              {hasActiveFilters && (
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-bit-accent text-[7px] font-bold text-white">
                  {[curriculumRegion !== 'all', selectedGrade !== 'all', selectedSubject !== 'all', resourceMode !== 'textbooks'].filter(Boolean).length}
                </span>
              )}
            </button>
            <span className="hidden sm:inline-flex items-center gap-2 rounded-lg border border-bit-border bg-bit-panel/25 px-4 py-3 text-xs font-mono uppercase tracking-widest text-bit-muted">
              <Headphones size={15} className="text-bit-accent" />
              {loading ? '...' : audioCountLabel} audio
            </span>
            <span className="hidden sm:inline-flex items-center gap-2 rounded-lg border border-bit-border bg-bit-panel/25 px-4 py-3 text-xs font-mono uppercase tracking-widest text-bit-muted">
              <BookMarked size={15} className="text-bit-accent" />
              {loading ? '...' : guideCountLabel} guides
            </span>
            <span className="hidden sm:inline-flex items-center gap-2 rounded-lg border border-bit-border bg-bit-panel/25 px-4 py-3 text-xs font-mono uppercase tracking-widest text-bit-muted">
              <LayoutGrid size={15} className="text-bit-accent" />
              Grades 1-12
            </span>
            <AppSelect
              label="Board"
              value={curriculumRegion}
              onChange={(value) => {
                setCurriculumRegion(value as CurriculumRegion);
                setSelectedSubject('all');
              }}
              options={[
                { value: 'all', label: 'All' },
                { value: 'nepal', label: 'Nepal' },
                { value: 'ncert', label: 'NCERT' },
              ]}
              className="hidden sm:inline-flex"
              selectClassName="px-4 text-xs font-mono uppercase tracking-widest font-bold uppercase tracking-widest"
            />
            <Link
              to="/curriculum/subjects"
              className="hidden sm:inline-flex items-center gap-2 rounded-lg border border-bit-accent/40 bg-bit-accent/10 px-4 py-3 text-xs font-mono font-bold uppercase tracking-widest text-bit-accent transition-all hover:bg-bit-accent hover:text-white"
            >
              Browse subjects
              <ArrowRight size={14} />
            </Link>
            <Link
              to="/curriculum/courses"
              className="hidden sm:inline-flex items-center gap-2 rounded-lg border border-bit-border bg-bit-panel/20 px-4 py-3 text-xs font-mono font-bold uppercase tracking-widest text-bit-muted transition-all hover:border-bit-accent/40 hover:text-bit-text"
            >
              Browse courses
              <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      </section>

      {/* Mobile grade quick-select */}
      <div className="mb-5 grid grid-cols-7 gap-2 lg:hidden">
        <button
          type="button"
          onClick={() => setSelectedGrade('all')}
          className={`rounded-lg border py-2 text-[10px] font-mono font-bold uppercase tracking-widest transition-all ${
            selectedGrade === 'all'
              ? 'border-bit-accent bg-bit-accent text-white shadow-sm shadow-bit-accent/20'
              : 'border-bit-border bg-bit-panel/20 text-bit-muted hover:border-bit-accent/40 hover:text-bit-text'
          }`}
        >
          All
        </button>
        {CURRICULUM_GRADES.map((grade) => (
          <button
            key={grade}
            type="button"
            onClick={() => setSelectedGrade(grade)}
            className={`rounded-lg border py-2 text-sm font-mono font-bold transition-all ${
              selectedGrade === grade
                ? 'border-bit-accent bg-bit-accent text-white shadow-sm shadow-bit-accent/20'
                : 'border-bit-border bg-bit-panel/20 text-bit-muted hover:border-bit-accent/40 hover:text-bit-text'
            }`}
          >
            {grade}
          </button>
        ))}
      </div>

      {/* Desktop filter bar */}
      <section className="mb-10 hidden border-y border-bit-border bg-bit-bg/95 py-3 backdrop-blur-xl lg:block">
        <div className="flex flex-nowrap items-center gap-3 overflow-x-auto whitespace-nowrap pb-1">
          <div className="flex shrink-0 items-center gap-2 text-bit-accent">
            <ListFilter size={16} />
            <p className="text-[10px] font-mono font-bold uppercase tracking-[0.22em]">Filter</p>
          </div>

          <div className="flex shrink-0 flex-nowrap items-center gap-3">
            <AppSelect
              label="Subject"
              value={selectedSubject}
              onChange={setSelectedSubject}
              options={[
                { value: 'all', label: 'All subjects' },
                ...curriculumSubjects.map((subject) => ({ value: subject, label: subject })),
              ]}
              className="w-56"
              selectClassName="bg-bit-panel/20"
              size="sm"
            />

            <div className="flex h-10 rounded-lg border border-bit-border bg-bit-panel/20 p-1">
              {(Object.keys(modeLabels) as ResourceMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setResourceMode(mode)}
                  className={`flex items-center justify-center gap-1.5 rounded-md px-3 text-[9px] font-mono font-bold uppercase tracking-widest transition-all ${resourceMode === mode ? 'bg-bit-accent text-white' : 'text-bit-muted hover:text-bit-text'}`}
                >
                  {mode === 'stories' ? <Search size={13} /> : mode === 'textbooks' ? <BookOpen size={13} /> : mode === 'audiobooks' ? <Headphones size={13} /> : mode === 'teacher-guides' ? <BookMarked size={13} /> : <LayoutGrid size={13} />}
                  {modeLabels[mode]}
                </button>
              ))}
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-bit-border px-3 text-[9px] font-mono font-bold uppercase tracking-widest text-bit-muted transition-colors hover:border-bit-accent/50 hover:text-bit-text"
              >
                <RotateCcw size={13} />
                Reset
              </button>
            )}
          </div>
        </div>
        <div className="mt-4 border-t border-bit-border/60 pt-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="text-[10px] font-mono font-bold uppercase tracking-[0.22em] text-bit-muted">Grade</p>
            <button
              type="button"
              onClick={() => setSelectedGrade('all')}
              className={`h-10 rounded-lg border px-4 text-[10px] font-mono font-bold uppercase tracking-widest transition-all ${selectedGrade === 'all' ? 'border-bit-accent bg-bit-accent text-white shadow-lg shadow-bit-accent/20' : 'border-bit-border bg-bit-panel/20 text-bit-muted hover:border-bit-accent/50 hover:text-bit-text'}`}
            >
              All grades
            </button>
          </div>
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-12">
            {CURRICULUM_GRADES.map((grade) => (
              <button
                key={grade}
                type="button"
                aria-pressed={selectedGrade === grade}
                onClick={() => setSelectedGrade(grade)}
                className={`flex min-h-14 items-center justify-center rounded-lg border text-lg font-mono font-bold transition-all sm:min-h-16 ${selectedGrade === grade ? 'border-bit-accent bg-bit-accent text-white shadow-lg shadow-bit-accent/20' : 'border-bit-border bg-bit-panel/20 text-bit-muted hover:border-bit-accent/50 hover:bg-bit-panel/40 hover:text-bit-text'}`}
              >
                {grade}
              </button>
            ))}
          </div>
        </div>
      </section>



      <section>
        {!loading && (textbookAvailability || ((resourceMode === 'all' || resourceMode === 'teacher-guides') && guideAvailability)) && (
          <div role="status" className="mb-4 rounded-lg border border-bit-border bg-bit-panel/40 px-4 py-3 text-sm text-bit-muted">
            {textbookAvailability === 'error' || guideAvailability === 'error'
              ? 'Some curriculum resources are temporarily unavailable because the YoBook source cannot be reached.'
              : textbookAvailability === 'fallback' || guideAvailability === 'fallback'
                ? 'YoBook is temporarily unavailable. Showing a limited source catalog; some curriculum resources may be missing.'
                : textbookAvailability === 'stale' || guideAvailability === 'stale'
                  ? 'YoBook is temporarily unavailable. Showing the last saved curriculum catalog.'
                  : 'Some curriculum pages could not be loaded. Showing available resources.'}
          </div>
        )}
        {loading ? (
          selectedGrade === 'all' ? (
            <div className="space-y-10">
              {[1, 2, 3].map((grade) => (
                <div key={grade}>
                  <div className="mb-4 h-7 w-32 animate-shimmer rounded bg-bit-panel/40" />
                  <div className="flex gap-4 overflow-hidden">
                    {Array.from({ length: 5 }).map((_, index) => (
                      <div key={index} className="w-40 shrink-0 sm:w-44 lg:w-48">
                        <BookCardSkeleton />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <BookGridSkeleton count={8} />
          )
        ) : supplementalLoading && visibleResourceCount === 0 ? (
          <BookGridSkeleton count={8} />
        ) : visibleResourceCount > 0 ? (
          <div className="space-y-12">
            {visibleCurriculumAudiobooks.length > 0 && (
              <div className="border-b border-bit-border/60 pb-10">
                <div className="mb-5 flex items-center justify-between gap-4">
                  <h3 className="text-2xl font-display font-bold tracking-tight text-bit-text">Curriculum audiobooks</h3>
                  <ScrollArrows id="scroll-audio" />
                </div>
                <div id="scroll-audio" className="flex snap-x gap-4 overflow-x-auto scrollbar-hide pb-4">
                  {visibleCurriculumAudiobooks.map((audiobook, index) => (
                    <div
                      key={audiobook.id}
                      className="w-40 shrink-0 snap-start animate-fade-in-up sm:w-44 lg:w-48"
                      style={{ animationDelay: `${(index % 5) * 35}ms` }}
                    >
                      <div className="relative h-full">
                        <div className="absolute -top-3 left-3 z-20 rounded-full bg-bit-accent px-2 py-1 text-[8px] font-bold font-mono uppercase tracking-widest text-white shadow-[0_0_15px_rgba(var(--bit-accent-rgb),0.28)]">
                          Audio
                        </div>
                        <AudiobookCard variant="compact" audiobook={audiobook} onClick={onAudiobookClick} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {visibleRows.filter((row) => row.books.length > 0 || row.guides.length > 0 || row.audiobooks.length > 0).map((row) => (
              <div key={row.grade} id={`curriculum-grade-${row.grade}`} className="scroll-mt-32 border-b border-bit-border/60 pb-10 last:border-b-0">
                <div className="mb-5 flex items-center justify-between gap-4">
                  <h3 className="text-2xl font-display font-bold tracking-tight text-bit-text">Grade {row.grade}</h3>
                  {selectedGrade === 'all' && (
                    <div className="flex items-center gap-2">
                      <ScrollArrows id={`scroll-books-${row.grade}`} />
                      <button
                        type="button"
                        onClick={() => setSelectedGrade(row.grade)}
                        className="shrink-0 text-[10px] font-mono font-bold uppercase tracking-widest text-bit-accent hover:text-bit-text"
                      >
                        View all
                      </button>
                    </div>
                  )}
                </div>
                {row.guides.length > 0 && (
                  <div className="mb-7">
                    <div className="mb-3 flex items-center justify-between">
                      <div className="flex items-center gap-2 text-bit-accent">
                        <BookMarked size={15} />
                        <p className="text-[10px] font-mono font-bold uppercase tracking-[0.22em]">Guides</p>
                      </div>
                      {selectedGrade === 'all' && <ScrollArrows id={`scroll-guides-${row.grade}`} />}
                    </div>
                    <div id={selectedGrade === 'all' ? `scroll-guides-${row.grade}` : undefined} className={selectedGrade === 'all' ? 'flex snap-x gap-4 overflow-x-auto scrollbar-hide pb-4' : 'grid grid-cols-2 gap-x-3 gap-y-6 md:grid-cols-3 md:gap-x-6 lg:grid-cols-4 xl:grid-cols-5'}>
                      {row.guides.slice(0, selectedGrade === 'all' ? 4 : undefined).map((guide, index) => (
                        <div
                          key={guide.id}
                          className={`${selectedGrade === 'all' ? 'w-40 shrink-0 snap-start sm:w-44 lg:w-48' : ''} animate-fade-in-up`}
                          style={{ animationDelay: `${(index % 5) * 35}ms` }}
                        >
                          <div className="relative h-full">
                            <div className="absolute -top-3 left-3 z-20 rounded-full bg-bit-accent px-2 py-1 text-[8px] font-bold font-mono uppercase tracking-widest text-white shadow-[0_0_15px_rgba(var(--bit-accent-rgb),0.28)]">
                              Guide
                            </div>
                            <BookCard variant="compact" book={guide} onClick={onBookClick} onRead={onRead} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {(row.books.length > 0 || row.audiobooks.length > 0) && (
                <div id={selectedGrade === 'all' ? `scroll-books-${row.grade}` : undefined} className={selectedGrade === 'all' ? 'flex snap-x gap-4 overflow-x-auto scrollbar-hide pb-4' : 'grid grid-cols-2 gap-x-3 gap-y-6 md:grid-cols-3 md:gap-x-6 lg:grid-cols-4 xl:grid-cols-5'}>
                  {row.books.slice(0, selectedGrade === 'all' ? 8 : undefined).map((book, index) => (
                    <div
                      key={book.id}
                      className={`${selectedGrade === 'all' ? 'w-40 shrink-0 snap-start sm:w-44 lg:w-48' : ''} animate-fade-in-up`}
                      style={{ animationDelay: `${(index % 5) * 35}ms` }}
                    >
                      <BookCard variant="compact" book={book} onClick={onBookClick} onRead={onRead} />
                    </div>
                  ))}
                  {row.audiobooks.slice(0, selectedGrade === 'all' ? 4 : undefined).map((audiobook, index) => (
                    <div
                      key={audiobook.id}
                      className={`${selectedGrade === 'all' ? 'w-40 shrink-0 snap-start sm:w-44 lg:w-48' : ''} animate-fade-in-up`}
                      style={{ animationDelay: `${((row.books.length + index) % 5) * 35}ms` }}
                    >
                      <div className="relative h-full">
                        <div className="absolute -top-3 left-3 z-20 rounded-full bg-bit-accent px-2 py-1 text-[8px] font-bold font-mono uppercase tracking-widest text-white shadow-[0_0_15px_rgba(var(--bit-accent-rgb),0.28)]">
                          Audio
                        </div>
                        <AudiobookCard variant="compact" audiobook={audiobook} onClick={onAudiobookClick} />
                      </div>
                    </div>
                  ))}
                </div>
                )}
              </div>
            ))}
            {(visibleUngradedBooks.length > 0 || visibleUngradedGuides.length > 0) && (
              <div id="curriculum-others" className="scroll-mt-32 border-b border-bit-border/60 pb-10 last:border-b-0">
                <div className="mb-5 flex items-end justify-between gap-4">
                  <h3 className="text-2xl font-display font-bold tracking-tight text-bit-text">Others</h3>
                </div>

                {visibleUngradedBooks.length > 0 && (
                  <div className="mb-7">
                    <div className="mb-3 flex items-center justify-between">
                      <div className="flex items-center gap-2 text-bit-accent">
                        <BookOpen size={15} />
                        <p className="text-[10px] font-mono font-bold uppercase tracking-[0.22em]">Books</p>
                      </div>
                      {selectedGrade === 'all' && <ScrollArrows id="scroll-others-books" />}
                    </div>
                    <div id={selectedGrade === 'all' ? 'scroll-others-books' : undefined} className={selectedGrade === 'all' ? 'flex snap-x gap-4 overflow-x-auto scrollbar-hide pb-4' : 'grid grid-cols-2 gap-x-3 gap-y-6 md:grid-cols-3 md:gap-x-6 lg:grid-cols-4 xl:grid-cols-5'}>
                      {visibleUngradedBooks.slice(0, selectedGrade === 'all' ? 12 : undefined).map((book, index) => (
                        <div
                          key={book.id}
                          className={`${selectedGrade === 'all' ? 'w-40 shrink-0 snap-start sm:w-44 lg:w-48' : ''} animate-fade-in-up`}
                          style={{ animationDelay: `${(index % 5) * 35}ms` }}
                        >
                          <BookCard variant="compact" book={book} onClick={onBookClick} onRead={onRead} />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {visibleUngradedGuides.length > 0 && (
                  <div>
                    <div className="mb-3 flex items-center justify-between">
                      <div className="flex items-center gap-2 text-bit-accent">
                        <BookMarked size={15} />
                        <p className="text-[10px] font-mono font-bold uppercase tracking-[0.22em]">Guides</p>
                      </div>
                      {selectedGrade === 'all' && <ScrollArrows id="scroll-others-guides" />}
                    </div>
                    <div id={selectedGrade === 'all' ? 'scroll-others-guides' : undefined} className={selectedGrade === 'all' ? 'flex snap-x gap-4 overflow-x-auto scrollbar-hide pb-4' : 'grid grid-cols-2 gap-x-3 gap-y-6 md:grid-cols-3 md:gap-x-6 lg:grid-cols-4 xl:grid-cols-5'}>
                      {visibleUngradedGuides.slice(0, selectedGrade === 'all' ? 12 : undefined).map((guide, index) => (
                        <div
                          key={guide.id}
                          className={`${selectedGrade === 'all' ? 'w-40 shrink-0 snap-start sm:w-44 lg:w-48' : ''} animate-fade-in-up`}
                          style={{ animationDelay: `${(index % 5) * 35}ms` }}
                        >
                          <div className="relative h-full">
                            <div className="absolute -top-3 left-3 z-20 rounded-full bg-bit-accent px-2 py-1 text-[8px] font-bold font-mono uppercase tracking-widest text-white shadow-[0_0_15px_rgba(var(--bit-accent-rgb),0.28)]">
                              Guide
                            </div>
                            <BookCard variant="compact" book={guide} onClick={onBookClick} onRead={onRead} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-bit-border bg-bit-panel/20 px-6 py-20 text-center">
            <BookOpen size={38} className="mx-auto mb-5 text-bit-border" />
            <p className="font-mono text-xs uppercase tracking-[0.28em] text-bit-muted">{textbookAvailability === 'error' ? 'Curriculum textbooks are temporarily unavailable.' : 'No curriculum resources match these filters.'}</p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-6 inline-flex items-center gap-2 rounded-lg border border-bit-border px-4 py-3 text-[10px] font-mono font-bold uppercase tracking-widest text-bit-accent hover:border-bit-accent/50 hover:text-bit-text"
              >
                <RotateCcw size={13} />
                Show all grades
              </button>
            )}
          </div>
        )}
      </section>

      <MobileCurriculumFilters
        open={mobileFiltersOpen}
        onClose={() => setMobileFiltersOpen(false)}
        curriculumRegion={curriculumRegion}
        setCurriculumRegion={setCurriculumRegion}
        selectedSubject={selectedSubject}
        setSelectedSubject={setSelectedSubject}
        resourceMode={resourceMode}
        setResourceMode={setResourceMode}
        selectedGrade={selectedGrade}
        setSelectedGrade={setSelectedGrade}
        curriculumSubjects={curriculumSubjects}
        hasActiveFilters={hasActiveFilters}
        onReset={resetFilters}
      />
    </div>
  );
};

export default CurriculumPage;
