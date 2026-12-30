import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, BookOpen, GraduationCap, Library, Search, Calculator, FlaskConical, Languages, Globe2, Landmark, HeartPulse, Leaf, Sprout, PawPrint, HardHat, Cpu, Zap, BriefcaseBusiness, Music2, Users, Scale, Map, BookText, Coins, Computer, Keyboard, ScrollText } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Book } from '@/types/index';
import BookCard from '@/components/BookCard';
import Seo from '@/components/Seo';
import { fetchYoBookCourseCollection, fetchYoBookTextbookCollection } from '@/services/bookService';
import { truncate } from '@/lib/seo';
import { buildCourseShelves, coursePaperPath, courseResourceSections, courseGradeCounts, type CourseGradeFilter } from '@/lib/courseShelves';
import { fetchPapers, parsePaperQuery, type PaperFacet } from '@/services/paperService';

interface CurriculumCoursesPageProps {
  onBookClick: (book: Book) => void;
  onRead: (book: Book) => void;
}

const courseIcons: Record<string, LucideIcon> = {
  Mathematics: Calculator, Science: FlaskConical, English: Languages, Nepali: Languages, Sanskrit: Languages,
  'Social Studies': Globe2, 'History and Culture': Landmark, 'Health and Physical Education': HeartPulse,
  'Sociology and Anthropology': Users, Economics: Coins, 'Environmental Studies': Leaf,
  'Political Science and Philosophy': Scale, 'Our Surroundings': Globe2, 'Animal Science': PawPrint,
  'Civil Engineering': HardHat, 'Computer Engineering': Cpu, 'Plant Science': Sprout, 'Electrical Engineering': Zap,
  'Occupation, Business and Technology Education': BriefcaseBusiness, Population: Users, Education: GraduationCap,
  'Moral Education': BookText, Music: Music2, 'Computer Science': Computer, Geography: Map,
  Accounting: Calculator, Curriculum: BookText, 'Technical and Vocational': HardHat, Civics: Landmark,
  'Ritual Studies': ScrollText, Sociology: Users, Typing: Keyboard,
};
const count = (value: number) => new Intl.NumberFormat('en').format(value);
const outlineButton = 'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-bit-border bg-bit-bg/45 px-3 py-2 text-xs font-semibold text-bit-muted transition-colors hover:border-bit-accent/40 hover:text-bit-accent focus-visible:outline focus-visible:outline-bit-accent';
const primaryButton = 'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-bit-accent/35 bg-bit-accent/10 px-3 py-2 text-xs font-semibold text-bit-accent hover:bg-bit-accent/20 focus-visible:outline focus-visible:outline-bit-accent';

const CurriculumCoursesPage: React.FC<CurriculumCoursesPageProps> = ({ onBookClick, onRead }) => {
  const [selectedCourse, setSelectedCourse] = useState<string | null>(null);
  const [books, setBooks] = useState<Book[]>([]);
  const [curriculumBooks, setCurriculumBooks] = useState<Book[]>([]);
  const [pastSubjects, setPastSubjects] = useState<PaperFacet[]>([]);
  const [papersUnavailable, setPapersUnavailable] = useState(false);
  const [partial, setPartial] = useState(false);
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState('');
  const [gradeFilter, setGradeFilter] = useState<CourseGradeFilter>('all');
  const [bookLimit, setBookLimit] = useState(12);
  const [guideLimit, setGuideLimit] = useState(6);
  const [activeSection, setActiveSection] = useState<"books" | "guides" | "papers">("books");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();

    const loadCourses = async () => {
      setLoading(true);
      setError('');
      try {
        const [textbookResult, courseResult, papersResult] = await Promise.allSettled([
          fetchYoBookTextbookCollection(controller.signal),
          fetchYoBookCourseCollection(controller.signal),
          fetchPapers(parsePaperQuery(new URLSearchParams({kind: 'past'})), controller.signal),
        ]);

        if (!isMounted) return;

        const allBooks: Book[] = [];

        if (textbookResult.status === 'fulfilled') {
          Object.values(textbookResult.value.rows).forEach((books) => allBooks.push(...books));
          allBooks.push(...textbookResult.value.ungraded);
        }

        setCurriculumBooks(allBooks);
        setBooks(courseResult.status === 'fulfilled' ? courseResult.value.books : []);
        setPastSubjects(papersResult.status === 'fulfilled' ? papersResult.value.facets.subject : []);
        setPapersUnavailable(papersResult.status === 'rejected');
        setPartial(textbookResult.status === 'rejected' || Boolean(textbookResult.status === 'fulfilled' && textbookResult.value.availability)
          || courseResult.status === 'rejected' || (courseResult.status === 'fulfilled' && courseResult.value.partial));
        if (courseResult.status === 'rejected') {
          setError('Course catalog is temporarily unavailable.');
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError('Failed to load course data.');
          setBooks([]);
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    void loadCourses();

    return () => { isMounted = false; controller.abort(); };
  }, [retry]);

  const courses = useMemo(() => buildCourseShelves(books, pastSubjects, curriculumBooks), [books, pastSubjects, curriculumBooks]);
  const selectedCourseData = courses.find(course => course.name === selectedCourse);
  const visibleCourses = courses.filter(course => course.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const totalCourses = courses.length;
  const sections = selectedCourseData ? courseResourceSections(selectedCourseData, gradeFilter) : null;
  const gradeOptions = selectedCourseData ? courseGradeCounts(selectedCourseData) : [];
  const selectedGradeLabel = gradeOptions.find(option => option.value === gradeFilter)?.label;
  const matchingResourceCount = (sections?.books.length ?? 0) + (sections?.guides.length ?? 0);
  const selectedPaperCount = selectedCourseData?.pastSubjects.reduce((sum, facet) => sum + facet.count, 0) || 0;
  const CourseIcon = selectedCourseData ? (courseIcons[selectedCourseData.name] || Library) : GraduationCap;
  const chooseCourse = (name: string) => {
    setSelectedCourse(name); setGradeFilter('all'); setBookLimit(12); setGuideLimit(6); setActiveSection('books');
    window.scrollTo({top: 0, behavior: 'auto'});
  };
  const clearCourse = () => { setSelectedCourse(null); setGradeFilter('all'); setQuery(''); window.scrollTo({top: 0, behavior: 'auto'}); };

  return (
    <div className="animate-fade-in pb-20 pt-2 md:pt-10" data-course-page>
      <Seo title="Browse by Course | BitLibrary" description={truncate('Browse educational courses and collections available in the BitLibrary archive.', 155)} canonicalPath="/curriculum/courses" keywords={['browse by course', 'educational courses', 'BitLibrary courses']}/>
      <section className="mb-5 border-b border-bit-border pb-5 md:mb-8 md:pb-8">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          {selectedCourseData ? <button type="button" onClick={clearCourse} className={outlineButton}><ChevronLeft size={15}/> All courses</button>
            : <Link to="/curriculum" className={outlineButton}><ArrowLeft size={15}/> Curriculum</Link>}
          {selectedCourseData && <span className="min-w-0 break-words text-xs text-bit-muted">{selectedCourseData.name}</span>}
        </div>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-bit-accent/25 bg-bit-accent/10 px-3 py-1 text-[10px] font-mono font-bold uppercase tracking-[0.16em] text-bit-accent"><CourseIcon size={14}/> {selectedCourseData ? 'Course shelf' : 'Browse by course'}</p>
            <h1 className="break-words font-display text-3xl font-bold tracking-tight text-bit-text md:text-5xl">{selectedCourseData?.name || 'Course shelves.'}</h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-bit-muted">{selectedCourseData ? 'Explore books, teacher guides and past papers for this subject.' : 'Explore available subject collections and find textbooks, learning resources and related past papers.'}</p>
          </div>
          <div className="flex self-start items-baseline gap-2 rounded-lg border border-bit-border bg-bit-panel/35 px-3 py-2 lg:min-w-32 lg:flex-col lg:items-center lg:gap-0 lg:px-4 lg:py-3 lg:text-center">
            <p className="font-display text-xl font-bold text-bit-text lg:text-2xl">{loading ? '—' : count(selectedCourseData ? (activeSection === 'papers' ? selectedCourseData.books.length : matchingResourceCount) : totalCourses)}</p>
            <p className="text-[10px] font-mono uppercase tracking-wide text-bit-muted lg:mt-1">{selectedCourseData ? 'Resources' : 'Courses'}</p>
          </div>
        </div>
      </section>
      {!loading && partial && <div role="status" className="mb-5 rounded-lg border border-bit-border bg-bit-panel/20 p-3 text-sm text-bit-muted">Some catalog sources are unavailable. Showing available resources. <button className="font-bold text-bit-accent" onClick={() => setRetry(value => value + 1)}>Retry</button></div>}
      {loading ? <div role="status" aria-label="Loading course shelves" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">{Array.from({length:8},(_,i)=><div key={i} className="h-36 animate-pulse rounded-xl border border-bit-border bg-bit-panel/35"/>)}</div>
      : selectedCourseData && sections ? <section>
        {activeSection !== 'papers' && <div className="mb-4 flex flex-wrap items-end gap-3">
          <label className="min-w-0 w-full sm:w-64">
            <span className="mb-1.5 block text-xs font-semibold text-bit-muted">Grade &amp; level</span>
            <select aria-label="Grade and level" value={gradeFilter} onChange={event => {setGradeFilter(event.target.value as CourseGradeFilter); setBookLimit(12); setGuideLimit(6);}} className="h-11 w-full rounded-lg border border-bit-border bg-bit-panel px-3 text-sm text-bit-text outline-none focus:border-bit-accent">
              {gradeOptions.filter(opt => opt.value === 'all').map(opt => <option key={opt.value} value={opt.value}>{opt.label} ({count(opt.count)})</option>)}
              <optgroup label="School levels">{gradeOptions.filter(opt => ['basic','secondary','upper-secondary'].includes(opt.value) && opt.count > 0).map(opt => <option key={opt.value} value={opt.value}>{opt.label} ({count(opt.count)})</option>)}</optgroup>
              <optgroup label="Individual grades">{gradeOptions.filter(opt => opt.value.startsWith('grade-') && opt.count > 0).map(opt => <option key={opt.value} value={opt.value}>{opt.label} ({count(opt.count)})</option>)}</optgroup>
              {gradeOptions.filter(opt => opt.value === 'unrecorded' && opt.count > 0).map(opt => <option key={opt.value} value={opt.value}>{opt.label} ({count(opt.count)})</option>)}
            </select>
          </label>
          {gradeFilter !== 'all' && <button type="button" className={outlineButton} onClick={()=>{setGradeFilter('all');setBookLimit(12);setGuideLimit(6);}}>Clear filter</button>}
        </div>}
        <div role="group" aria-label="Course resources" className="mb-6 flex gap-1 overflow-x-auto border-b sm:gap-2 border-bit-border pb-2">
          {([['books','Books',sections.books.length],['guides','Teacher guides',sections.guides.length],['papers','Past papers',selectedPaperCount]] as const).map(([key,label,total]) => <button key={key} aria-pressed={activeSection === key} type="button" onClick={()=>setActiveSection(key)} className={`min-h-11 shrink-0 rounded-lg border px-2 py-2 text-xs font-semibold transition-colors sm:px-3 sm:text-sm focus-visible:outline focus-visible:outline-bit-accent ${activeSection === key ? 'border-bit-accent/35 bg-bit-accent/10 text-bit-accent' : 'border-transparent text-bit-muted hover:bg-bit-panel/45 hover:text-bit-text'}`}>{label} <span className="ml-0.5 font-mono text-[10px] opacity-75 sm:ml-1 sm:text-xs">{papersUnavailable && key==='papers' ? '—' : count(total)}</span></button>)}
        </div>
        <div>
        {activeSection === 'papers' ? <section aria-label="Past papers for this course" className="rounded-xl border border-bit-border bg-bit-panel/30 p-5 sm:p-7">
          <h2 className="font-display text-xl font-semibold text-bit-text">Past papers</h2>
          <p className="mt-2 text-sm leading-relaxed text-bit-muted">Papers share this subject tag. The grade filter applies only to books and teacher guides; verify the exam authority, year and level before use.</p>
          {selectedCourseData.pastSubjects.map(facet => <Link key={facet.value} to={coursePaperPath(facet)} className={primaryButton+' mt-5'}>Browse {facet.label} past papers ({count(facet.count)}) <ChevronRight size={15}/></Link>)}
          {!selectedCourseData.pastSubjects.length && <p className="mt-4 text-sm text-bit-muted">{papersUnavailable ? 'Paper catalog is temporarily unavailable.' : 'No matching past-paper subject tag is recorded.'} <Link className="font-semibold text-bit-accent" to="/papers">Browse Exam Papers</Link></p>}
        </section> : (() => {
          const items = activeSection === 'books' ? sections.books : sections.guides;
          const limit = activeSection === 'books' ? bookLimit : guideLimit;
          const title = activeSection === 'books' ? 'Books in this course' : 'Teacher guides';
          return <section aria-label={title}>
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-xl font-semibold text-bit-text">{title}</h2>
              <p className="text-xs text-bit-muted">{count(items.length)} resources{gradeFilter !== 'all' && selectedGradeLabel ? ' · ' + selectedGradeLabel : ''}</p>
            </div>
            {items.length ? <div className="bit-card-grid min-w-0">{items.slice(0,limit).map(book => <BookCard key={book.id} variant="compact" book={book} onClick={onBookClick} onRead={onRead} courseResource researchResult/>)}</div> : <div className="rounded-xl border border-dashed border-bit-border bg-bit-panel/20 p-8 text-center"><BookOpen className="mx-auto mb-3 text-bit-accent" size={26}/><p className="text-sm text-bit-muted">No {activeSection === 'books' ? 'books' : 'teacher guides'} recorded for this course.</p></div>}
            {items.length > limit && <button className={outlineButton+' mt-5'} onClick={()=>activeSection === 'books' ? setBookLimit(value=>value+12) : setGuideLimit(value=>value+12)}>Show more ({count(Math.min(limit,items.length))} of {count(items.length)})</button>}
          </section>;
        })()}
        </div>
      </section> : courses.length ? <section aria-label="Course collections">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div><p className="mb-1 font-mono text-[10px] font-bold uppercase tracking-widest text-bit-muted">Browse the catalog</p><h2 className="font-display text-2xl font-bold text-bit-text">Available courses</h2><p className="mt-1 text-xs text-bit-muted">Choose a subject to explore its collection.</p></div>
          <div className="relative w-full sm:w-72"><Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-bit-muted"/><input aria-label="Search courses" placeholder="Search courses…" className="h-11 w-full rounded-lg border border-bit-border bg-bit-bg/55 pl-9 pr-3 text-sm text-bit-text outline-none focus:border-bit-accent" value={query} onChange={e=>setQuery(e.target.value)}/></div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
          {visibleCourses.map(course=>{
            const Icon = courseIcons[course.name] || Library;
            return <button key={course.name} data-course-name={course.name} type="button" onClick={()=>chooseCourse(course.name)} className="group relative flex min-h-36 min-w-0 flex-col overflow-hidden rounded-xl border border-bit-border bg-gradient-to-br from-bit-panel/70 to-bit-panel/20 p-3.5 text-left transition-all hover:-translate-y-1 hover:border-bit-accent/45 focus-visible:outline focus-visible:outline-bit-accent sm:p-5">
              <div className="mb-4 flex items-start justify-between gap-2"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-bit-accent/25 bg-bit-accent/10 text-bit-accent"><Icon size={21} strokeWidth={1.7}/></span><span className="rounded-full border border-bit-border bg-bit-bg/55 px-2 py-1 text-[10px] font-mono font-bold text-bit-muted">{count(course.books.length)}</span></div>
              <h3 className="mb-3 break-words font-display text-sm font-bold leading-snug text-bit-text group-hover:text-bit-accent" title={course.name}>{course.name}</h3>
              <span className="mt-auto inline-flex items-center gap-1 text-[11px] font-semibold text-bit-accent">Explore course <ChevronRight size={14}/></span>
            </button>;
          })}
          {!visibleCourses.length && <p className="col-span-full rounded-xl border border-dashed border-bit-border p-8 text-center text-sm text-bit-muted">No courses match your search.</p>}
        </div>
      </section> : <div role="alert" className="rounded-xl border border-dashed border-bit-border bg-bit-panel/20 px-6 py-12 text-center"><BookOpen size={30} className="mx-auto mb-4 text-bit-accent"/><p className="text-sm text-bit-muted">{error || 'No courses are available yet.'}</p><button className={primaryButton+' mt-4'} onClick={()=>setRetry(value=>value+1)}>Try again</button></div>}
    </div>
  );
};

export default CurriculumCoursesPage;
