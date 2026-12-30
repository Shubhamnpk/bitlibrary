import type { Book, ResourceLink } from '@/types/index';

const PAPERS_ENDPOINT = 'https://yobook-api.vercel.app/api/papers';
export const PAPER_PAGE_SIZE = 24;
export const PAPER_FILTERS = ['collection', 'authority', 'subject', 'year', 'kind'] as const;
export type PaperFilter = typeof PAPER_FILTERS[number];
export type PaperKind = 'past' | 'model' | 'supplementary' | 'unknown';
export const PAPER_KIND_LABELS: Record<PaperKind, string> = {
  past: 'Past exam',
  model: 'Model / sample',
  supplementary: 'Solved / preparation',
  unknown: 'Not classified',
};
export interface PaperFacet { value: string; label: string; count: number }
export type PaperFacets = Record<PaperFilter, PaperFacet[]>;
export interface PaperRecord {
  id: string;
  groupId: string;
  groupTitle: string;
  groupCollection: string;
  groupDetailUrl: string | null;
  title: string;
  authority: string | null;
  authorityBasis: string | null;
  subject: string | null;
  subjectBasis: string | null;
  year: string | null;
  yearCalendar: string | null;
  yearKey: string;
  kind: PaperKind;
  classification: string | null;
  publisher: string | null;
  source: string | null;
  sourceUrl: string | null;
  readUrl: string | null;
  coverUrl: string | null;
  format: 'PDF' | 'File' | 'Source page' | null;
  rightsNote: string | null;
  availabilityNote?: string | null;
}
export type PaperSort = "latest" | "oldest" | "title";
export interface PaperQuery extends Record<PaperFilter, string> { q: string; page: number; browse: '' | 'all'; sort: PaperSort }
export interface PaperResponse {
  data: PaperRecord[];
  facets: PaperFacets;
  meta: { total: number; catalogTotal: number; page: number; limit: number; pages: number; sort?: PaperSort; facetScope?: 'filtered'; heldTotal?: number };
}

export const emptyPaperFacets = (): PaperFacets => ({ collection: [], authority: [], subject: [], year: [], kind: [] });
const stringValue = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const optionalString = (value: unknown) => stringValue(value) || null;

export function parsePaperQuery(params: URLSearchParams): PaperQuery {
  const requested = Number(params.get('page'));
  const page = Number.isSafeInteger(requested) && requested > 0 && requested <= 100000 ? requested : 1;
  const q = stringValue(params.get('q')).slice(0, 250);
  return {
    q, page, sort: params.get('sort') === 'oldest' ? 'oldest' : params.get('sort') === 'title' ? 'title' : 'latest', browse: params.get('browse') === 'all' ? 'all' : '',
    collection: stringValue(params.get('collection')).slice(0, 350),
    authority: stringValue(params.get('authority')).slice(0, 250),
    subject: stringValue(params.get('subject')).slice(0, 250),
    year: stringValue(params.get('year')).slice(0, 100),
    kind: stringValue(params.get('kind')).slice(0, 100),
  };
}

export function paperQueryParams(query: PaperQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.sort !== 'latest') params.set('sort', query.sort);
  if (query.browse === 'all') params.set('browse', 'all');
  for (const key of PAPER_FILTERS) if (query[key]) params.set(key, query[key]);
  if (query.page > 1) params.set('page', String(query.page));
  return params;
}
export function papersApiUrl(query: PaperQuery): string {
  const url = new URL(PAPERS_ENDPOINT);
  url.search = paperQueryParams(query).toString();
  url.searchParams.delete('browse');
  url.searchParams.set('page', String(query.page));
  url.searchParams.set('limit', String(PAPER_PAGE_SIZE));
  url.searchParams.set('sort', query.sort);
  url.searchParams.set('facetScope', 'filtered');
  url.searchParams.set('excludeHeld', 'true');
  return url.toString();
}

export function safePaperUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !url.hostname || url.username || url.password) return null;
    return url.href;
  } catch { return null; }
}

export function paperCollectionPath(paper: Pick<PaperRecord, 'groupId' | 'groupDetailUrl'>): string | null {
  // The API returns a stable public group detail route (including legacy aliases).
  const canonical = paper.groupDetailUrl?.match(/^\/api\/books\/([\w.~%-]+)$/)?.[1];
  try {
    const id = canonical ? decodeURIComponent(canonical) : paper.groupId;
    return /^[\w.~-]+$/.test(id) ? '/book/yobook-' + encodeURIComponent(id) : null;
  } catch { return null; }
}

function paperRecord(raw: unknown): PaperRecord {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid paper record.');
  const row = raw as Record<string, unknown>;
  const id = stringValue(row.id);
  const title = stringValue(row.title);
  if (!id || !title) throw new Error('Paper record has no stable ID or title.');
  const kind = stringValue(row.kind);
  const readUrl = safePaperUrl(row.readUrl);
  const sourceUrl = safePaperUrl(row.sourceUrl);
  return {
    id, title,
    groupId: stringValue(row.groupId),
    groupTitle: stringValue(row.groupTitle),
    groupCollection: stringValue(row.groupCollection),
    groupDetailUrl: optionalString(row.groupDetailUrl),
    authority: optionalString(row.authority),
    authorityBasis: optionalString(row.authorityBasis),
    subject: optionalString(row.subject),
    subjectBasis: optionalString(row.subjectBasis),
    year: optionalString(row.year),
    yearCalendar: optionalString(row.yearCalendar),
    yearKey: stringValue(row.yearKey) || '__unknown__',
    kind: Object.hasOwn(PAPER_KIND_LABELS, kind) ? kind as PaperKind : 'unknown',
    classification: optionalString(row.classification),
    publisher: optionalString(row.publisher),
    source: optionalString(row.source),
    sourceUrl, readUrl,
    // Only a paper-specific cover from the paper response, never a collection cover.
    coverUrl: safePaperUrl(row.coverUrl),
    // Do not infer PDF from the source landing page, or a filename-less file.
    format: readUrl ? (row.format === 'PDF' ? 'PDF' : 'File') : sourceUrl ? 'Source page' : null,
    rightsNote: optionalString(row.rightsNote),
    availabilityNote: optionalString(row.availabilityNote),
  };
}
function nonnegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
function validFacetList(value: unknown): PaperFacet[] {
  if (!Array.isArray(value)) throw new Error('Missing paper facets.');
  return value.map(raw => {
    if (!raw || typeof raw !== 'object') throw new Error('Invalid paper facet.');
    const { value, label, count } = raw;
    if (typeof value !== 'string' || !value || typeof label !== 'string' || !label || !nonnegativeInteger(count)) {
      throw new Error('Invalid paper facet.');
    }
    return { value, label, count };
  });
}

export function parsePaperResponse(raw: unknown, expectedPage: number): PaperResponse {
  if (!raw || typeof raw !== 'object') throw new Error('The paper catalog returned an invalid response.');
  const result = raw as Record<string, any>;
  const meta = result.meta;
  if (result.success !== true || !Array.isArray(result.data) || !meta || !result.facets ||
      !['total', 'catalogTotal', 'page', 'limit', 'pages'].every(key => nonnegativeInteger(meta[key])) ||
      meta.page !== expectedPage || meta.limit !== PAPER_PAGE_SIZE || meta.total > meta.catalogTotal ||
      meta.pages !== Math.ceil(meta.total / meta.limit) ||
      result.data.length !== Math.min(meta.limit, Math.max(0, meta.total - (meta.page - 1) * meta.limit))) {
    throw new Error('The paper catalog returned incomplete pagination.');
  }
  const data = result.data.map(paperRecord);
  if (new Set(data.map((row: PaperRecord) => row.id)).size !== data.length) throw new Error('Duplicate paper IDs in catalog response.');
  return {
    data,
    facets: Object.fromEntries(PAPER_FILTERS.map(key => [key, key === 'collection' && result.facets[key] === undefined ? [] : validFacetList(result.facets[key])])) as PaperFacets,
    meta: {total: meta.total, catalogTotal: meta.catalogTotal, page: meta.page, limit: meta.limit, pages: meta.pages, ...(['latest','oldest','title'].includes(meta.sort) ? {sort: meta.sort as PaperSort} : {}), ...(meta.facetScope === 'filtered' ? {facetScope: 'filtered' as const} : {}), ...(nonnegativeInteger(meta.heldTotal) ? {heldTotal: meta.heldTotal} : {})},
  };
}

export async function fetchPapers(query: PaperQuery, signal: AbortSignal): Promise<PaperResponse> {
  const response = await fetch(papersApiUrl(query), { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`Paper catalog unavailable (HTTP ${response.status}).`);
  const payload = parsePaperResponse(await response.json(), query.page);
  // Older deployments omit collection facets. Never misrepresent unfiltered
  // records as a collection when an older API ignores the collection query.
  if (query.collection && !payload.facets.collection.length && payload.meta.facetScope !== 'filtered') throw new Error('Collection browsing is temporarily unavailable.');
  if (query.collection && payload.data.some(paper => (paper.groupCollection || '__unknown__') !== query.collection)) throw new Error('The collection filter returned unrelated papers.');
  return payload;
}

/** Use the existing PDF reader directly. Explicit format also handles verified
 * PDF endpoints without a .pdf filename. Source-only records are never readers. */
export function paperImagePreview(paper: PaperRecord): {url: string; label: 'Original cover' | 'Original scan'} | null {
  // An explicitly paper-specific cover is safe to present as the catalog's own
  // thumbnail. An original image is shown only when not marked as link-only.
  if (/link.only|no verified redistribution permission|do not (?:copy|convert|rehost)/i.test(paper.rightsNote || '')) return null;
  const cover = safePaperUrl(paper.coverUrl);
  if (cover) return {url: cover, label: 'Original cover'};
  const image = safePaperUrl(paper.readUrl);
  if (paper.format === 'File' && image && /\.(?:png|jpe?g|gif|webp|avif|tiff?)(?:[?#]|$)/i.test(image)) return {url:image,label:'Original scan'};
  return null;
}

export function paperReaderBook(paper: PaperRecord): Book | null {
  if (paper.format !== 'PDF' || !safePaperUrl(paper.readUrl)) return null;
  const url = safePaperUrl(paper.readUrl)!;
  const provider = paper.publisher || paper.authority || 'YoBook';
  const resourceLinks: ResourceLink[] = [
    { url, format: 'pdf', provider, label: 'Original PDF', relation: 'reader', embeddable: true, downloadable: true },
  ];
  if (paper.sourceUrl && paper.sourceUrl !== url) {
    resourceLinks.push({url: paper.sourceUrl, format: 'source', provider, relation: 'source', label: 'Original source', downloadable: false});
  }
  return {
    id: `yobook-${paper.groupId}-question-paper-${paper.id}`,
    title: paper.title,
    author: paper.authority || 'Exam authority not recorded',
    authors: [{ name: paper.authority || 'Exam authority not recorded' }],
    category: paper.subject || 'Question papers',
    description: [paper.groupCollection, paper.groupTitle, paper.year, paper.yearCalendar, paper.classification, paper.rightsNote].filter(Boolean).join(' · '),
    externalUrl: url,
    sourceUrl: paper.sourceUrl || undefined,
    detailUrl: paper.sourceUrl || undefined,
    resourceLinks,
    source: 'YoBook',
    providerSource: paper.source || undefined,
  };
}
