import type { Book } from '@/types/index';
import type { PaperFacet } from '@/services/paperService';

export interface CourseShelf { name: string; books: Book[]; pastSubjects: PaperFacet[] }
const key = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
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
    if (!group.books.some(existing => existing.id === book.id)) group.books.push(book);
  }
  // Textbooks enrich an existing source-defined shelf; a textbook's broad
  // fallback category (e.g. "Story") is not evidence of a new course.
  for (const book of curriculumBooks) {
    if (book.questionPaperCount || book.question_papers?.length) continue;
    const name = book.collection_name?.trim() || book.category?.trim();
    if (!name) continue;
    const group = groups.get(key(name));
    if (group && !group.books.some(existing => existing.id === book.id)) group.books.push(book);
  }
  return [...groups.values()].sort((a, b) => b.books.length - a.books.length || a.name.localeCompare(b.name));
}

export const coursePaperPath = (facet: PaperFacet) => '/papers?' + new URLSearchParams({subject: facet.value, kind: 'past'}).toString();

/** Explicit teacher-facing labels only; a reference or study guide remains a book. */
export function isCourseTeacherGuide(book: Book): boolean {
  const markers = [book.title, ...(book.keywords || []), ...(book.subjects || []), book.providerSource || ''];
  return markers.some(marker => /teacher(?:['’]s|s['’]?)?[-\s]+(?:guide|guides|manual|handbook)|teacher-guides?|शिक्षक\s*(?:निर्देशिका|मार्गदर्शिका|सन्दर्शिका)|शिक्षण\s*निर्देशिका/i.test(marker));
}
export function courseResourceSections(shelf: CourseShelf): { books: Book[]; guides: Book[] } {
  const textbook = (book: Book) => (book.subjects || []).some(subject => key(subject) === 'textbook') || /^(?:textbook)\b/i.test(book.title);
  const books = shelf.books.filter(book => !isCourseTeacherGuide(book)).sort((a,b) => Number(textbook(b)) - Number(textbook(a))
    || (a.grade ?? 99) - (b.grade ?? 99));
  const guides = shelf.books.filter(isCourseTeacherGuide).sort((a,b) => (a.grade ?? 99) - (b.grade ?? 99));
  return { books, guides };
}
