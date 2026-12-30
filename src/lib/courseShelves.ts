import type { Book } from '@/types/index';
import type { PaperFacet } from '@/services/paperService';

export interface CourseShelf { name: string; books: Book[]; pastSubjects: PaperFacet[]; gradeByBookId?: Map<string, Set<number>> }
const key = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
export type CourseGradeFilter = 'all' | 'basic' | 'secondary' | 'upper-secondary' | 'unrecorded' | `grade-${number}`;
const validGrade = (grade?: number): grade is number => Number.isInteger(grade) && grade! >= 1 && grade! <= 12;
function rememberGrade(shelf: CourseShelf, book: Book) {
  if (!validGrade(book.grade)) return;
  const grades = shelf.gradeByBookId ??= new Map();
  const known = grades.get(book.id) ?? new Set<number>();
  known.add(book.grade);
  grades.set(book.id, known);
}

export function matchesCourseGrade(shelf: CourseShelf, book: Book, filter: CourseGradeFilter): boolean {
  if (filter === 'all') return true;
  const grades = shelf.gradeByBookId?.get(book.id) ?? (validGrade(book.grade) ? new Set([book.grade]) : new Set<number>());
  if (filter === 'unrecorded') return grades.size === 0;
  // Nepal CEHRD Flash Report I: basic 1–8; secondary 9–12.
  // Grades 11–12 are a convenient browsing subset of secondary, not a distinct tier.
  if (filter === 'basic') return [...grades].some(grade => grade <= 8);
  if (filter === 'secondary') return [...grades].some(grade => grade >= 9);
  if (filter === 'upper-secondary') return [...grades].some(grade => grade >= 11);
  return grades.has(Number(filter.slice(6)));
}

export function courseGradeCounts(shelf: CourseShelf) {
  const options: {value: CourseGradeFilter;label: string;count: number}[] = [
    {value:'all',label:'All grades',count:shelf.books.length},
    {value:'basic',label:'Basic (Grades 1–8)',count:0},
    {value:'secondary',label:'Secondary (Grades 9–12)',count:0},
    {value:'upper-secondary',label:'Upper secondary (Grades 11–12)',count:0},
    ...Array.from({length:12}, (_,i)=>({value: `grade-${i+1}` as CourseGradeFilter, label:`Grade ${i+1}`,count:0})),
    {value:'unrecorded',label:'Grade not recorded',count:0},
  ];
  return options.map(opt=>({...opt,count:shelf.books.filter(book=>matchesCourseGrade(shelf,book,opt.value)).length}));
}
const generic = new Set(['textbook', 'textbooks', 'course materials', 'educational resource', 'education resources', 'teacher guide', 'teacher guides', 'unknown', 'other']);

export function buildCourseShelves(books: Book[], pastSubjects: PaperFacet[], curriculumBooks: Book[] = []): CourseShelf[] {
  const groups = new Map<string, CourseShelf>();
  for (const book of books) {
    if (book.questionPaperCount || book.question_papers?.length) continue;
    const subject = book.category?.trim();
    const name = book.collection_name?.trim() || subject;
    if (!name || generic.has(key(name))) continue;
    const id = key(name);
    let group = groups.get(id);
    if (!group) {
      group = { name, books: [], pastSubjects: pastSubjects.filter(facet => key(facet.value) === id) };
      groups.set(id, group);
    }
    rememberGrade(group, book);
    if (!group.books.some(existing => existing.id === book.id)) group.books.push(book);
  }
  // Textbooks enrich an existing source-defined shelf; a textbook's broad
  // fallback category (e.g. "Story") is not evidence of a new course.
  for (const book of curriculumBooks) {
    if (book.questionPaperCount || book.question_papers?.length) continue;
    const name = book.collection_name?.trim() || book.category?.trim();
    if (!name) continue;
    const group = groups.get(key(name));
    if (group) {
      rememberGrade(group, book);
      if (!group.books.some(existing => existing.id === book.id)) group.books.push(book);
    }
  }
  return [...groups.values()].sort((a, b) => b.books.length - a.books.length || a.name.localeCompare(b.name));
}

export const coursePaperPath = (facet: PaperFacet) => '/papers?' + new URLSearchParams({subject: facet.value, kind: 'past'}).toString();

/** Explicit teacher-facing labels only; a reference or study guide remains a book. */
export function isCourseTeacherGuide(book: Book): boolean {
  const markers = [book.title, ...(book.keywords || []), ...(book.subjects || []), book.providerSource || ''];
  return markers.some(marker => /teacher(?:['’]s|s['’]?)?[-\s]+(?:guide|guides|manual|handbook)|teacher-guides?|शिक्षक\s*(?:निर्देशिका|मार्गदर्शिका|सन्दर्शिका)|शिक्षण\s*निर्देशिका/i.test(marker));
}
export function courseResourceSections(shelf: CourseShelf, filter: CourseGradeFilter = 'all'): { books: Book[]; guides: Book[] } {
  const textbook = (book: Book) => (book.subjects || []).some(subject => key(subject) === 'textbook') || /^(?:textbook)\b/i.test(book.title);
  const matching = shelf.books.filter(book => matchesCourseGrade(shelf, book, filter));
  const books = matching.filter(book => !isCourseTeacherGuide(book)).sort((a,b) => Number(textbook(b)) - Number(textbook(a))
    || (a.grade ?? 99) - (b.grade ?? 99));
  const guides = matching.filter(isCourseTeacherGuide).sort((a,b) => (a.grade ?? 99) - (b.grade ?? 99));
  return { books, guides };
}
