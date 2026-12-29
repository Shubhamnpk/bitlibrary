import type { Book, ResourceFormat } from '@/types/index';
import { inferDownloadFormat } from '@/lib/downloads';

const KNOWN_FORMATS: ResourceFormat[] = ['pdf', 'xml', 'text', 'html', 'epub', 'package', 'audio', 'video'];
const SOURCE_NAMES = new Set(['YoBook Research', 'arXiv', 'Semantic Scholar', 'PubMed Central', 'Europe PMC', 'OpenAlex', 'Crossref', 'DataCite', 'Unpaywall']);
export function isResearchBook(book: Book) {
  return SOURCE_NAMES.has(book.source || '') || /^(arxiv|s2|pmc|epmc|openalex|crossref|datacite|yobook-research)-/.test(book.id);
}
export function safeResearchUrl(raw?: string): string | undefined {
  try {
    const url = new URL(raw || '');
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : undefined;
  } catch { return undefined; }
}
export function researchFormats(book: Book): ResourceFormat[] {
  const formats = new Set<ResourceFormat>();
  for (const link of book.resourceLinks || []) {
    if (safeResearchUrl(link.url) && KNOWN_FORMATS.includes(link.format) && (link.embeddable !== false || link.downloadable !== false) && !['source', 'doi', 'landing', 'metadata'].includes(link.relation || '')) formats.add(link.format);
  }
  for (const url of [book.downloadUrl, book.externalUrl]) {
    const valid = safeResearchUrl(url);
    if (valid && !(book.resourceLinks || []).some(link => safeResearchUrl(link.url) === valid && ['source', 'doi', 'landing', 'metadata'].includes(link.relation || ''))) {
      const format = inferDownloadFormat(url);
      if (KNOWN_FORMATS.includes(format)) formats.add(format);
    }
  }
  if (safeResearchUrl(book.audioUrl)) formats.add('audio');
  if (book.chapterPdfUrls?.some(chapter => safeResearchUrl(chapter.pdfUrl))) formats.add('pdf');
  return [...formats];
}
export function researchSourceUrl(book: Book): string | undefined {
  return (book.resourceLinks || []).filter(link => link.relation === 'doi').map(link => safeResearchUrl(link.url)).find(Boolean)
    || safeResearchUrl(book.sourceUrl) || safeResearchUrl(book.detailUrl)
    || (book.resourceLinks || []).filter(link => link.relation === 'source' || link.relation === 'landing').map(link => safeResearchUrl(link.url)).find(Boolean);
}
export function researchCitation(book: Book) {
  return [book.author || 'Unknown author', book.year ? '(' + book.year + ').' : '(n.d.).', book.title.replace(/\s+/g, ' ').trim() + '.', researchSourceUrl(book)].filter(Boolean).join(' ');
}
type Access = 'read' | 'download' | 'none';
type Facet = 'source' | 'format' | 'access' | 'year' | 'saved';
type ResearchRow = { book: Book; formats: ResourceFormat[]; access: Access };
type Selection = { source: string; format: ResourceFormat | 'all'; access: Access | 'all'; year: string; savedOnly: boolean; savedIds: ReadonlySet<string> };
export function matchesResearchRow(row: ResearchRow, selection: Selection, omit?: Facet) {
  return (omit === 'source' || selection.source === 'all' || row.book.source === selection.source)
    && (omit === 'format' || selection.format === 'all' || row.formats.includes(selection.format))
    && (omit === 'access' || selection.access === 'all' || row.access === selection.access)
    && (omit === 'year' || selection.year === 'all' || String(row.book.year) === selection.year)
    && (omit === 'saved' || !selection.savedOnly || selection.savedIds.has(row.book.id));
}
export function researchFacets(rows: ResearchRow[], selection: Selection, candidateSources: readonly string[], candidateFormats: readonly ResourceFormat[]) {
  // Disjunctive facets: each facet counts options after all OTHER selected
  // filters, so users can still switch the current facet rather than getting
  // trapped by it. A stale active value can be cleared by the page UI.
  const sourceRows = rows.filter(row => matchesResearchRow(row, selection, 'source'));
  const formatRows = rows.filter(row => matchesResearchRow(row, selection, 'format'));
  const accessRows = rows.filter(row => matchesResearchRow(row, selection, 'access'));
  const yearRows = rows.filter(row => matchesResearchRow(row, selection, 'year'));
  return {
    sources: candidateSources.filter(source => sourceRows.some(row => row.book.source === source)),
    formats: candidateFormats.filter(format => formatRows.some(row => row.formats.includes(format))),
    access: (['read', 'download', 'none'] as const).filter(access => accessRows.some(row => row.access === access)),
    years: Array.from(new Set(yearRows.map(row => row.book.year).filter((year): year is number => !!year))).sort((a, b) => b - a),
  };
}
