import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Book, ChapterAudio, ResourceLink } from '@/types/index';
import { streamBookChapter } from '@/services/geminiService';
import { ArrowLeft, BookOpen, Bookmark, BookmarkCheck, BookOpenText, Check, ChevronDown, ChevronUp, Copy, ExternalLink, ChevronLeft, ChevronRight, Highlighter, Loader2, Maximize2, X, Minimize2, Palette, PanelRight, RotateCw, Search, Trash2, Type, Zap, GripVertical, Headphones, Play, Pause, Volume2, PictureInPicture } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import type { PdfBackgroundPresetId, PdfHighlightColorId, PdfSearchResults, PdfStudyAction, PdfStudySnapshot, PdfTableOfContentsSnapshot } from './PDFFlipBook';
import AppSelect from './AppSelect';
import DownloadSplitButton from './DownloadSplitButton';
import { getPdfProxyUrl, getReaderProxyUrl } from '@/lib/pdf';
import { isPdfLikeUrl, isTextLikeUrl, isHtmlLikeUrl, isEpubLikeUrl, isArchiveEmbedUrl, isReadableResource } from '@/lib/url-utils';
import { getBookDownloadOptions } from '@/lib/downloads';
import { getAccessMode } from '@/lib/access';
import { PDF_BACKGROUND_PRESETS, PDF_HIGHLIGHT_COLOR_PRESETS } from '@/lib/pdf-reader-presets';
import { readPdfBackgroundPreset, readPdfHighlightColor } from '@/lib/pdf-reader-storage';
import { saveBook, toggleSavedBook, useLocalUserState } from '@/lib/local-user';
import { fetchYoBookGradeAudio, getYoBookAudioSubjectForBook } from '@/services/bookService';
import { getPreferredSpeechVoiceURI, getSpeechSegments, getSpeechVoiceDisplayName, getSpeechWordAtBoundary, speakUtterance, type TextToSpeechStatus } from '@/lib/speech';
import { readReaderEntry, writeReaderEntry } from '@/lib/storage-manager';
import { applyReaderSearch, setReaderSearchActiveMark, splitReaderSearchSnippet, unwrapReaderSearchMatches } from '@/lib/reader-search';
import { fetchDictionaryEntries, getDictionaryLanguageForQuery, normalizeDictionaryQuery, type DictionaryEntry } from '@/services/dictionaryLookupService';
import { normalizeNepaliTextToUnicode } from '@/lib/nepali-unicode';

const PDFFlipBook = React.lazy(() => import('./PDFFlipBook'));

interface ReaderProps {
  book: Book;
  onClose: () => void;
  isMinimized?: boolean;
  onToggleMinimize?: (minimized: boolean) => void;
}

const getPdfReaderProgressKey = (bookId: string) => `pdf-progress:${encodeURIComponent(bookId).slice(0, 160)}`;
const FRAME_BLOCKED_HOSTS = new Set([
  'dropbox.com',
]);
const MAX_IFRAME_LOAD_ATTEMPTS = 3;
const IFRAME_LOAD_TIMEOUT_MS = 6000;


const isBlockedFrameUrl = (url: string) => {
  try {
    return FRAME_BLOCKED_HOSTS.has(new URL(url).hostname.toLowerCase());
  } catch {
    return false;
  }
};



const isSupportedDirectReaderUrl = (url?: string) => (
  Boolean(url)
  && (
    isPdfLikeUrl(url)
    || isTextLikeUrl(url || '')
    || isEpubLikeUrl(url || '')
  )
);

const shouldUseReaderProxy = (url: string, resource?: ResourceLink) => {
  if (!/^https?:\/\//i.test(url)) return false;
  if (isArchiveEmbedUrl(url)) return false;
  if (resource?.format && ['html', 'text', 'xml'].includes(resource.format)) return true;
  return isHtmlLikeUrl(url) || isTextLikeUrl(url);
};

const normalizeReaderText = (value: string) => value.replace(/\s+/g, ' ').trim().toLowerCase();
const getReaderMatchTokens = (value: string) => (
  normalizeReaderText(value)
    .split(' ')
    .map((token) => token.replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, ''))
    .filter((token) => token.length > 3)
);

const READER_SPEECH_CANDIDATE_SELECTOR = [
  'h1','h2','h3','h4','h5','h6','p','li','dt','dd','caption','figcaption','blockquote','summary','pre','td','th','aside','.label','.meta','.keywords','[role="heading"]','[data-reader-speech-candidate]',
].join(',');

const getExternalSpeechCandidates = (root: ParentNode) => {
  const explicitElements = Array.from(root.querySelectorAll(READER_SPEECH_CANDIDATE_SELECTOR)) as HTMLElement[];
  const leafElements = Array.from(root.querySelectorAll('*')) as HTMLElement[];
  const elements = Array.from(new Set([
    ...explicitElements,
    ...leafElements.filter((element) => element.children.length === 0 && normalizeReaderText(element.textContent || '').length > 0),
  ]));
  const candidates = elements
    .filter((element) => !element.closest('script,style,button,#highlight-popover'))
    .filter((element) => {
      const text = normalizeReaderText(element.textContent || '');
      if (!text) return false;
      const nestedReadable = Array.from(element.querySelectorAll(READER_SPEECH_CANDIDATE_SELECTOR))
        .some((nested) => nested !== element && normalizeReaderText(nested.textContent || '').length > 0);
      return !nestedReadable || /^(td|th|aside|blockquote)$/i.test(element.tagName);
    })
    .map((element) => {
      const rawText = (element.textContent || '').replace(/\s+/g, ' ').trim();
      const text = normalizeReaderText(rawText);
      return { element, rawText, text, tokens: new Set(getReaderMatchTokens(text)) };
    })
    .filter((candidate) => candidate.text.length > 0);

  if (candidates.length > 0) return candidates;
  const fallbackElement = root instanceof HTMLElement ? root : null;
  const fallbackRawText = (fallbackElement?.textContent || '').replace(/\s+/g, ' ').trim();
  const fallbackText = normalizeReaderText(fallbackRawText);
  return fallbackElement && fallbackText
    ? [{ element: fallbackElement, rawText: fallbackRawText, text: fallbackText, tokens: new Set(getReaderMatchTokens(fallbackText)) }]
    : [];
};

const getExternalSpeechTextFromCandidates = (candidates: Array<{ rawText: string }>, fallbackText: string) => {
  const text = candidates
    .map((candidate) => candidate.rawText)
    .filter(Boolean)
    .map((value) => /[.!?\u0964:;]$/.test(value) ? value : `${value}.`)
    .join('\n');
  return text || fallbackText;
};

const renderSpeechSegmentText = (
  segment: string,
  isActive: boolean,
  activeWordRange: { segmentIndex: number; start: number; end: number } | null,
  segmentIndex: number,
  speechHighlightMode: SpeechHighlightMode
) => {
  if (speechHighlightMode !== 'word' || !isActive || !activeWordRange || activeWordRange.segmentIndex !== segmentIndex) return segment;
  const start = Math.max(0, Math.min(segment.length, activeWordRange.start));
  const end = Math.max(start, Math.min(segment.length, activeWordRange.end));
  if (start === end) return segment;

  return (
    <>
      {segment.slice(0, start)}
      <mark className="rounded-[4px] bg-bit-accent/30 px-0.5 text-bit-text shadow-[0_0_0_2px_rgba(var(--bit-accent-rgb),0.22)]">
        {segment.slice(start, end)}
      </mark>
      {segment.slice(end)}
    </>
  );
};

type SpeechHighlightMode = 'paragraph' | 'word';
type PdfSpeechReadingOrder = 'page' | 'source';

const wrapReaderSpeechText = (root: HTMLElement, segment: string, documentRef: Document) => {
  const segmentText = normalizeReaderText(segment);
  const segmentTokens = getReaderMatchTokens(segmentText);
  const segmentWithoutTrailingPunctuation = segmentText.replace(/[.!?\u0964:;]+$/g, '');
  const needles = [
    segmentText,
    segmentWithoutTrailingPunctuation,
    segmentText.length > 180 ? segmentText.slice(0, 180) : '',
    segmentWithoutTrailingPunctuation.split(' ').slice(0, 14).join(' '),
  ].filter((needle, index, values) => needle.length > 2 && values.indexOf(needle) === index);
  const walker = documentRef.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      if (!node.textContent?.trim()) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      if (!parent || parent.closest('script,style,button,#highlight-popover')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);

  const normalizedPoints: Array<{ node: Text; offset: number }> = [];
  let normalizedText = '';
  let previousWasSpace = true;
  nodes.forEach((node) => {
    Array.from(node.data).forEach((character, offset) => {
      if (/\s/.test(character)) {
        if (!previousWasSpace) {
          normalizedText += ' ';
          normalizedPoints.push({ node, offset });
          previousWasSpace = true;
        }
        return;
      }
      normalizedText += character.toLowerCase();
      normalizedPoints.push({ node, offset });
      previousWasSpace = false;
    });
  });
  if (normalizedText.endsWith(' ')) {
    normalizedText = normalizedText.slice(0, -1);
    normalizedPoints.pop();
  }

  const wrapRange = (startIndex: number, endIndex: number) => {
    const start = normalizedPoints[startIndex];
    const end = normalizedPoints[endIndex];
    if (!start || !end) return null;
    const range = documentRef.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, Math.min(end.offset + 1, end.node.data.length));
    const span = documentRef.createElement('span');
    span.setAttribute('data-reader-speech-highlight', 'true');
    try {
      range.surroundContents(span);
    } catch {
      span.appendChild(range.extractContents());
      range.insertNode(span);
    }
    return span;
  };

  const matchedNeedle = needles.find((needle) => normalizedText.includes(needle));
  if (matchedNeedle) {
    const startIndex = normalizedText.indexOf(matchedNeedle);
    return wrapRange(startIndex, startIndex + matchedNeedle.length - 1);
  }

  const fallbackToken = segmentTokens.find(Boolean);
  if (!fallbackToken) return null;
  const tokenIndex = normalizedText.indexOf(fallbackToken);
  if (tokenIndex >= 0) {
    const sentenceEnd = normalizedText.slice(tokenIndex).search(/[.!?\u0964](?:\s|$)/);
    const endIndex = sentenceEnd >= 0 ? tokenIndex + sentenceEnd : Math.min(normalizedText.length - 1, tokenIndex + 160);
    return wrapRange(tokenIndex, endIndex);
  }

  return null;
};

const unwrapReaderSpeechWords = (root: HTMLElement) => {
  root.querySelectorAll<HTMLElement>('[data-reader-speech-word="true"]').forEach((word) => {
    const parent = word.parentNode;
    if (!parent) return;
    while (word.firstChild) parent.insertBefore(word.firstChild, word);
    parent.removeChild(word);
    parent.normalize();
  });
};

const wrapReaderSpeechWord = (root: HTMLElement, word: string, documentRef: Document) => {
  const normalizedWord = normalizeReaderText(word);
  if (!normalizedWord) return null;

  const walker = documentRef.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => node.textContent?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT,
  });
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);

  const normalizedPoints: Array<{ node: Text; offset: number }> = [];
  let normalizedText = '';
  nodes.forEach((node) => {
    Array.from(node.data).forEach((character, offset) => {
      if (/\s/.test(character)) {
        normalizedText += ' ';
      } else {
        normalizedText += character.toLowerCase();
      }
      normalizedPoints.push({ node, offset });
    });
  });

  const matchedWord = Array.from(normalizedText.matchAll(/[\p{L}\p{N}'-]+/gu))
    .find((match) => match[0] === normalizedWord && match.index !== undefined);
  const startIndex = matchedWord?.index ?? -1;
  if (startIndex < 0) return null;
  const endIndex = startIndex + normalizedWord.length - 1;
  const start = normalizedPoints[startIndex];
  const end = normalizedPoints[endIndex];
  if (!start || !end) return null;

  const range = documentRef.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, Math.min(end.offset + 1, end.node.data.length));
  const span = documentRef.createElement('span');
  span.setAttribute('data-reader-speech-word', 'true');
  try {
    range.surroundContents(span);
  } catch {
    span.appendChild(range.extractContents());
    range.insertNode(span);
  }
  return span;
};

const getReaderResource = (resources: ResourceLink[]) => (
  resources.find((link) => isReadableResource(link) && link.format === 'html' && link.embeddable !== false)
  || resources.find((link) => isReadableResource(link) && link.format === 'pdf')
  || resources.find((link) => isReadableResource(link) && ['text', 'xml'].includes(link.format) && link.embeddable !== false)
  || resources.find((link) => isReadableResource(link) && link.format === 'epub')
);

const getSortedReadableResources = (resources: ResourceLink[]) => {
  const readable = resources
    .filter(isReadableResource)
    .filter((link, index, links) => links.findIndex((candidate) => candidate.url === link.url) === index);
  const isCrossref = readable.some((link) => link.provider === 'Crossref');
  const isPubMed = readable.some((link) => /PubMed Central|BioC/i.test(link.provider || ''));
  const isArchive = readable.some((link) => /Open Library|Internet Archive/i.test(link.provider || '') || /archive\.org\/embed\//i.test(link.url));
  const isGutendex = readable.some((link) => /Gutendex|Project Gutenberg/i.test(link.provider || '') || /gutenberg\.org/i.test(link.url));
  const priority = isCrossref
    ? ['xml', 'text', 'pdf', 'epub']
    : isPubMed
      ? ['xml', 'text', 'pdf', 'epub']
      : isGutendex
        ? ['html', 'epub', 'text', 'pdf', 'xml']
      : isArchive
        ? ['html', 'pdf', 'epub', 'text', 'xml']
    : ['pdf', 'text', 'xml', 'epub', 'html'];

  return readable.sort((first, second) => priority.indexOf(first.format) - priority.indexOf(second.format));
};

const getReadableResourceLabel = (entry: ResourceLink) => {
  const label = (entry.label || '').replace(/\s+/g, ' ').trim();
  if (label && !/^full text$/i.test(label) && label.toLowerCase() !== entry.format) {
    return label.length > 24 ? `${label.slice(0, 21)}...` : label;
  }
  return entry.format.toUpperCase();
};

const canEmbedExternalUrl = (url: string, isPdfReader: boolean) => {
  if (!url) return false;
  if (isPdfReader) return true;
  if (isEpubLikeUrl(url)) return false;
  if (isTextLikeUrl(url)) return true;

  return !isBlockedFrameUrl(url);
};

const LEGACY_PDF_PROGRESS_PREFIX = 'bitlibrary-pdf-reader-progress-v1:';

const readSavedPdfChapterIndex = (bookId: string, chapterCount: number) => {
  if (typeof window === 'undefined' || chapterCount < 2) return 0;

  try {
    const parsed = readReaderEntry<{ chapterIndex?: number }>(getPdfReaderProgressKey(bookId));
    if (parsed?.chapterIndex !== undefined) {
      const chapterIndex = typeof parsed.chapterIndex === 'number' && Number.isFinite(parsed.chapterIndex) ? Math.floor(parsed.chapterIndex) : 0;
      return Math.min(chapterCount - 1, Math.max(0, chapterIndex));
    }

    // Legacy fallback: migrate from raw localStorage key
    const legacyRaw = window.localStorage.getItem(`${LEGACY_PDF_PROGRESS_PREFIX}${bookId}`);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as { chapterIndex?: number };
      const chapterIndex = typeof legacy?.chapterIndex === 'number' && Number.isFinite(legacy.chapterIndex) ? Math.floor(legacy.chapterIndex) : 0;
      const clamped = Math.min(chapterCount - 1, Math.max(0, chapterIndex));
      writeReaderEntry(getPdfReaderProgressKey(bookId), { chapterIndex: clamped, totalChapters: chapterCount, updatedAt: Date.now() });
      window.localStorage.removeItem(`${LEGACY_PDF_PROGRESS_PREFIX}${bookId}`);
      return clamped;
    }

    return 0;
  } catch {
    return 0;
  }
};

const writeSavedPdfChapterIndex = (bookId: string, chapterIndex: number, totalChapters?: number) => {
  if (typeof window === 'undefined') return;

  try {
    writeReaderEntry(getPdfReaderProgressKey(bookId), { chapterIndex, totalChapters, updatedAt: Date.now() });
  } catch {
    // Reader progress is helpful, but storage failures should not block reading.
  }
};

const EXTERNAL_HIGHLIGHT_COLOR_PRESETS = [
  { id: 'yellow', label: 'Yellow', bg: '#facc15', fg: '#111827' },
  { id: 'cyan', label: 'Cyan', bg: '#67e8f9', fg: '#083344' },
  { id: 'green', label: 'Green', bg: '#86efac', fg: '#052e16' },
  { id: 'pink', label: 'Pink', bg: '#f9a8d4', fg: '#500724' },
];

const RECENT_SEARCHES_KEY = 'bit:recent-searches';
const RECENT_SEARCHES_LIMIT = 6;

const readRecentSearches = (): string[] => {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string').slice(0, RECENT_SEARCHES_LIMIT) : [];
  } catch {
    return [];
  }
};

const writeRecentSearches = (searches: string[]) => {
  try {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(searches.slice(0, RECENT_SEARCHES_LIMIT)));
  } catch {
    // ignore quota / privacy errors
  }
};

const EXTERNAL_READER_BACKGROUND_PRESETS = [
  {
    id: 'dark',
    label: 'Dark',
    swatch: 'linear-gradient(135deg, #09090b, #18181b)',
    page: '#09090b',
    surface: '#111113',
    panel: '#18181b',
    text: '#f4f4f5',
    muted: '#a1a1aa',
    border: '#27272a',
    accent: '#67e8f9',
  },
  {
    id: 'light',
    label: 'Light',
    swatch: 'linear-gradient(135deg, #f8f9fb, #ffffff)',
    page: '#f8f9fb',
    surface: '#ffffff',
    panel: '#f1f4f8',
    text: '#181c24',
    muted: '#637080',
    border: '#e1e6ed',
    accent: '#d63a00',
  },
  {
    id: 'paper',
    label: 'Paper',
    swatch: 'linear-gradient(135deg, #f8f1df, #fffaf0)',
    page: '#f4ecd8',
    surface: '#fffaf0',
    panel: '#f6ebd0',
    text: '#1f2933',
    muted: '#6b5f4f',
    border: '#d8c49c',
    accent: '#2563eb',
  },
  {
    id: 'warm',
    label: 'Warm',
    swatch: 'linear-gradient(135deg, #2a1e16, #6f4e37)',
    page: '#201711',
    surface: '#2b2119',
    panel: '#35271e',
    text: '#f8eadb',
    muted: '#c7a98f',
    border: '#5c4535',
    accent: '#fbbf24',
  },
  {
    id: 'sage',
    label: 'Sage',
    swatch: 'linear-gradient(135deg, #101915, #355342)',
    page: '#0f1713',
    surface: '#17231d',
    panel: '#203128',
    text: '#edf7ef',
    muted: '#a7b9ad',
    border: '#365244',
    accent: '#86efac',
  },
  {
    id: 'night',
    label: 'Night',
    swatch: 'linear-gradient(135deg, #050816, #1e293b)',
    page: '#050816',
    surface: '#0b1020',
    panel: '#111827',
    text: '#e5e7eb',
    muted: '#9ca3af',
    border: '#1f2937',
    accent: '#93c5fd',
  },
];

const getDefaultExternalReaderBackgroundId = () => (
  typeof document !== 'undefined' && document.documentElement.classList.contains('theme-light') ? 'light' : 'dark'
);

const applyExternalReaderBackground = (frameDocument: Document | undefined, preset: typeof EXTERNAL_READER_BACKGROUND_PRESETS[number]) => {
  if (!frameDocument?.head) return;
  let style = frameDocument.getElementById('bitlibrary-reader-background-style') as HTMLStyleElement | null;
  if (!style) {
    style = frameDocument.createElement('style');
    style.id = 'bitlibrary-reader-background-style';
    frameDocument.head.appendChild(style);
  }
  style.textContent = `
    :root, html, body { background: ${preset.page} !important; color: ${preset.text} !important; color-scheme: ${preset.id === 'paper' ? 'light' : 'dark'} !important; }
    body { background: ${preset.page} !important; color: ${preset.text} !important; }
    article, main, pre[data-reader-content] { background: ${preset.surface} !important; color: ${preset.text} !important; }
    article, pre[data-reader-content] { box-sizing: border-box !important; width: min(1180px, calc(100% - 48px)) !important; max-width: none !important; }
    article { box-shadow: 0 0 0 1px ${preset.border}22 !important; }
    header { border-color: ${preset.border} !important; background: transparent !important; }
    h1, h2, h3, h4, h5, h6, p, li, dt, dd, blockquote, summary, pre, td, th, caption, figcaption, section, div { color: ${preset.text} !important; }
    .meta, .keywords, .refs span { color: ${preset.muted} !important; }
    .label, aside strong, a { color: ${preset.accent} !important; }
    .abstract { border-left-color: ${preset.accent} !important; }
    aside, .table-card, .figure-card, .note { background: ${preset.panel} !important; border-color: ${preset.border} !important; color: ${preset.text} !important; }
    table, th, td { border-color: ${preset.border} !important; color: ${preset.text} !important; }
    th { background: ${preset.panel} !important; }
    #highlight-popover, #color-menu { background: ${preset.panel} !important; border-color: ${preset.border} !important; color: ${preset.text} !important; }
    [data-reader-speech-block="true"] { outline-color: ${preset.accent}88 !important; }
    #bitlibrary-now-reading { border-color: ${preset.accent}66 !important; color: ${preset.accent} !important; background: ${preset.panel}ee !important; }
    img, svg, video, canvas { max-width: 100% !important; height: auto !important; }
  `;
};

const Reader: React.FC<ReaderProps> = ({ book, onClose, isMinimized = false, onToggleMinimize }) => {
  const { state: localUserState } = useLocalUserState();
  const isBookSaved = localUserState.savedBooks.some((entry) => entry.id === book.id);
  const [content, setContent] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [chapter, setChapter] = useState(1);
  const [selectedPdfChapterIndex, setSelectedPdfChapterIndex] = useState(0);
  const [selectedResourceUrl, setSelectedResourceUrl] = useState('');
  const [fontSize, setFontSize] = useState(18);
  const [isImmersive, setIsImmersive] = useState(false);
  const [localIsMinimized, setLocalIsMinimized] = useState(isMinimized);
  const [iframeLoading, setIframeLoading] = useState(true);
  const [iframeLoadAttempt, setIframeLoadAttempt] = useState(0);
  const iframeLoadedRef = useRef(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCaseSensitive, setSearchCaseSensitive] = useState(false);
  const [searchWholeWord, setSearchWholeWord] = useState(false);
  const [searchPageOnly, setSearchPageOnly] = useState(false);
  const [searchMatchTotal, setSearchMatchTotal] = useState(0);
  const [searchActiveIndex, setSearchActiveIndex] = useState(0);
  const [searchRequestVersion, setSearchRequestVersion] = useState(0);
  const [searchNavRequest, setSearchNavRequest] = useState(0);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<Array<{ page?: number; snippet: string }>>([]);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => readRecentSearches());
  const searchMarksRef = useRef<HTMLElement[]>([]);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [searchResultsCollapsed, setSearchResultsCollapsed] = useState(false);
  const searchPanelRef = useRef<HTMLDivElement | null>(null);
  const [externalReadableText, setExternalReadableText] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<'contents' | 'saved' | 'look'>('saved');
  const [pdfBackgroundPreset, setPdfBackgroundPreset] = useState<PdfBackgroundPresetId>(() => readPdfBackgroundPreset());
  const [pdfHighlightColor, setPdfHighlightColor] = useState<PdfHighlightColorId>(() => readPdfHighlightColor());
  const [externalHighlightColorId, setExternalHighlightColorId] = useState(EXTERNAL_HIGHLIGHT_COLOR_PRESETS[0].id);
  const [externalBackgroundId, setExternalBackgroundId] = useState(getDefaultExternalReaderBackgroundId);
  const externalBackgroundTouchedRef = useRef(false);
  const [pdfStudySnapshot, setPdfStudySnapshot] = useState<PdfStudySnapshot | null>(null);
  const [pdfTableOfContents, setPdfTableOfContents] = useState<PdfTableOfContentsSnapshot>({ status: 'idle', items: [], pageCount: 0 });
  const [pdfTableOfContentsRequestId, setPdfTableOfContentsRequestId] = useState(0);
  const [chapterAudio, setChapterAudio] = useState<ChapterAudio[]>([]);
  const [chapterAudioLoading, setChapterAudioLoading] = useState(false);
  const [chapterAudioRequested, setChapterAudioRequested] = useState(false);
  const [chapterAudioExpanded, setChapterAudioExpanded] = useState(false);
  const [selectedChapterAudioIndex, setSelectedChapterAudioIndex] = useState<number | null>(null);
  const [speechVoices, setSpeechVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedSpeechVoiceURI, setSelectedSpeechVoiceURI] = useState('');
  const [speechTextOverride, setSpeechTextOverride] = useState('');
  const [speechRate, setSpeechRate] = useState(1);
  const [speechPitch, setSpeechPitch] = useState(1);
  const [speechStatus, setSpeechStatus] = useState<TextToSpeechStatus>('idle');
  const [activeSpeechSegmentIndex, setActiveSpeechSegmentIndex] = useState<number | null>(null);
  const [activeSpeechWordRange, setActiveSpeechWordRange] = useState<{ segmentIndex: number; start: number; end: number } | null>(null);
  const [speechHighlightMode, setSpeechHighlightMode] = useState<SpeechHighlightMode>('word');
  const [pdfSpeechReadingOrder, setPdfSpeechReadingOrder] = useState<PdfSpeechReadingOrder>('page');
  const [speechPillPosition, setSpeechPillPosition] = useState<{ x: number; y: number } | null>(null);
  const [pdfStudyAction, setPdfStudyAction] = useState<PdfStudyAction | null>(null);
  const [pdfHighlightMode, setPdfHighlightMode] = useState(false);
  const [expandedHighlightPages, setExpandedHighlightPages] = useState<Record<number, boolean>>({});
  const [lookupPanel, setLookupPanel] = useState<{ word: string; entries: DictionaryEntry[]; loading: boolean; error: string } | null>(null);
  const lookupControllerRef = useRef<AbortController | null>(null);
  const lookupAudioRef = useRef<HTMLAudioElement | null>(null);
  const [readerSelectionBar, setReaderSelectionBar] = useState<{ x: number; y: number; text: string } | null>(null);
  const [selectionBarCopied, setSelectionBarCopied] = useState(false);

  useEffect(() => {
    setLocalIsMinimized(isMinimized);
  }, [isMinimized]);

  const toggleMinimized = () => {
    if (onToggleMinimize) {
      onToggleMinimize(!localIsMinimized);
    } else {
      setLocalIsMinimized(!localIsMinimized);
    }
  };

  const contentRef = useRef<HTMLDivElement>(null);
  const inlineReaderFrameRef = useRef<HTMLIFrameElement>(null);
  const preloadedPdfChapterUrlsRef = useRef(new Set<string>());
  const autoSavedStudyBookRef = useRef<string | null>(null);
  const speechStoppedRef = useRef(false);
  const speechRestartingRef = useRef(false);
  const speechPausedRef = useRef(false);
  const speechIgnoreCancelEventsUntilRef = useRef(0);
  const speechRateRef = useRef(speechRate);
  const speechRateRestartTimerRef = useRef<number | null>(null);
  const speechSegmentRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const speakSpeechSegmentRef = useRef<((index: number) => void) | null>(null);
  const activeSpeechSegmentIndexRef = useRef<number | null>(null);
  const externalSpeechHighlightRef = useRef<HTMLElement | null>(null);
  const externalSpeechBlockRef = useRef<HTMLElement | null>(null);
  const externalSpeechLocatorRef = useRef<HTMLElement | null>(null);
  const externalSpeechHighlightCleanupRef = useRef<(() => void) | null>(null);
  const externalSpeechCandidateIndexRef = useRef(0);
  const externalSpeechCandidatesRef = useRef<Array<{ element: HTMLElement; rawText: string; text: string; tokens: Set<string> }>>([]);
  const speechPillDragRef = useRef<{ offsetX: number; offsetY: number } | null>(null);
  const pdfChapters = useMemo(
    () => book.chapterPdfUrls?.filter((entry) => isPdfLikeUrl(entry.pdfUrl)) || [],
    [book.chapterPdfUrls]
  );
  const readableResources = useMemo(
    () => getSortedReadableResources(book.resourceLinks || []),
    [book.resourceLinks]
  );
  const activePdfChapter = pdfChapters[selectedPdfChapterIndex];
  const chapterAudioSubject = getYoBookAudioSubjectForBook(book);
  const canLoadChapterAudio = Boolean(book.grade && chapterAudioSubject);
  const selectedChapterAudio = selectedChapterAudioIndex === null ? null : chapterAudio[selectedChapterAudioIndex] || null;
  const researchResources = book.resourceLinks || [];
  const selectedReaderResource = readableResources.find((link) => link.url === selectedResourceUrl);
  const readerResource = selectedReaderResource || readableResources[0] || getReaderResource(researchResources);
  const downloadOptions = useMemo(() => getBookDownloadOptions(book), [book]);
  const accessMode = useMemo(() => getAccessMode(book), [book]);
  const isDownloadOnly = accessMode === 'download';
  const isExternal = !!book.externalUrl || researchResources.length > 0 || pdfChapters.length > 0;
  const directPdfReaderUrl = isPdfLikeUrl(book.downloadUrl) ? book.downloadUrl : '';
  const embeddableExternalReaderUrl = book.externalUrl && canEmbedExternalUrl(book.externalUrl, false) ? book.externalUrl : '';
  const fallbackReaderUrl = researchResources.length > 0
    ? (isSupportedDirectReaderUrl(book.downloadUrl) ? book.downloadUrl : (isSupportedDirectReaderUrl(book.externalUrl) ? book.externalUrl : embeddableExternalReaderUrl))
    : (directPdfReaderUrl || (isSupportedDirectReaderUrl(book.externalUrl) ? book.externalUrl : embeddableExternalReaderUrl) || (isSupportedDirectReaderUrl(book.downloadUrl) ? book.downloadUrl : ''));
  const externalReaderUrl = activePdfChapter?.pdfUrl || readerResource?.url || fallbackReaderUrl || '';
  const isPdfReader = Boolean(activePdfChapter)
    || readerResource?.format === 'pdf'
    || (!readerResource && (isPdfLikeUrl(externalReaderUrl) || Boolean(directPdfReaderUrl)));
  const readerUrl = activePdfChapter?.pdfUrl || externalReaderUrl;
  const inlineReaderUrl = shouldUseReaderProxy(readerUrl, readerResource) ? getReaderProxyUrl(readerUrl) : readerUrl;
  const canEmbedReaderUrl = canEmbedExternalUrl(readerUrl, isPdfReader);
  const isExternalTextReader = Boolean(isExternal && !isPdfReader && canEmbedReaderUrl && shouldUseReaderProxy(readerUrl, readerResource));
  const canUseReaderSpeech = !isExternal || isExternalTextReader;
  const sourcePageUrl = book.sourceUrl || researchResources.find((link) => ['source', 'landing', 'doi'].includes(link.relation || ''))?.url || book.detailUrl || book.externalUrl || book.downloadUrl || '';
  const preferFullPdfDocumentLoad = pdfChapters.length > 1 || readerResource?.format === 'pdf' || Boolean(book.resourceLinks?.some((link) => link.url === readerUrl && link.format === 'pdf'));
  const activeSpeechText = speechTextOverride || (isExternalTextReader ? externalReadableText : content);
  const speechSegments = useMemo(() => getSpeechSegments(activeSpeechText), [activeSpeechText]);
  const selectedSpeechVoice = speechVoices.find((voice) => voice.voiceURI === selectedSpeechVoiceURI) || null;
  const externalHighlightColor = EXTERNAL_HIGHLIGHT_COLOR_PRESETS.find((preset) => preset.id === externalHighlightColorId) || EXTERNAL_HIGHLIGHT_COLOR_PRESETS[0];
  const externalBackgroundPreset = EXTERNAL_READER_BACKGROUND_PRESETS.find((preset) => preset.id === externalBackgroundId) || EXTERNAL_READER_BACKGROUND_PRESETS[0];
  const stopSpeech = useCallback(() => {
    speechStoppedRef.current = true;
    speechPausedRef.current = false;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeechStatus('idle');
    setActiveSpeechSegmentIndex(null);
    setActiveSpeechWordRange(null);
    setSpeechTextOverride('');
  }, []);
  const speakSpeechSegment = useCallback((index: number) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || speechSegments.length === 0) return;
    if (index >= speechSegments.length) {
      stopSpeech();
      return;
    }

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(speechSegments[index]);
    if (selectedSpeechVoice) utterance.voice = selectedSpeechVoice;
    utterance.rate = speechRateRef.current;
    utterance.pitch = speechPitch;
    utterance.onboundary = (event) => {
      if (event.name && event.name !== 'word') return;
      const word = getSpeechWordAtBoundary(speechSegments[index], event.charIndex);
      setActiveSpeechWordRange(word ? { segmentIndex: index, start: word.start, end: word.end } : null);
    };
    utterance.onend = () => {
      if (speechStoppedRef.current || speechPausedRef.current || speechRestartingRef.current || Date.now() < speechIgnoreCancelEventsUntilRef.current) return;
      setActiveSpeechWordRange(null);
      speakSpeechSegmentRef.current?.(index + 1);
    };
    utterance.onerror = () => {
      if (speechPausedRef.current || speechRestartingRef.current || Date.now() < speechIgnoreCancelEventsUntilRef.current) return;
      stopSpeech();
    };
    speechStoppedRef.current = false;
    speechPausedRef.current = false;
    setActiveSpeechSegmentIndex(index);
    setActiveSpeechWordRange(null);
    setSpeechStatus('playing');
    speakUtterance(utterance);
  }, [selectedSpeechVoice, speechPitch, speechSegments, stopSpeech]);
  speakSpeechSegmentRef.current = speakSpeechSegment;
  const getSelectedReaderSpeechText = useCallback(() => {
    try {
      if (isExternalTextReader) {
        return inlineReaderFrameRef.current?.contentWindow?.getSelection()?.toString().replace(/\s+/g, ' ').trim() || '';
      }

      const selection = window.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) return '';
      const selectedRange = selection.getRangeAt(0);
      if (!contentRef.current?.contains(selectedRange.commonAncestorContainer)) return '';
      return selection.toString().replace(/\s+/g, ' ').trim();
    } catch {
      return '';
    }
  }, [isExternalTextReader]);

  const startSpeech = () => {
    if (speechStatus === 'paused' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      speechPausedRef.current = false;
      window.speechSynthesis.resume();
      setSpeechStatus('playing');
      return;
    }

    const selectedText = getSelectedReaderSpeechText();
    if (selectedText.length > 1) {
      stopSpeech();
      setSpeechTextOverride(selectedText);
      externalSpeechCandidateIndexRef.current = 0;
      window.setTimeout(() => {
        speechStoppedRef.current = false;
        speakSpeechSegmentRef.current?.(0);
      }, 0);
      return;
    }

    if (speechTextOverride) {
      setSpeechTextOverride('');
      window.setTimeout(() => {
        speechStoppedRef.current = false;
        speakSpeechSegmentRef.current?.(0);
      }, 0);
      return;
    }

    speechStoppedRef.current = false;
    speakSpeechSegment(activeSpeechSegmentIndex ?? 0);
  };
  const startSpeechFromText = useCallback((text: string) => {
    const speechText = text.replace(/\s+/g, ' ').trim();
    if (speechText.length < 2) return;
    stopSpeech();
    setSpeechTextOverride(speechText);
    externalSpeechCandidateIndexRef.current = 0;
    window.setTimeout(() => {
      speechStoppedRef.current = false;
      speakSpeechSegmentRef.current?.(0);
    }, 0);
  }, [stopSpeech]);
  const closeLookupPanel = useCallback(() => {
    lookupControllerRef.current?.abort();
    lookupControllerRef.current = null;
    lookupAudioRef.current?.pause();
    lookupAudioRef.current = null;
    setLookupPanel(null);
  }, []);
  const lookupSelectedWord = useCallback((rawText: string) => {
    const normalizedInput = normalizeNepaliTextToUnicode(rawText).replace(/\s+/g, ' ').trim();
    if (!normalizedInput) return;
    const cleaned = normalizeDictionaryQuery(normalizedInput);
    const devanagariWord = cleaned.match(/[\u0900-\u097F]+/u)?.[0] || '';
    const query = getDictionaryLanguageForQuery(cleaned)
      ? cleaned
      : (devanagariWord || cleaned.match(/[\p{L}\p{N}'-]+/u)?.[0] || '');
    if (!getDictionaryLanguageForQuery(query)) return;

    lookupControllerRef.current?.abort();
    const controller = new AbortController();
    lookupControllerRef.current = controller;
    setLookupPanel({ word: query, entries: [], loading: true, error: '' });
    setReaderSelectionBar(null);

    fetchDictionaryEntries(query, controller.signal)
      .then((entries) => {
        setLookupPanel((current) => (current ? { ...current, entries, loading: false } : current));
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setLookupPanel((current) => (current ? { ...current, entries: [], loading: false, error: 'Dictionary lookup is unavailable right now.' } : current));
      });
  }, []);
  const refreshReaderSelectionBar = useCallback(() => {
    if (isExternal || isPdfReader || localIsMinimized || lookupPanel) {
      setReaderSelectionBar(null);
      return;
    }
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      setReaderSelectionBar(null);
      return;
    }
    const range = selection.getRangeAt(0);
    if (!contentRef.current?.contains(range.commonAncestorContainer)) {
      setReaderSelectionBar(null);
      return;
    }
    const text = selection.toString().replace(/\s+/g, ' ').trim();
    if (!text) {
      setReaderSelectionBar(null);
      return;
    }
    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      setReaderSelectionBar(null);
      return;
    }
    setSelectionBarCopied(false);
    setReaderSelectionBar({ x: rect.left + rect.width / 2, y: rect.top, text });
  }, [isExternal, isPdfReader, localIsMinimized, lookupPanel]);
  const copyReaderSelection = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try { document.execCommand('copy'); } catch { /* clipboard fallback */ }
      textarea.remove();
    }
    setSelectionBarCopied(true);
    window.setTimeout(() => setSelectionBarCopied(false), 1600);
  };
  const playLookupAudio = (url: string) => {
    lookupAudioRef.current?.pause();
    lookupAudioRef.current = new Audio(url);
    void lookupAudioRef.current.play();
  };
  const pauseSpeech = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    speechPausedRef.current = true;
    window.speechSynthesis.pause();
    setSpeechStatus('paused');
  };
  const handleInlineReaderLoad = useCallback(() => {
    iframeLoadedRef.current = true;
    setIframeLoading(false);
    externalSpeechHighlightRef.current = null;
    externalSpeechCandidateIndexRef.current = 0;
    externalSpeechCandidatesRef.current = [];
    if (!isExternalTextReader) return;

    try {
      const frameDocument = inlineReaderFrameRef.current?.contentDocument;
      const documentBody = frameDocument?.body;
      const readableNode = frameDocument?.querySelector('article, main, [data-reader-content]');
      const readableText = (readableNode?.textContent || documentBody?.innerText || '')
        .replace(/\s+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .replace(/[ \t]{2,}/g, ' ')
        .trim();
      const candidateRoot = readableNode || documentBody;
      externalSpeechCandidatesRef.current = candidateRoot ? getExternalSpeechCandidates(candidateRoot) : [];
      inlineReaderFrameRef.current?.contentWindow?.postMessage({
        type: 'bitlibrary-highlight-color',
        color: externalHighlightColor,
      }, window.location.origin);
      applyExternalReaderBackground(frameDocument || undefined, externalBackgroundPreset);
      setExternalReadableText(getExternalSpeechTextFromCandidates(externalSpeechCandidatesRef.current, readableText));
    } catch {
      setExternalReadableText('');
      externalSpeechCandidatesRef.current = [];
    }
  }, [externalBackgroundPreset, externalHighlightColor, isExternalTextReader]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const loadVoices = () => {
      const voices = window.speechSynthesis.getVoices();
      setSpeechVoices(voices);
      setSelectedSpeechVoiceURI((current) => current || getPreferredSpeechVoiceURI(voices));
    };

    loadVoices();
    const retryHandle = window.setTimeout(loadVoices, 250);
    window.speechSynthesis.addEventListener('voiceschanged', loadVoices);

    return () => {
      window.clearTimeout(retryHandle);
      window.speechSynthesis.removeEventListener('voiceschanged', loadVoices);
    };
  }, []);

  useEffect(() => {
    const handleReaderMessage = (event: MessageEvent) => {
      if (event.source !== inlineReaderFrameRef.current?.contentWindow) return;
      if (event.data?.type === 'bitlibrary-read-selection') {
        if (typeof event.data.text !== 'string') return;
        startSpeechFromText(event.data.text);
        return;
      }
      if (event.data?.type === 'bitlibrary-lookup-word') {
        if (typeof event.data.text !== 'string') return;
        lookupSelectedWord(event.data.text);
      }
    };

    window.addEventListener('message', handleReaderMessage);
    return () => window.removeEventListener('message', handleReaderMessage);
  }, [lookupSelectedWord, startSpeechFromText]);

  useEffect(() => {
    let hideTimer = 0;
    const scheduleRefresh = (delay: number) => {
      window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(refreshReaderSelectionBar, delay);
    };
    const handleSelectionChange = () => scheduleRefresh(60);
    const handleMouseUp = () => scheduleRefresh(0);
    const handleScroll = () => {
      if (readerSelectionBar) setReaderSelectionBar(null);
    };

    document.addEventListener('selectionchange', handleSelectionChange);
    document.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('scroll', handleScroll, true);

    return () => {
      window.clearTimeout(hideTimer);
      document.removeEventListener('selectionchange', handleSelectionChange);
      document.removeEventListener('mouseup', handleMouseUp);
      document.removeEventListener('scroll', handleScroll, true);
    };
  }, [readerSelectionBar, refreshReaderSelectionBar]);

  useEffect(() => {
    if (!isExternalTextReader) return;
    inlineReaderFrameRef.current?.contentWindow?.postMessage({
      type: 'bitlibrary-highlight-color',
      color: externalHighlightColor,
    }, window.location.origin);
  }, [externalHighlightColor, isExternalTextReader]);

  useEffect(() => {
    if (!isExternalTextReader) return;
    applyExternalReaderBackground(inlineReaderFrameRef.current?.contentDocument || undefined, externalBackgroundPreset);
  }, [externalBackgroundPreset, isExternalTextReader]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const syncThemeBackground = () => {
      if (!externalBackgroundTouchedRef.current) {
        setExternalBackgroundId(getDefaultExternalReaderBackgroundId());
      }
    };
    syncThemeBackground();
    const observer = new MutationObserver(syncThemeBackground);
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => () => stopSpeech(), [stopSpeech]);

  useEffect(() => () => {
    lookupControllerRef.current?.abort();
    lookupAudioRef.current?.pause();
  }, []);

  useEffect(() => {
    stopSpeech();
  }, [book.id, chapter, isExternal, readerUrl, stopSpeech]);

  useEffect(() => {
    activeSpeechSegmentIndexRef.current = activeSpeechSegmentIndex;
    if (activeSpeechSegmentIndex === null) return;
    speechSegmentRefs.current[activeSpeechSegmentIndex]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [activeSpeechSegmentIndex]);

  useEffect(() => {
    externalSpeechHighlightCleanupRef.current?.();
    externalSpeechHighlightCleanupRef.current = null;
    externalSpeechBlockRef.current?.removeAttribute('data-reader-speech-block');
    externalSpeechBlockRef.current = null;
    externalSpeechHighlightRef.current = null;

    if (!isExternalTextReader || speechStatus === 'idle' || activeSpeechSegmentIndex === null) return;

    try {
      const frameDocument = inlineReaderFrameRef.current?.contentDocument;
      const activeSegment = speechSegments[activeSpeechSegmentIndex];
      if (!frameDocument || !activeSegment) return;

      if (!frameDocument.getElementById('bitlibrary-reader-speech-highlight-style')) {
        const style = frameDocument.createElement('style');
        style.id = 'bitlibrary-reader-speech-highlight-style';
        style.textContent = `
          #bitlibrary-now-reading {
            position: fixed;
            left: 50%;
            top: 14px;
            z-index: 30;
            transform: translateX(-50%);
            max-width: min(760px, calc(100vw - 28px));
            border: 1px solid rgba(103,232,249,.32);
            border-radius: 999px;
            background: rgba(9,9,11,.88);
            color: #e0f2fe;
            padding: 8px 13px;
            font: 700 11px/1.35 ui-sans-serif,system-ui,sans-serif;
            letter-spacing: .08em;
            text-transform: uppercase;
            box-shadow: 0 16px 42px rgba(0,0,0,.32);
            backdrop-filter: blur(10px);
            pointer-events: none;
          }
          #bitlibrary-now-reading span {
            display: inline-block;
            max-width: 48ch;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            vertical-align: bottom;
            color: #f4f4f5;
            letter-spacing: 0;
            text-transform: none;
            font-weight: 600;
          }
          [data-reader-speech-block="true"] {
            outline: 2px solid rgba(103,232,249,.38) !important;
            outline-offset: 5px !important;
            border-radius: 6px !important;
            transition: outline .18s ease, outline-offset .18s ease !important;
          }
          [data-reader-speech-highlight="true"] {
            background: rgba(103,232,249,.28) !important;
            box-shadow: 0 0 0 2px rgba(103,232,249,.18) !important;
            border-radius: 4px !important;
            transition: background .16s ease, box-shadow .16s ease !important;
          }
          [data-reader-speech-word="true"] {
            background: rgba(103,232,249,.28) !important;
            color: #f4f4f5 !important;
            border-radius: 4px !important;
            box-shadow: 0 0 0 2px rgba(103,232,249,.18) !important;
          }
          [data-reader-speech-highlight-mode="word"] {
            background: transparent !important;
            box-shadow: none !important;
          }
        `;
        frameDocument.head.appendChild(style);
      }

      if (externalSpeechCandidatesRef.current.length === 0) {
        const root = frameDocument.querySelector('[data-reader-content]') || frameDocument.body;
        externalSpeechCandidatesRef.current = getExternalSpeechCandidates(root);
      }

      const segmentText = normalizeReaderText(activeSegment);
      const primaryNeedle = segmentText.length > 180 ? segmentText.slice(0, 180) : segmentText;
      const fallbackNeedle = segmentText.split(' ').slice(0, 14).join(' ');
      const candidates = externalSpeechCandidatesRef.current;
      const matchesSegment = (candidate: { text: string }) => (
        Boolean(primaryNeedle && candidate.text.includes(primaryNeedle))
        || Boolean(fallbackNeedle && candidate.text.includes(fallbackNeedle))
      );
      const startIndex = Math.min(externalSpeechCandidateIndexRef.current, Math.max(candidates.length - 1, 0));
      let matchedIndex = candidates.findIndex((candidate, index) => index >= startIndex && matchesSegment(candidate));
      if (matchedIndex < 0) {
        matchedIndex = candidates.findIndex(matchesSegment);
      }

      if (matchedIndex < 0) {
        const segmentTokens = Array.from(new Set(getReaderMatchTokens(segmentText))).slice(0, 36);
        const minimumScore = Math.min(4, Math.max(2, Math.ceil(segmentTokens.length * 0.28)));
        let bestMatch = { index: -1, score: 0 };
        candidates.forEach((candidate, index) => {
          const score = segmentTokens.reduce((total, token) => total + (candidate.tokens.has(token) ? 1 : 0), 0);
          const proximityBonus = index >= startIndex ? 0.35 : 0;
          if (score + proximityBonus > bestMatch.score) {
            bestMatch = { index, score: score + proximityBonus };
          }
        });
        if (bestMatch.index >= 0 && bestMatch.score >= minimumScore) {
          matchedIndex = bestMatch.index;
        }
      }
      const highlightedElement = matchedIndex >= 0 ? candidates[matchedIndex]?.element : null;

      if (!highlightedElement) return;
      externalSpeechCandidateIndexRef.current = Math.min(matchedIndex + 1, candidates.length - 1);
      const highlightedSpan = wrapReaderSpeechText(highlightedElement, activeSegment, frameDocument);
      if (!highlightedSpan) return;
      highlightedSpan.setAttribute('data-reader-speech-highlight-mode', speechHighlightMode);
      const activeWord = activeSpeechWordRange?.segmentIndex === activeSpeechSegmentIndex
        ? activeSegment.slice(activeSpeechWordRange.start, activeSpeechWordRange.end)
        : '';
      if (speechHighlightMode === 'word' && activeWord) wrapReaderSpeechWord(highlightedSpan, activeWord, frameDocument);
      if (speechHighlightMode === 'paragraph') highlightedElement.setAttribute('data-reader-speech-block', 'true');
      externalSpeechBlockRef.current = highlightedElement;
      let locator = frameDocument.getElementById('bitlibrary-now-reading');
      if (!locator) {
        locator = frameDocument.createElement('div');
        locator.id = 'bitlibrary-now-reading';
        frameDocument.body.appendChild(locator);
      }
      locator.innerHTML = `Now reading&nbsp; <span></span>`;
      locator.querySelector('span')!.textContent = activeSegment;
      externalSpeechLocatorRef.current = locator;
      highlightedElement.scrollIntoView({ block: 'center', behavior: 'smooth' });
      externalSpeechHighlightRef.current = highlightedSpan;
      externalSpeechHighlightCleanupRef.current = () => {
        externalSpeechBlockRef.current?.removeAttribute('data-reader-speech-block');
        externalSpeechBlockRef.current = null;
        const parent = highlightedSpan.parentNode;
        if (!parent) return;
        unwrapReaderSpeechWords(highlightedSpan);
        while (highlightedSpan.firstChild) {
          parent.insertBefore(highlightedSpan.firstChild, highlightedSpan);
        }
        parent.removeChild(highlightedSpan);
        parent.normalize();
      };
    } catch {
      externalSpeechHighlightCleanupRef.current = null;
      externalSpeechBlockRef.current?.removeAttribute('data-reader-speech-block');
      externalSpeechBlockRef.current = null;
      externalSpeechHighlightRef.current = null;
    }

    return () => {
      externalSpeechHighlightCleanupRef.current?.();
      externalSpeechHighlightCleanupRef.current = null;
      externalSpeechBlockRef.current?.removeAttribute('data-reader-speech-block');
      externalSpeechBlockRef.current = null;
      externalSpeechHighlightRef.current = null;
    };
  }, [activeSpeechSegmentIndex, activeSpeechWordRange, isExternalTextReader, speechHighlightMode, speechSegments, speechStatus]);

  useEffect(() => {
    if (speechStatus !== 'idle') return;
    externalSpeechLocatorRef.current?.remove();
    externalSpeechLocatorRef.current = null;
  }, [speechStatus]);

  const restartCurrentSpeechSegment = useCallback(() => {
    if (speechStatus !== 'playing' || activeSpeechSegmentIndexRef.current === null) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    speechRestartingRef.current = true;
    speechIgnoreCancelEventsUntilRef.current = Date.now() + 500;
    window.speechSynthesis.cancel();
    window.setTimeout(() => {
      speechRestartingRef.current = false;
      speechStoppedRef.current = false;
      speakSpeechSegmentRef.current?.(activeSpeechSegmentIndexRef.current ?? 0);
    }, 0);
  }, [speechStatus]);

  useEffect(() => {
    restartCurrentSpeechSegment();
  }, [restartCurrentSpeechSegment, selectedSpeechVoiceURI, speechPitch]);

  const handleSpeechRateChange = useCallback((value: number) => {
    const nextRate = Number(value.toFixed(1));
    speechRateRef.current = nextRate;
    setSpeechRate(nextRate);

    if (speechRateRestartTimerRef.current !== null) {
      window.clearTimeout(speechRateRestartTimerRef.current);
    }

    if (speechStatus !== 'playing' || activeSpeechSegmentIndexRef.current === null) return;
    speechRateRestartTimerRef.current = window.setTimeout(() => {
      speechRateRestartTimerRef.current = null;
      restartCurrentSpeechSegment();
    }, 35);
  }, [restartCurrentSpeechSegment, speechStatus]);

  useEffect(() => () => {
    if (speechRateRestartTimerRef.current !== null) {
      window.clearTimeout(speechRateRestartTimerRef.current);
    }
  }, []);
  const handleSpeechPillPointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button,select,input,label')) return;
    const rect = event.currentTarget.getBoundingClientRect();
    speechPillDragRef.current = {
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }, []);
  const handleSpeechPillPointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const drag = speechPillDragRef.current;
    if (!drag) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const maxX = Math.max(12, window.innerWidth - rect.width - 12);
    const maxY = Math.max(12, window.innerHeight - rect.height - 12);
    setSpeechPillPosition({
      x: Math.min(maxX, Math.max(12, event.clientX - drag.offsetX)),
      y: Math.min(maxY, Math.max(12, event.clientY - drag.offsetY)),
    });
  }, []);
  const handleSpeechPillPointerUp = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    speechPillDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }, []);
  const goToPdfChapter = (index: number) => {
    if (index < 0 || index >= pdfChapters.length) return;
    setSelectedPdfChapterIndex(index);
  };
  const goToPreviousPdfChapter = () => {
    setSelectedPdfChapterIndex((index) => Math.max(0, index - 1));
  };
  const goToNextPdfChapter = () => {
    setSelectedPdfChapterIndex((index) => Math.min(pdfChapters.length - 1, index + 1));
  };
  useEffect(() => {
    const nextChapter = pdfChapters[selectedPdfChapterIndex + 1];
    if (!nextChapter) return;

    const controller = new AbortController();
    const preloadPdfChapter = async () => {
      const preloadUrl = getPdfProxyUrl(nextChapter.pdfUrl);
      if (preloadedPdfChapterUrlsRef.current.has(preloadUrl)) return;

      try {
        const response = await fetch(preloadUrl, {
          cache: 'force-cache',
          signal: controller.signal,
        });

        if (response.ok) {
          await response.arrayBuffer();
          preloadedPdfChapterUrlsRef.current.add(preloadUrl);
        }
      } catch {
        // Preloading is best-effort; normal reader loading remains authoritative.
      }
    };

    void preloadPdfChapter();

    return () => controller.abort();
  }, [pdfChapters, selectedPdfChapterIndex]);

  const lastIframeUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isExternal || isPdfReader || !canEmbedReaderUrl) return;
    if (lastIframeUrlRef.current !== readerUrl) {
      lastIframeUrlRef.current = readerUrl;
      setIframeLoadAttempt(0);
    }
    iframeLoadedRef.current = false;
    setIframeLoading(true);
    setExternalReadableText('');
    const fallbackTimer = window.setTimeout(() => {
      if (iframeLoadedRef.current) return;
      if (iframeLoadAttempt < MAX_IFRAME_LOAD_ATTEMPTS - 1) {
        setIframeLoadAttempt((attempt) => attempt + 1);
      } else {
        setIframeLoading(false);
      }
    }, IFRAME_LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(fallbackTimer);
  }, [canEmbedReaderUrl, iframeLoadAttempt, isExternal, isPdfReader, readerUrl]);

  useEffect(() => {
    setSelectedPdfChapterIndex(readSavedPdfChapterIndex(book.id, pdfChapters.length));
    preloadedPdfChapterUrlsRef.current.clear();
    setSelectedResourceUrl('');
    autoSavedStudyBookRef.current = null;
    setPdfTableOfContents({ status: 'idle', items: [], pageCount: 0 });
    setPdfTableOfContentsRequestId(0);
    setChapterAudio([]);
    setChapterAudioLoading(false);
    setChapterAudioRequested(false);
    setChapterAudioExpanded(false);
    setSelectedChapterAudioIndex(null);
    setSearchOpen(false);
    setSearchQuery('');
    setSearchActiveIndex(0);
    setSearchMatchTotal(0);
    setSearchLoading(false);
    setSearchResults([]);
    setSearchPageOnly(false);
    searchMarksRef.current = [];
  }, [book.id, pdfChapters.length]);

  useEffect(() => {
    setPdfTableOfContents({ status: 'idle', items: [], pageCount: 0 });
    setPdfTableOfContentsRequestId(0);
  }, [readerUrl]);

  useEffect(() => {
    if (!isPdfReader && !canLoadChapterAudio && sidebarTab === 'contents') {
      setSidebarTab('saved');
    }
  }, [canLoadChapterAudio, isPdfReader, sidebarTab]);

  useEffect(() => {
    if (pdfChapters.length < 2) return;
    writeSavedPdfChapterIndex(book.id, selectedPdfChapterIndex, pdfChapters.length);
  }, [book.id, pdfChapters.length, selectedPdfChapterIndex]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lookupPanel) {
          closeLookupPanel();
        } else if (speechStatus !== 'idle') {
          stopSpeech();
        } else if (sidebarOpen) {
          setSidebarOpen(false);
        } else if (isImmersive) {
          exitFocusMode();
        } else if (!isMinimized) {
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [closeLookupPanel, isImmersive, isMinimized, lookupPanel, sidebarOpen, speechStatus, stopSpeech]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setIsImmersive(false);
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  useEffect(() => {
    if (isExternal) {
      setLoading(false);
      return;
    }
    let mounted = true;
    const loadChapter = async () => {
      setLoading(true);
      setContent('');
      let firstChunk = true;

      try {
        await streamBookChapter(book, chapter, (chunk) => {
          if (!mounted) return;
          if (firstChunk) {
            setLoading(false);
            firstChunk = false;
          }
          setContent(prev => prev + chunk);
        });
      } catch (err) {
        if (mounted) setContent("ERROR: Neural downlink failure.");
      } finally {
        if (mounted) setLoading(false);
      }
    };
    loadChapter();

    // 2. Pre-fetch next chapter node for seamless transition
    if (chapter < 50) { // Limit pre-fetch
      const prefetch = async () => {
        try {
          await streamBookChapter(book, chapter + 1);
        } catch { /* Ignore prefetch failures */ }
      };
      void prefetch();
    }

    return () => { mounted = false; };
  }, [book, chapter, isExternal]);

  const enterFocusMode = () => {
    setIsImmersive(true);
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(err => {
        console.error(`Error attempting to enable full-screen mode: ${err.message}`);
      });
    }
  };

  const exitFocusMode = () => {
    setIsImmersive(false);
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(err => {
        console.error(`Error attempting to exit full-screen mode: ${err.message}`);
      });
    }
  };

  const triggerPdfStudyAction = (type: PdfStudyAction['type'], page?: number, highlightId?: string) => {
    setPdfStudyAction({ id: Date.now(), type, page, highlightId });
  };

  const handlePdfStudySnapshotChange = useCallback((snapshot: PdfStudySnapshot) => {
    setPdfStudySnapshot(snapshot);

    const hasSavedPdfStudy = snapshot.bookmarkCount > 0 || snapshot.highlightCount > 0;
    if (!hasSavedPdfStudy || autoSavedStudyBookRef.current === book.id) return;

    autoSavedStudyBookRef.current = book.id;
    saveBook(book);
  }, [book]);

  const handlePdfTableOfContentsChange = useCallback((snapshot: PdfTableOfContentsSnapshot) => {
    setPdfTableOfContents(snapshot);
  }, []);

  const loadChapterAudio = useCallback(async () => {
    if (!book.grade || !chapterAudioSubject || chapterAudioRequested || chapterAudioLoading) return;

    setChapterAudioRequested(true);
    setChapterAudioLoading(true);
    try {
      const chapters = await fetchYoBookGradeAudio(book.grade, chapterAudioSubject);
      setChapterAudio(chapters);
    } catch (error) {
      console.error('Reader chapter audio sync failed:', error);
      setChapterAudio([]);
    } finally {
      setChapterAudioLoading(false);
    }
  }, [book.grade, chapterAudioLoading, chapterAudioRequested, chapterAudioSubject]);

  const openPdfContentsTab = () => {
    setSidebarTab('contents');
    if (isPdfReader && pdfTableOfContents.status === 'idle') {
      setPdfTableOfContentsRequestId((requestId) => requestId + 1);
    }
  };

  const toggleHighlightPage = (page: number) => {
    setExpandedHighlightPages((current) => ({
      ...current,
      [page]: !current[page],
    }));
  };

  const groupedTextHighlights = useMemo(() => {
    const groups = new Map<number, NonNullable<PdfStudySnapshot['textHighlights']>>();
    pdfStudySnapshot?.textHighlights.forEach((highlight) => {
      const pageHighlights = groups.get(highlight.page) ?? [];
      pageHighlights.push(highlight);
      groups.set(highlight.page, pageHighlights);
    });

    return Array.from(groups.entries())
      .sort(([pageA], [pageB]) => pageA - pageB)
      .map(([page, highlights]) => ({ page, highlights }));
  }, [pdfStudySnapshot?.textHighlights]);

  const getSearchRoot = useCallback((): ParentNode | null => {
    if (isPdfReader) return null;
    if (isExternalTextReader) {
      return inlineReaderFrameRef.current?.contentDocument?.body || null;
    }
    return contentRef.current;
  }, [isExternalTextReader, isPdfReader]);

  const clearTextSearchMarks = useCallback(() => {
    if (isPdfReader) return;
    const root = getSearchRoot();
    if (root) unwrapReaderSearchMatches(root);
    searchMarksRef.current = [];
    setSearchMatchTotal(0);
    setSearchActiveIndex(0);
  }, [getSearchRoot, isPdfReader]);

  const handleSearchResultsChange = useCallback((results: PdfSearchResults) => {
    setSearchMatchTotal(results.total);
    setSearchActiveIndex(results.total > 0 ? Math.min(results.activeIndex, results.total - 1) : 0);
    setSearchLoading(results.loading);
    setSearchResults(results.matches);
  }, []);

  const navigateSearch = useCallback((direction: 'next' | 'prev') => {
    const total = searchMatchTotal;
    if (total <= 0) return;
    let nextIndex: number;
    if (direction === 'next') {
      nextIndex = searchActiveIndex >= total - 1 ? 0 : searchActiveIndex + 1;
    } else {
      nextIndex = searchActiveIndex <= 0 ? total - 1 : searchActiveIndex - 1;
    }
    setSearchActiveIndex(nextIndex);
    setSearchNavRequest((request) => request + 1);
  }, [searchActiveIndex, searchMatchTotal]);

  const jumpToSearchResult = useCallback((index: number) => {
    setSearchActiveIndex(index);
    setSearchNavRequest((request) => request + 1);
    setSearchResultsCollapsed(true);
  }, []);

  const rememberSearch = useCallback((query: string) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    setRecentSearches((current) => {
      const next = [trimmed, ...current.filter((item) => item.toLowerCase() !== trimmed.toLowerCase())].slice(0, RECENT_SEARCHES_LIMIT);
      writeRecentSearches(next);
      return next;
    });
  }, []);

  const closeSearch = useCallback(() => {
    if (searchQuery.trim()) {
      rememberSearch(searchQuery);
    }
    setSearchOpen(false);
    setSearchLoading(false);
    setSearchResults([]);
    setSearchResultsCollapsed(false);
  }, [rememberSearch, searchQuery]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    const handle = window.setTimeout(() => searchInputRef.current?.focus(), 30);
    return () => window.clearTimeout(handle);
  }, [searchOpen]);

  useEffect(() => {
    if (!searchOpen) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (searchPanelRef.current && !searchPanelRef.current.contains(event.target as Node)) {
        setSearchResultsCollapsed(true);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [searchOpen]);

  useEffect(() => {
    if (isPdfReader) {
      setSearchRequestVersion((version) => version + 1);
      return;
    }
    if (!searchOpen) return;
    const root = getSearchRoot();
    if (!root) return;
    if (!searchQuery.trim()) {
      unwrapReaderSearchMatches(root);
      searchMarksRef.current = [];
      setSearchMatchTotal(0);
      setSearchActiveIndex(0);
      setSearchResults([]);
      return;
    }

    let cancelled = false;
    const handle = window.setTimeout(() => {
      if (cancelled) return;
      const { total, marks, snippets } = applyReaderSearch(root, searchQuery, searchCaseSensitive, searchWholeWord);
      if (cancelled) return;
      searchMarksRef.current = marks;
      setSearchMatchTotal(total);
      setSearchActiveIndex((index) => (total > 0 ? Math.min(index, total - 1) : 0));
      setSearchResults(snippets.map((snippet) => ({ snippet })));
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [content, externalReadableText, getSearchRoot, isExternalTextReader, isPdfReader, searchCaseSensitive, searchOpen, searchPageOnly, searchQuery, searchWholeWord]);

  useEffect(() => {
    if (isPdfReader) return;
    if (!searchOpen || !searchQuery.trim()) return;
    const activeMark = setReaderSearchActiveMark(searchMarksRef.current, searchActiveIndex);
    if (activeMark) {
      activeMark.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [isPdfReader, searchActiveIndex, searchOpen, searchQuery]);

  useEffect(() => {
    if (searchOpen || isPdfReader) return;
    clearTextSearchMarks();
  }, [clearTextSearchMarks, isPdfReader, searchOpen]);

  // If minimized, render as a compact floating node (PiP)
  if (localIsMinimized) {
    return (
      <div
        onClick={toggleMinimized}
        className="fixed bottom-8 right-8 w-48 h-72 bg-bit-panel/80 backdrop-blur-xl border border-bit-border rounded-2xl shadow-2xl z-[1000] cursor-pointer hover:scale-105 hover:border-bit-accent/40 transition-all duration-500 overflow-hidden animate-fade-in group"
      >
        <div className="relative w-full h-full overflow-hidden">
          {book.coverUrl ? (
            <img src={book.coverUrl} className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity duration-700" alt={book.title} />
          ) : (
            <div className={`w-full h-full bg-gradient-to-br ${book.coverGradient || 'from-bit-accent/10 to-transparent'} flex items-center justify-center p-6 text-center`}>
              <p className="text-bit-muted font-display font-bold text-xs uppercase tracking-widest leading-relaxed">{book.title}</p>
            </div>
          )}

          {/* Minimalist Hover Overlay */}
          <div className="absolute inset-0 bg-bit-bg/40 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-3 backdrop-blur-[2px]">
            <div className="p-2.5 bg-bit-panel/60 backdrop-blur-md rounded-full text-bit-text border border-bit-border">
              <Maximize2 size={20} />
            </div>
            <p className="text-[9px] text-bit-text font-mono uppercase tracking-[0.2em] font-bold">Open</p>
          </div>

          <div className="absolute top-2 right-2 flex gap-2 z-30">
            <button
              onClick={(e) => { e.stopPropagation(); onClose(); }}
              className="p-1.5 bg-bit-panel/80 backdrop-blur-md rounded-full text-bit-muted hover:text-red-500 hover:bg-bit-panel transition-all opacity-0 group-hover:opacity-100 shadow-lg"
              title="Terminate Stream"
            >
              <X size={12} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Final Immersive Render
  return (
    <div className={`fixed inset-0 z-[1000] bg-bit-bg flex flex-col animate-fade-in overflow-hidden shadow-2xl transition-all duration-700`}>
      {/* Smart Reveal Header */}
      {(!isImmersive || window.matchMedia('(hover: hover)').matches) && (
      <header className={`h-14 sm:h-16 border-b border-bit-border bg-bit-panel/80 backdrop-blur-2xl flex items-center justify-between gap-3 px-3 sm:px-6 z-[10001] transition-all duration-300 ${isImmersive ? 'absolute top-0 left-0 right-0 -translate-y-full hover:translate-y-0 opacity-0 hover:opacity-100' : 'relative'}`}>
        <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-4">
          <button
            onClick={onClose}
            className="flex shrink-0 items-center gap-2 pr-2 transition-all group sm:border-r sm:border-bit-border sm:pr-6"
            aria-label="Close reader"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-full border border-bit-border bg-bit-panel/50 text-bit-accent shadow-sm transition-all group-hover:bg-bit-accent group-hover:text-white">
              <ArrowLeft size={17} />
            </div>
            <span className="hidden sm:block text-[10px] font-mono font-bold text-bit-text tracking-widest uppercase">close</span>
          </button>
          <div className="hidden min-w-0 sm:block">
            <div className="flex items-center gap-2">
              <h2 className="max-w-[200px] line-clamp-1 font-display font-semibold tracking-tight text-bit-text md:max-w-md">{book.title}</h2>
              <button
                type="button"
                onClick={() => toggleSavedBook(book)}
                className={`shrink-0 rounded-lg p-1.5 transition-colors ${isBookSaved ? 'text-bit-accent hover:bg-bit-accent/10' : 'text-bit-muted hover:bg-bit-panel hover:text-bit-text'}`}
                title={isBookSaved ? 'Remove bookmark' : 'Bookmark this book'}
                aria-label={isBookSaved ? 'Remove bookmark' : 'Bookmark this book'}
                aria-pressed={isBookSaved}
              >
                <Bookmark size={16} className={isBookSaved ? 'fill-current' : ''} />
              </button>
            </div>
            <div className="flex items-center gap-2">
              <Zap size={10} className="text-bit-accent" />
              <p className="text-[9px] font-mono font-bold uppercase tracking-widest text-bit-accent/60">Sector_ID: {book.id.substring(0, 8)}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => toggleSavedBook(book)}
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors sm:hidden ${isBookSaved ? 'border-bit-accent/40 bg-bit-accent/10 text-bit-accent' : 'border-bit-border bg-bit-panel/50 text-bit-muted hover:text-bit-text'}`}
            title={isBookSaved ? 'Remove bookmark' : 'Bookmark this book'}
            aria-label={isBookSaved ? 'Remove bookmark' : 'Bookmark this book'}
            aria-pressed={isBookSaved}
          >
            <Bookmark size={16} className={isBookSaved ? 'fill-current' : ''} />
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:gap-6">
          {readableResources.length > 1 && !activePdfChapter && (
            <AppSelect
              label="Format"
              value={readerResource?.url || readableResources[0]?.url || ''}
              onChange={setSelectedResourceUrl}
              options={readableResources.map((entry, index) => ({
                value: entry.url,
                label: `${entry.format.toUpperCase()}${entry.provider ? ` · ${entry.provider}` : ''}${index === 0 ? ' · best' : ''}`,
              }))}
              className="hidden max-w-72 md:inline-flex"
              selectClassName="bg-bit-panel/50 shadow-sm max-w-52"
              ariaLabel="Select reading format"
            />
          )}
          {isPdfReader && pdfChapters.length > 1 && (
            <AppSelect
              label="Chapter"
              value={String(selectedPdfChapterIndex)}
              onChange={(value) => setSelectedPdfChapterIndex(Number(value))}
              options={pdfChapters.map((entry, index) => ({
                value: String(index),
                label: entry.title,
              }))}
              className="hidden max-w-64 md:inline-flex"
              selectClassName="bg-bit-panel/50 shadow-sm max-w-44"
              ariaLabel="Select PDF chapter"
            />
          )}
          {!isExternal && (
            <div className="hidden lg:flex items-center bg-bit-panel/50 rounded-lg border border-bit-border p-1 shadow-sm">
              <button
                onClick={() => setFontSize(Math.max(12, fontSize - 2))}
                className="p-2 hover:bg-bit-panel rounded text-bit-muted hover:text-bit-text transition-colors font-bold"
              >
                A-
              </button>
              <div className="w-[1px] h-4 bg-bit-border mx-1"></div>
              <button
                onClick={() => setFontSize(Math.min(32, fontSize + 2))}
                className="p-2 hover:bg-bit-panel rounded text-bit-muted hover:text-bit-text transition-colors font-bold"
              >
                A+
              </button>
            </div>
          )}

          <div className="flex items-center gap-1 rounded-xl border border-bit-border bg-bit-panel/50 p-1 shadow-sm">
            {canUseReaderSpeech && (
              <>
                <button
                  type="button"
                  onClick={speechStatus !== 'idle' ? stopSpeech : startSpeech}
                  disabled={speechSegments.length === 0}
                  className="rounded-lg p-2.5 text-bit-accent transition-all hover:bg-bit-panel hover:text-bit-text disabled:cursor-not-allowed disabled:opacity-40 sm:border-r sm:border-bit-border sm:p-3 group"
                  title={speechStatus !== 'idle' ? 'Stop read aloud' : 'Read aloud'}
                  aria-label={speechStatus !== 'idle' ? 'Stop read aloud' : 'Read aloud'}
                >
                  <Headphones size={17} className="sm:size-[18px]" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
              className={`rounded-lg p-2.5 transition-all sm:p-3 group ${searchOpen ? 'bg-bit-accent text-white' : 'text-bit-muted hover:bg-bit-panel hover:text-bit-accent'}`}
              title="Find in this book"
              aria-label="Find in this book"
              aria-expanded={searchOpen}
            >
              <Search size={17} className="sm:size-[18px]" />
            </button>
            {isExternal && (
              <a 
                href={readerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-lg p-2.5 text-bit-accent transition-all hover:bg-bit-panel hover:text-bit-text sm:border-r sm:border-bit-border sm:p-3 group"
                title={isPdfReader ? 'Open PDF in new tab' : 'Open External Archive'}
                aria-label={isPdfReader ? 'Open PDF in new tab' : 'Open external archive'}
              >
                <ExternalLink size={17} className="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 sm:size-[18px]" />
              </a>
            )}
            <DownloadSplitButton options={downloadOptions} variant="icon" />
            <button
              onClick={toggleMinimized}
              className="rounded-lg p-2.5 text-bit-muted transition-all hover:bg-bit-panel hover:text-bit-accent sm:p-3 group"
              title="Minimize stream (PiP)"
            >
              <PictureInPicture size={17} className="group-hover:scale-110 sm:size-[18px]" />
            </button>
            <button
              onClick={enterFocusMode}
              className="rounded-lg p-2.5 text-bit-muted transition-all hover:bg-bit-panel hover:text-bit-accent sm:p-3 group"
              title="Focus mode"
              aria-label="Enter focus mode"
            >
              <Maximize2 size={17} className="group-hover:scale-110 sm:size-[18px]" />
            </button>
            <button
              onClick={() => {
                setSidebarOpen((open) => !open);
              }}
              className={`rounded-lg p-2.5 transition-all sm:p-3 group ${sidebarOpen ? 'bg-bit-accent text-white' : 'text-bit-muted hover:bg-bit-panel hover:text-bit-accent'}`}
              title="Reader sidebar"
              aria-label="Open reader sidebar"
              aria-expanded={sidebarOpen}
            >
              <PanelRight size={17} className="transition-transform group-hover:translate-x-0.5 sm:size-[18px]" />
            </button>
          </div>
        </div>
      </header>
      )}

      {sidebarOpen && (
        <aside className={`fixed bottom-0 right-0 z-[10120] isolate flex w-full flex-col overflow-hidden border-l border-bit-border bg-bit-bg shadow-[-18px_0_60px_rgba(0,0,0,0.42),0_0_0_1px_rgba(255,255,255,0.05)] ring-1 ring-white/5 animate-fade-in sm:w-[min(23rem,100vw)] ${isImmersive ? 'top-0' : 'top-14 sm:top-16'}`}>
          <div className="pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(180deg,rgba(255,255,255,0.045),rgba(255,255,255,0.015)_35%,rgba(0,0,0,0.08))]" />
          <div className="pointer-events-none absolute inset-y-0 left-0 -z-10 w-px bg-gradient-to-b from-bit-accent/60 via-bit-border to-transparent" />
          <div className="border-b border-bit-border/70 bg-bit-bg px-5 py-3 flex items-center gap-2">
            <div className="flex flex-1 rounded-full border border-bit-border bg-bit-panel/50 p-1">
              {(isPdfReader || canLoadChapterAudio) && (
                <button
                  type="button"
                  onClick={openPdfContentsTab}
                  className={`h-9 flex-1 rounded-full text-xs font-semibold transition-all ${sidebarTab === 'contents' ? 'bg-bit-accent text-white shadow-sm shadow-bit-accent/20' : 'text-bit-muted hover:text-bit-text'}`}
                >
                  Contents
                </button>
              )}
              <button
                type="button"
                onClick={() => setSidebarTab('saved')}
                className={`h-9 flex-1 rounded-full text-xs font-semibold transition-all ${sidebarTab === 'saved' ? 'bg-bit-accent text-white shadow-sm shadow-bit-accent/20' : 'text-bit-muted hover:text-bit-text'}`}
              >
                Saved
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab('look')}
                className={`h-9 flex-1 rounded-full text-xs font-semibold transition-all ${sidebarTab === 'look' ? 'bg-bit-accent text-white shadow-sm shadow-bit-accent/20' : 'text-bit-muted hover:text-bit-text'}`}
              >
                Look
              </button>
            </div>
            {isImmersive && (
              <button onClick={() => setSidebarOpen(false)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-bit-border text-bit-muted transition-all hover:bg-bit-panel hover:text-bit-text"
                aria-label="Close sidebar">
                <X size={15} />
              </button>
            )}
          </div>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-bit-bg p-5">
            {sidebarTab === 'contents' && (isPdfReader || canLoadChapterAudio) ? (
              <>
                {pdfChapters.length > 1 && (
                  <section className="rounded-xl border border-bit-border bg-bit-panel/25 p-4">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-bit-accent">
                        <BookOpen size={16} />
                        <p className="text-[10px] font-mono font-bold uppercase tracking-[0.22em]">Files</p>
                      </div>
                      <span className="text-[10px] font-mono font-bold text-bit-muted tabular-nums">
                        {selectedPdfChapterIndex + 1}/{pdfChapters.length}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {pdfChapters.map((entry, index) => (
                        <button
                          key={`${entry.pdfUrl}-${index}`}
                          type="button"
                          onClick={() => goToPdfChapter(index)}
                          className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left transition-all ${selectedPdfChapterIndex === index ? 'border-bit-accent bg-bit-accent text-white shadow-sm shadow-bit-accent/20' : 'border-bit-border bg-bit-bg/40 text-bit-muted hover:border-bit-accent/40 hover:text-bit-text'}`}
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold">{entry.title}</span>
                            <span className={`mt-1 block text-[9px] font-mono font-bold uppercase tracking-widest ${selectedPdfChapterIndex === index ? 'text-white/70' : 'text-bit-muted'}`}>
                              PDF {index + 1}
                            </span>
                          </span>
                          <ChevronRight size={14} className={`shrink-0 transition-transform ${selectedPdfChapterIndex === index ? 'translate-x-0.5' : ''}`} />
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {canLoadChapterAudio && (
                  <section className="rounded-xl border border-bit-border bg-bit-panel/25 p-4">
                    <button
                      type="button"
                      onClick={() => setChapterAudioExpanded((expanded) => !expanded)}
                      className="flex w-full items-center justify-between gap-3 text-left"
                      aria-expanded={chapterAudioExpanded}
                    >
                      <span className="flex items-center gap-2 text-bit-accent">
                        <Headphones size={16} />
                        <span className="text-[10px] font-mono font-bold uppercase tracking-[0.22em]">Chapter audio</span>
                      </span>
                      <span className="flex items-center gap-2">
                        {chapterAudio.length > 0 && (
                          <span className="text-[10px] font-mono font-bold text-bit-muted tabular-nums">
                            {chapterAudio.length}
                          </span>
                        )}
                        <ChevronRight size={15} className={`text-bit-muted transition-transform ${chapterAudioExpanded ? 'rotate-90 text-bit-accent' : ''}`} />
                      </span>
                    </button>

                    {chapterAudioExpanded && !chapterAudioRequested && (
                      <button
                        type="button"
                        onClick={loadChapterAudio}
                        className="mt-3 inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-bit-border bg-bit-bg/40 px-3 text-sm font-semibold text-bit-muted transition-all hover:border-bit-accent/40 hover:text-bit-accent"
                      >
                        <Headphones size={16} />
                        Load chapter audio
                      </button>
                    )}

                    {chapterAudioExpanded && chapterAudioLoading && (
                      <div className="mt-3 space-y-2">
                        {[1, 2, 3].map((item) => (
                          <div key={item} className="h-20 animate-shimmer rounded-lg border border-bit-border/40 bg-bit-bg/30" />
                        ))}
                      </div>
                    )}

                    {chapterAudioExpanded && !chapterAudioLoading && chapterAudio.length > 0 && (
                      <div className="mt-3 space-y-3">
                        {selectedChapterAudio && (
                          <div className="rounded-xl border border-bit-accent/35 bg-bit-accent/10 p-3">
                            <div className="mb-3 flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => setSelectedChapterAudioIndex((index) => index === null ? 0 : Math.max(0, index - 1))}
                                disabled={selectedChapterAudioIndex === 0}
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-bit-accent/30 text-bit-accent transition-all hover:bg-bit-accent hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                                aria-label="Previous audio chapter"
                              >
                                <ChevronLeft size={15} />
                              </button>
                              <div className="min-w-0 flex-1 text-center">
                                <p className="truncate text-sm font-semibold text-bit-text">{selectedChapterAudio.chapterName}</p>
                                <p className="mt-1 text-[9px] font-mono font-bold uppercase tracking-widest text-bit-muted">
                                  {selectedChapterAudio.unit || `Chapter ${selectedChapterAudio.chapter}`}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => setSelectedChapterAudioIndex(null)}
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-bit-border/70 text-bit-muted transition-all hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-300"
                                aria-label="Close audio player"
                              >
                                <X size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setSelectedChapterAudioIndex((index) => index === null ? 0 : Math.min(chapterAudio.length - 1, index + 1))}
                                disabled={selectedChapterAudioIndex === chapterAudio.length - 1}
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-bit-accent/30 text-bit-accent transition-all hover:bg-bit-accent hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                                aria-label="Next audio chapter"
                              >
                                <ChevronRight size={15} />
                              </button>
                            </div>
                            <audio key={selectedChapterAudio.url} controls autoPlay preload="metadata" src={selectedChapterAudio.url} className="h-9 w-full" />
                          </div>
                        )}

                        <div className="space-y-2">
                          {chapterAudio.map((audio, index) => (
                          <button
                            key={`${audio.chapter}-${audio.url}`}
                            type="button"
                            onClick={() => setSelectedChapterAudioIndex(index)}
                            className={`group flex w-full items-center gap-3 rounded-lg border p-3 text-left transition-all ${selectedChapterAudioIndex === index ? 'border-bit-accent bg-bit-accent text-white shadow-sm shadow-bit-accent/20' : 'border-bit-border bg-bit-bg/40 hover:border-bit-accent/40 hover:text-bit-text'}`}
                          >
                            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-all ${selectedChapterAudioIndex === index ? 'bg-white/15 text-white' : 'bg-bit-accent/10 text-bit-accent group-hover:bg-bit-accent group-hover:text-white'}`}>
                              <Play size={14} className={selectedChapterAudioIndex === index ? 'fill-current' : ''} />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-semibold">{audio.chapterName}</span>
                              <span className={`mt-1 block text-[9px] font-mono font-bold uppercase tracking-widest ${selectedChapterAudioIndex === index ? 'text-white/70' : 'text-bit-muted'}`}>
                                {audio.unit || `Chapter ${audio.chapter}`}
                              </span>
                            </span>
                          </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {chapterAudioExpanded && !chapterAudioLoading && chapterAudioRequested && chapterAudio.length === 0 && (
                      <p className="mt-3 rounded-lg border border-dashed border-bit-border bg-bit-bg/25 px-3 py-5 text-center text-sm leading-6 text-bit-muted">
                        No chapter audio is available for this subject yet.
                      </p>
                    )}
                  </section>
                )}

                {isPdfReader && (
                <section className="rounded-xl border border-bit-border bg-bit-panel/25 p-4">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-bit-accent">
                      <BookOpen size={16} />
                      <p className="text-[10px] font-mono font-bold uppercase tracking-[0.22em]">PDF outline</p>
                    </div>
                    {pdfTableOfContents.pageCount > 0 && (
                      <span className="text-[10px] font-mono font-bold text-bit-muted tabular-nums">
                        {pdfTableOfContents.pageCount} pages
                      </span>
                    )}
                  </div>

                  {pdfTableOfContents.status === 'loading' && (
                    <div className="space-y-2">
                      {[1, 2, 3, 4].map((item) => (
                        <div key={item} className="h-11 animate-shimmer rounded-lg border border-bit-border/40 bg-bit-bg/30" />
                      ))}
                    </div>
                  )}

                  {pdfTableOfContents.status === 'ready' && (
                    <div className="space-y-1.5">
                      {pdfTableOfContents.items.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => triggerPdfStudyAction('go-to-page', item.page)}
                          className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left transition-all ${pdfStudySnapshot?.currentPage === item.page ? 'border-bit-accent bg-bit-accent text-white shadow-sm shadow-bit-accent/20' : 'border-bit-border bg-bit-bg/40 text-bit-muted hover:border-bit-accent/40 hover:text-bit-text'}`}
                          style={{ paddingLeft: `${12 + Math.min(item.level, 4) * 14}px` }}
                        >
                          <span className="line-clamp-2 min-w-0 text-sm font-semibold leading-5">{item.title}</span>
                          <span className={`shrink-0 rounded-full border px-2 py-1 text-[10px] font-mono font-bold tabular-nums ${pdfStudySnapshot?.currentPage === item.page ? 'border-white/30 text-white/80' : 'border-bit-border text-bit-accent'}`}>
                            {item.page}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {(pdfTableOfContents.status === 'idle' || pdfTableOfContents.status === 'empty' || pdfTableOfContents.status === 'error') && (
                    <div className="space-y-3">
                      <p className="rounded-lg border border-dashed border-bit-border bg-bit-bg/25 px-3 py-5 text-center text-sm leading-6 text-bit-muted">
                        {pdfTableOfContents.status === 'error' ? 'This PDF outline could not be loaded.' : 'This PDF does not include an embedded outline.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => setPdfTableOfContentsRequestId((requestId) => requestId + 1)}
                        className="inline-flex h-10 w-full items-center justify-center rounded-lg border border-bit-border bg-bit-bg/40 px-3 text-sm font-semibold text-bit-muted transition-all hover:border-bit-accent/40 hover:text-bit-accent"
                      >
                        Refresh outline
                      </button>
                    </div>
                  )}
                </section>
                )}
              </>
            ) : sidebarTab === 'saved' ? (
              <>
                {isPdfReader ? (
                  <section className="rounded-xl border border-bit-border bg-bit-panel/25 p-4">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-bit-accent">
                        <BookmarkCheck size={16} />
                        <p className="text-[10px] font-mono font-bold uppercase tracking-[0.22em]">Bookmarks</p>
                      </div>
                      {pdfStudySnapshot && (
                        <span className="text-[10px] font-mono font-bold text-bit-muted tabular-nums">
                          {pdfStudySnapshot.bookmarkCount}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => triggerPdfStudyAction('toggle-bookmark')}
                      className={`inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg border px-3 text-sm font-semibold transition-all ${pdfStudySnapshot?.currentPageBookmarked || pdfStudySnapshot?.currentPageHighlighted ? 'border-bit-accent bg-bit-accent text-white' : 'border-bit-border bg-bit-bg/40 text-bit-muted hover:border-bit-accent/40 hover:text-bit-accent'}`}
                    >
                      {pdfStudySnapshot?.currentPageBookmarked || pdfStudySnapshot?.currentPageHighlighted ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}
                      {pdfStudySnapshot?.currentPageBookmarked || pdfStudySnapshot?.currentPageHighlighted ? 'Saved current page' : 'Save current page'}
                    </button>

                    <div className="mt-4 grid grid-cols-4 gap-2">
                      {pdfStudySnapshot?.bookmarkedPages.length ? pdfStudySnapshot.bookmarkedPages.map((page) => (
                        <button
                          key={page}
                          type="button"
                          onClick={() => triggerPdfStudyAction('go-to-page', page)}
                          className={`inline-flex h-10 min-w-0 items-center justify-center rounded-full border px-2 text-xs font-mono font-bold tabular-nums transition-all ${pdfStudySnapshot.currentPage === page ? 'border-bit-accent bg-bit-accent text-white shadow-sm shadow-bit-accent/25' : 'border-bit-border bg-bit-bg/45 text-bit-accent hover:border-bit-accent/50 hover:bg-bit-accent/10'}`}
                          aria-label={`Go to bookmarked page ${page}`}
                          title={`Page ${page}`}
                        >
                          {page}
                        </button>
                      )) : (
                        <p className="col-span-4 rounded-lg border border-dashed border-bit-border bg-bit-bg/25 px-3 py-6 text-center text-sm leading-6 text-bit-muted">
                          Save pages while reading and they will appear here.
                        </p>
                      )}
                    </div>
                  </section>
                ) : canUseReaderSpeech ? (
                  <section className="rounded-xl border border-bit-border bg-bit-panel/25 p-4">
                    <div className="mb-3 flex items-center gap-2 text-bit-accent">
                      <Headphones size={16} />
                      <p className="text-[10px] font-mono font-bold uppercase tracking-[0.22em]">Read aloud</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={speechStatus !== 'idle' ? stopSpeech : startSpeech}
                        disabled={speechSegments.length === 0}
                        className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-bit-accent/25 bg-bit-accent/10 text-[10px] font-mono font-bold uppercase tracking-widest text-bit-accent transition-all hover:bg-bit-accent hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Headphones size={14} />
                        {speechStatus !== 'idle' ? 'Stop' : 'Play'}
                      </button>
                    </div>
                    <p className="mt-3 text-xs leading-6 text-bit-muted">
                      Voice, speed, and pitch options are in the Look tab.
                    </p>
                  </section>
                ) : null}

                {isPdfReader && (
                  <section className="rounded-xl border border-bit-border bg-bit-panel/25 p-4">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-bit-accent">
                        <Highlighter size={16} />
                        <p className="text-[10px] font-mono font-bold uppercase tracking-[0.22em]">Highlights</p>
                      </div>
                      <span className="text-[10px] font-mono font-bold text-bit-muted tabular-nums">
                        {pdfStudySnapshot?.highlightCount ?? 0}
                      </span>
                    </div>
                    <p className="mb-4 rounded-lg border border-bit-border bg-bit-bg/35 px-3 py-3 text-xs leading-5 text-bit-muted">
                      Enable the bottom highlighter button, then select PDF text to highlight, read, recolor, or erase from the popover.
                    </p>
                    <div className="space-y-3">
                      {groupedTextHighlights.length ? groupedTextHighlights.map(({ page, highlights }) => {
                        const isExpanded = Boolean(expandedHighlightPages[page]);

                        return (
                          <div
                            key={page}
                            className={`rounded-xl border bg-bit-bg/45 transition-all ${isExpanded ? 'border-yellow-300/35 p-3' : 'border-bit-border p-2.5 hover:border-yellow-300/30 hover:bg-bit-panel/20'}`}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <button
                                type="button"
                                onClick={() => triggerPdfStudyAction('go-to-page', page)}
                                className={`inline-flex h-9 min-w-9 shrink-0 items-center justify-center rounded-full border px-2 text-xs font-mono font-bold tabular-nums transition-all ${pdfStudySnapshot?.currentPage === page ? 'border-yellow-300 bg-yellow-300 text-zinc-950' : 'border-yellow-300/40 bg-yellow-300/10 text-yellow-200 hover:bg-yellow-300 hover:text-zinc-950'}`}
                                aria-label={`Go to page ${page}`}
                                title={`Go to page ${page}`}
                              >
                                {page}
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleHighlightPage(page)}
                                className="min-w-0 flex-1 text-left"
                                aria-expanded={isExpanded}
                              >
                                <p className="text-xs font-semibold text-bit-text">Page highlights</p>
                                <p className="text-[10px] font-mono font-bold uppercase tracking-widest text-bit-muted">
                                  {highlights.length} saved
                                </p>
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleHighlightPage(page)}
                                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-yellow-300/25 bg-yellow-300/10 px-2.5 text-[10px] font-mono font-bold text-yellow-200 transition-all hover:border-yellow-300/50 hover:bg-yellow-300/15"
                                aria-label={`${isExpanded ? 'Collapse' : 'Expand'} highlights for page ${page}`}
                                aria-expanded={isExpanded}
                              >
                                <span className="tabular-nums">{highlights.length}</span>
                                <ChevronRight size={13} className={`transition-transform ${isExpanded ? 'rotate-90' : ''}`} />
                              </button>
                            </div>

                            {isExpanded && (
                              <>
                                <div className="mt-2.5 space-y-2">
                                  {highlights.map((highlight) => (
                                    <div
                                      key={highlight.id}
                                      className="group/highlight flex items-start gap-2 rounded-lg border border-bit-border/70 bg-bit-bg/40 p-2 transition-colors hover:border-yellow-300/25"
                                    >
                                <button
                                  type="button"
                                  onClick={() => triggerPdfStudyAction('go-to-page', highlight.page)}
                                  className="min-w-0 flex-1 text-left"
                                >
                                  <span
                                    className="mb-1 block h-1 w-10 rounded-full"
                                    style={{
                                      backgroundColor: PDF_HIGHLIGHT_COLOR_PRESETS.find((preset) => preset.id === highlight.color)?.swatch || PDF_HIGHLIGHT_COLOR_PRESETS[0].swatch,
                                    }}
                                  />
                                  <span className="line-clamp-3 text-xs leading-5 text-bit-text/88">
                                    {highlight.text}
                                  </span>
                                </button>
                                      <button
                                        type="button"
                                        onClick={(event) => {
                                          event.stopPropagation();
                                          triggerPdfStudyAction('remove-text-highlight', undefined, highlight.id);
                                        }}
                                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-transparent text-bit-muted opacity-80 transition-all hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-200 group-hover/highlight:opacity-100"
                                        aria-label="Remove highlight"
                                        title="Remove highlight"
                                      >
                                        <Trash2 size={14} />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              </>
                            )}
                          </div>
                        );
                      }) : (
                        <p className="rounded-lg border border-dashed border-bit-border bg-bit-bg/25 px-3 py-6 text-center text-sm leading-6 text-bit-muted">
                          No text highlights yet.
                        </p>
                      )}
                    </div>
                  </section>
                )}
              </>
            ) : (
              <>
                {isPdfReader && (
                  <section className="rounded-xl border border-bit-border bg-bit-panel/25 p-4">
                    <div className="mb-3 flex items-center gap-2 text-bit-accent">
                      <Palette size={16} />
                      <p className="text-[10px] font-mono font-bold uppercase tracking-[0.22em]">Background</p>
                    </div>
                    <div className="grid grid-cols-1 gap-2">
                      {PDF_BACKGROUND_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setPdfBackgroundPreset(preset.id)}
                          className={`flex items-center gap-3 rounded-lg border p-2 text-left transition-all ${pdfBackgroundPreset === preset.id ? 'border-bit-accent bg-bit-accent/10 ring-2 ring-bit-accent/25' : 'border-bit-border bg-bit-bg/40 hover:border-bit-accent/50'}`}
                          aria-label={`Use ${preset.label} PDF background`}
                        >
                          <span
                            className="h-8 w-11 shrink-0 rounded-md border border-white/20 shadow-inner"
                            style={{ background: preset.swatch }}
                          />
                          <span className="text-sm font-semibold text-bit-text">{preset.label}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {isExternalTextReader && (
                  <section className="rounded-xl border border-bit-border bg-bit-panel/25 p-4">
                    <div className="mb-3 flex items-center gap-2 text-bit-accent">
                      <Palette size={16} />
                      <p className="text-[10px] font-mono font-bold uppercase tracking-[0.22em]">Background</p>
                    </div>
                    <div className="grid grid-cols-5 gap-2">
                      {EXTERNAL_READER_BACKGROUND_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            externalBackgroundTouchedRef.current = true;
                            setExternalBackgroundId(preset.id);
                          }}
                          className={`flex h-11 items-center justify-center rounded-lg border transition-all ${externalBackgroundId === preset.id ? 'border-bit-accent bg-bit-accent/10 ring-2 ring-bit-accent/25' : 'border-bit-border bg-bit-bg/40 hover:border-bit-accent/50'}`}
                          aria-label={`Use ${preset.label} article background`}
                          title={preset.label}
                        >
                          <span
                            className="h-6 w-7 shrink-0 rounded-md border border-white/25 shadow-inner"
                            style={{ background: preset.swatch }}
                          />
                        </button>
                      ))}
                    </div>
                    <p className="mt-3 text-xs leading-5 text-bit-muted">
                      Current: {externalBackgroundPreset.label}
                    </p>
                  </section>
                )}

                {isPdfReader && (
                  <section className="rounded-xl border border-bit-border bg-bit-panel/25 p-4">
                    <div className="mb-3 flex items-center gap-2 text-bit-accent">
                      <Highlighter size={16} />
                      <p className="text-[10px] font-mono font-bold uppercase tracking-[0.22em]">Highlight color</p>
                    </div>
                    <div className="grid grid-cols-5 gap-2">
                      {PDF_HIGHLIGHT_COLOR_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setPdfHighlightColor(preset.id)}
                          className={`flex h-11 items-center justify-center rounded-full border transition-all ${pdfHighlightColor === preset.id ? 'border-bit-accent bg-bit-accent/10 ring-2 ring-bit-accent/25' : 'border-bit-border bg-bit-bg/40 hover:border-bit-accent/50'}`}
                          aria-label={`Use ${preset.label} highlight color`}
                          title={preset.label}
                        >
                          <span
                            className="h-6 w-6 rounded-full border border-white/40 shadow-inner"
                            style={{ backgroundColor: preset.swatch }}
                          />
                        </button>
                      ))}
                    </div>
                    <p className="mt-3 text-xs leading-5 text-bit-muted">
                      New text highlights will use this color.
                    </p>
                  </section>
                )}

                {isPdfReader && (
                  <section className="rounded-xl border border-bit-border bg-bit-panel/25 p-4">
                    <div className="mb-3 flex items-center gap-2 text-bit-accent">
                      <Headphones size={16} />
                      <p className="text-[10px] font-mono font-bold uppercase tracking-[0.22em]">Speech highlight</p>
                    </div>
                    <div className="grid grid-cols-2 gap-2 rounded-lg border border-bit-border bg-bit-bg/40 p-1">
                      {[
                        { id: 'paragraph' as const, label: 'Paragraph' },
                        { id: 'word' as const, label: 'Word' },
                      ].map((mode) => (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => setSpeechHighlightMode(mode.id)}
                          className={`h-9 rounded-md text-[10px] font-mono font-bold uppercase tracking-widest transition-all ${speechHighlightMode === mode.id ? 'bg-bit-accent text-white shadow-sm shadow-bit-accent/25' : 'text-bit-muted hover:bg-bit-panel hover:text-bit-text'}`}
                          aria-pressed={speechHighlightMode === mode.id}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>
                    <div className="mt-3">
                      <span className="mb-2 block text-[10px] font-mono font-bold uppercase tracking-[0.18em] text-bit-muted">
                        Reading order
                      </span>
                      <div className="grid grid-cols-2 gap-2 rounded-lg border border-bit-border bg-bit-bg/40 p-1">
                        {[
                          { id: 'page' as const, label: 'Top down' },
                          { id: 'source' as const, label: 'Original' },
                        ].map((mode) => (
                          <button
                            key={mode.id}
                            type="button"
                            onClick={() => setPdfSpeechReadingOrder(mode.id)}
                            className={`h-9 rounded-md text-[10px] font-mono font-bold uppercase tracking-widest transition-all ${pdfSpeechReadingOrder === mode.id ? 'bg-bit-accent text-white shadow-sm shadow-bit-accent/25' : 'text-bit-muted hover:bg-bit-panel hover:text-bit-text'}`}
                            aria-pressed={pdfSpeechReadingOrder === mode.id}
                          >
                            {mode.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </section>
                )}

                {isExternalTextReader && (
                  <section className="rounded-xl border border-bit-border bg-bit-panel/25 p-4">
                    <div className="mb-3 flex items-center gap-2 text-bit-accent">
                      <Highlighter size={16} />
                      <p className="text-[10px] font-mono font-bold uppercase tracking-[0.22em]">Highlighter</p>
                    </div>
                    <div className="flex items-center gap-3 rounded-lg border border-bit-border bg-bit-bg/40 p-2">
                      <span
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/20 text-zinc-950 shadow-inner"
                        style={{ backgroundColor: externalHighlightColor.bg, color: externalHighlightColor.fg }}
                      >
                        <Highlighter size={18} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-bit-text">{externalHighlightColor.label}</p>
                        <p className="text-xs text-bit-muted">Used by selection popovers in PDF, XML, and text readers.</p>
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-4 gap-2">
                      {EXTERNAL_HIGHLIGHT_COLOR_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setExternalHighlightColorId(preset.id)}
                          className={`flex h-11 items-center justify-center rounded-lg border transition-all ${externalHighlightColorId === preset.id ? 'border-bit-accent bg-bit-accent/10 ring-2 ring-bit-accent/25' : 'border-bit-border bg-bit-bg/40 hover:border-bit-accent/50'}`}
                          aria-label={`Use ${preset.label} highlight color`}
                          title={preset.label}
                        >
                          <span
                            className="h-6 w-6 rounded-full border border-white/40 shadow-inner"
                            style={{ backgroundColor: preset.bg }}
                          />
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {canUseReaderSpeech && (
                  <section className="rounded-xl border border-bit-border bg-bit-panel/25 p-4">
                    <div className="mb-3 flex items-center gap-2 text-bit-accent">
                      <Headphones size={16} />
                      <p className="text-[10px] font-mono font-bold uppercase tracking-[0.22em]">Read aloud</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={speechStatus !== 'idle' ? stopSpeech : startSpeech}
                        disabled={speechSegments.length === 0}
                        className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-bit-accent/25 bg-bit-accent/10 text-[10px] font-mono font-bold uppercase tracking-widest text-bit-accent transition-all hover:bg-bit-accent hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Headphones size={14} />
                        {speechStatus !== 'idle' ? 'Stop' : 'Play'}
                      </button>
                    </div>

                    <div className="mt-4 space-y-4">
                      <div>
                        <span className="mb-2 block text-[10px] font-mono font-bold uppercase tracking-[0.18em] text-bit-muted">
                          Highlight
                        </span>
                        <div className="grid grid-cols-2 gap-2 rounded-lg border border-bit-border bg-bit-bg/40 p-1">
                          {[
                            { id: 'paragraph' as const, label: 'Paragraph' },
                            { id: 'word' as const, label: 'Word' },
                          ].map((mode) => (
                            <button
                              key={mode.id}
                              type="button"
                              onClick={() => setSpeechHighlightMode(mode.id)}
                              className={`h-9 rounded-md text-[10px] font-mono font-bold uppercase tracking-widest transition-all ${speechHighlightMode === mode.id ? 'bg-bit-accent text-white shadow-sm shadow-bit-accent/25' : 'text-bit-muted hover:bg-bit-panel hover:text-bit-text'}`}
                              aria-pressed={speechHighlightMode === mode.id}
                            >
                              {mode.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <AppSelect
                        label="Voice"
                        value={selectedSpeechVoiceURI}
                        onChange={setSelectedSpeechVoiceURI}
                        options={[
                          { value: '', label: 'Default voice' },
                          ...speechVoices.map((voice) => ({
                            value: voice.voiceURI,
                            label: `${getSpeechVoiceDisplayName(voice)}${voice.lang ? ` (${voice.lang})` : ''}`,
                          })),
                        ]}
                        className="w-full"
                        selectClassName="bg-bit-bg/40 max-w-[12rem]"
                        ariaLabel="Select read aloud voice"
                      />

                      <label className="block">
                        <span className="flex items-center justify-between text-[10px] font-mono font-bold uppercase tracking-[0.18em] text-bit-muted">
                          Speed
                          <span className="text-bit-accent">{speechRate.toFixed(1)}x</span>
                        </span>
                        <input
                          type="range"
                          min="0.5"
                          max="2.5"
                          step="0.1"
                          value={speechRate}
                          onInput={(event) => handleSpeechRateChange(Number(event.currentTarget.value))}
                          onChange={(event) => handleSpeechRateChange(Number(event.currentTarget.value))}
                          className="mt-2 w-full accent-bit-accent"
                        />
                      </label>

                      <label className="block">
                        <span className="flex items-center justify-between text-[10px] font-mono font-bold uppercase tracking-[0.18em] text-bit-muted">
                          Pitch
                          <span className="text-bit-accent">{speechPitch.toFixed(1)}</span>
                        </span>
                        <input
                          type="range"
                          min="0.7"
                          max="1.4"
                          step="0.1"
                          value={speechPitch}
                          onChange={(event) => setSpeechPitch(Number(event.target.value))}
                          className="mt-2 w-full accent-bit-accent"
                        />
                      </label>
                    </div>
                  </section>
                )}

                {!isExternal && (
                  <section className="rounded-xl border border-bit-border bg-bit-panel/25 p-4">
                    <div className="mb-3 flex items-center gap-2 text-bit-accent">
                      <Type size={16} />
                      <p className="text-[10px] font-mono font-bold uppercase tracking-[0.22em]">Text size</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setFontSize(Math.max(12, fontSize - 2))}
                        className="h-10 flex-1 rounded-lg border border-bit-border bg-bit-bg/40 text-sm font-bold text-bit-muted hover:border-bit-accent/40 hover:text-bit-accent"
                      >
                        A-
                      </button>
                      <span className="min-w-14 text-center text-[10px] font-mono font-bold text-bit-accent">{fontSize}px</span>
                      <button
                        type="button"
                        onClick={() => setFontSize(Math.min(32, fontSize + 2))}
                        className="h-10 flex-1 rounded-lg border border-bit-border bg-bit-bg/40 text-sm font-bold text-bit-muted hover:border-bit-accent/40 hover:text-bit-accent"
                      >
                        A+
                      </button>
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
        </aside>
      )}

      {/* Main Content Area - Optimized Strip Layout */}
      {searchOpen && (
        <div
          ref={searchPanelRef}
          className="fixed left-1/2 top-[4.25rem] z-[10005] w-[min(36rem,calc(100%-2rem))] -translate-x-1/2 animate-fade-in sm:top-[4.75rem]"
        >
          <div className="flex items-center gap-2 rounded-xl border border-bit-border bg-bit-panel/95 px-3 py-2 shadow-2xl shadow-black/20 backdrop-blur-xl">
            <Search size={15} className="shrink-0 text-bit-accent" />
            <input
              ref={searchInputRef}
              value={searchQuery}
              onChange={(event) => {
                setSearchQuery(event.target.value);
                setSearchResultsCollapsed(false);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  rememberSearch(searchQuery);
                  navigateSearch(event.shiftKey ? 'prev' : 'next');
                }
                if (event.key === 'Escape') {
                  closeSearch();
                }
              }}
              placeholder="Find in this book…"
              aria-label="Find in this book"
              onFocus={() => setSearchResultsCollapsed(false)}
              className="min-w-0 flex-1 bg-transparent text-sm text-bit-text outline-none placeholder:text-bit-muted"
            />
            {searchLoading && searchQuery.trim() ? (
              <Loader2 size={13} className="shrink-0 animate-spin text-bit-accent" />
            ) : (
              <span className="shrink-0 text-[10px] font-mono font-bold text-bit-muted tabular-nums">
                {searchMatchTotal > 0 ? `${searchActiveIndex + 1}/${searchMatchTotal}` : '0/0'}
              </span>
            )}
            <button
              type="button"
              onClick={() => setSearchCaseSensitive((value) => !value)}
              className={`shrink-0 rounded-md px-2 py-1 text-[10px] font-mono font-bold uppercase tracking-wider transition-all ${searchCaseSensitive ? 'bg-bit-accent text-white' : 'text-bit-muted hover:bg-bit-panel hover:text-bit-text'}`}
              title={searchCaseSensitive ? 'Case sensitive (Aa)' : 'Case insensitive (Aa)'}
              aria-pressed={searchCaseSensitive}
              aria-label="Toggle case sensitivity"
            >
              Aa
            </button>
            <button
              type="button"
              onClick={() => setSearchWholeWord((value) => !value)}
              className={`shrink-0 rounded-md px-2 py-1 text-[10px] font-mono font-bold uppercase tracking-wider transition-all ${searchWholeWord ? 'bg-bit-accent text-white' : 'text-bit-muted hover:bg-bit-panel hover:text-bit-text'}`}
              title={searchWholeWord ? 'Whole words only' : 'Match anywhere'}
              aria-pressed={searchWholeWord}
              aria-label="Toggle whole word matching"
            >
              Ww
            </button>
            {isPdfReader && (
              <button
                type="button"
                onClick={() => setSearchPageOnly((value) => !value)}
                className={`shrink-0 rounded-md px-2 py-1 text-[10px] font-mono font-bold uppercase tracking-wider transition-all ${searchPageOnly ? 'bg-bit-accent text-white' : 'text-bit-muted hover:bg-bit-panel hover:text-bit-text'}`}
                title={searchPageOnly ? 'This page only' : 'Search whole book'}
                aria-pressed={searchPageOnly}
                aria-label="Toggle current page only"
              >
                1pg
              </button>
            )}
            <button
              type="button"
              onClick={() => navigateSearch('prev')}
              disabled={searchMatchTotal === 0}
              className="shrink-0 rounded-md p-1.5 text-bit-muted transition-all hover:bg-bit-panel hover:text-bit-text disabled:cursor-not-allowed disabled:opacity-35"
              title="Previous match"
              aria-label="Previous match"
            >
              <ChevronUp size={16} />
            </button>
            <button
              type="button"
              onClick={() => navigateSearch('next')}
              disabled={searchMatchTotal === 0}
              className="shrink-0 rounded-md p-1.5 text-bit-muted transition-all hover:bg-bit-panel hover:text-bit-text disabled:cursor-not-allowed disabled:opacity-35"
              title="Next match"
              aria-label="Next match"
            >
              <ChevronDown size={16} />
            </button>
            <button
              type="button"
              onClick={closeSearch}
              className="shrink-0 rounded-md p-1.5 text-bit-muted transition-all hover:bg-bit-panel hover:text-bit-text"
              title="Close find"
              aria-label="Close find"
            >
              <X size={16} />
            </button>
          </div>

          {!searchResultsCollapsed && searchQuery.trim() ? (
            <div className="mt-1.5 max-h-[min(18rem,45vh)] overflow-y-auto rounded-xl border border-bit-border bg-bit-panel/95 shadow-2xl shadow-black/20 backdrop-blur-xl scrollbar-thin">
              {searchLoading ? (
                <div className="flex items-center gap-2 px-4 py-3 text-xs text-bit-muted">
                  <Loader2 size={13} className="animate-spin text-bit-accent" />
                  Searching…
                </div>
              ) : searchMatchTotal === 0 ? (
                <div className="px-4 py-3 text-xs text-bit-muted">
                  No matches for <span className="font-mono text-bit-text">&ldquo;{searchQuery}&rdquo;</span>
                </div>
              ) : (
                <ul className="py-1" role="listbox" aria-label="Search results">
                  {searchResults.map((result, index) => (
                    <li key={`${result.page ?? 'text'}-${index}`}>
                      <button
                        type="button"
                        onClick={() => jumpToSearchResult(index)}
                        className={`flex w-full items-start gap-2 px-4 py-2 text-left text-xs transition-colors ${index === searchActiveIndex ? 'bg-bit-accent/10' : 'hover:bg-bit-panel'}`}
                      >
                        {isPdfReader && typeof result.page === 'number' && (
                          <span className="mt-0.5 shrink-0 rounded border border-bit-border bg-bit-bg/50 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-bit-muted">
                            p. {result.page}
                          </span>
                        )}
                        <span className="min-w-0 flex-1 truncate text-bit-text">
                          {splitReaderSearchSnippet(result.snippet || '…', searchQuery, searchCaseSensitive, searchWholeWord).map((segment, segmentIndex) =>
                            segment.matched ? (
                              <mark
                                key={segmentIndex}
                                className="rounded-[2px] bg-[rgba(var(--bit-accent-rgb),0.28)] px-0.5 font-semibold text-bit-accent ring-1 ring-bit-accent/40"
                              >
                                {segment.text}
                              </mark>
                            ) : (
                              <span key={segmentIndex}>{segment.text}</span>
                            )
                          )}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : !searchResultsCollapsed && recentSearches.length > 0 ? (
            <div className="mt-1.5 rounded-xl border border-bit-border bg-bit-panel/95 px-3 py-2 shadow-2xl shadow-black/20 backdrop-blur-xl">
              <p className="mb-1 px-1 text-[9px] font-mono font-bold uppercase tracking-widest text-bit-muted">
                Recent searches
              </p>
              <div className="flex flex-wrap gap-1.5">
                {recentSearches.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => {
                      setSearchQuery(item);
                      setSearchResultsCollapsed(false);
                    }}
                    className="rounded-full border border-bit-border bg-bit-bg/40 px-2.5 py-1 text-[11px] text-bit-muted transition-all hover:border-bit-accent/50 hover:text-bit-text"
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}

      {readerSelectionBar && !isExternal && (
        <div
          className="fixed z-[10005] animate-fade-in pointer-events-none"
          style={{ left: readerSelectionBar.x, top: readerSelectionBar.y, transform: 'translate(-50%, calc(-100% - 14px))' }}
        >
          <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-bit-border bg-bit-panel/95 px-1.5 py-1.5 shadow-2xl shadow-black/25 backdrop-blur-xl">
            <button
              type="button"
              onClick={() => void copyReaderSelection(readerSelectionBar.text)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[10px] font-mono font-bold uppercase tracking-widest text-bit-muted transition-colors hover:bg-bit-panel hover:text-bit-text"
              title="Copy selected text"
              aria-label="Copy selected text"
            >
              {selectionBarCopied ? <Check size={12} className="text-bit-accent" /> : <Copy size={12} />}
              {selectionBarCopied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              onClick={() => lookupSelectedWord(readerSelectionBar.text)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-bit-accent px-3 text-[10px] font-mono font-bold uppercase tracking-widest text-white shadow-sm shadow-bit-accent/20 transition-all hover:brightness-110"
              title="Look up the selected word"
              aria-label="Look up the selected word"
            >
              <BookOpenText size={12} />
              Define
            </button>
          </div>
        </div>
      )}

      {lookupPanel && (
        <div className="fixed left-1/2 top-[4.25rem] z-[10005] w-[min(38rem,calc(100%-2rem))] -translate-x-1/2 animate-fade-in sm:top-[4.75rem]">
          <div className="overflow-hidden rounded-xl border border-bit-border bg-bit-panel/95 shadow-2xl shadow-black/20 backdrop-blur-xl">
            <div className="flex items-center justify-between gap-3 border-b border-bit-border/70 px-4 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <BookOpenText size={15} className="shrink-0 text-bit-accent" />
                <span className="shrink-0 text-[10px] font-mono font-bold uppercase tracking-widest text-bit-accent">Word lookup</span>
                <span className="min-w-0 truncate font-serif text-lg font-semibold text-bit-text">&ldquo;{lookupPanel.word}&rdquo;</span>
              </div>
              <button
                type="button"
                onClick={closeLookupPanel}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-bit-muted transition-colors hover:bg-bit-panel hover:text-bit-text"
                aria-label="Close word lookup"
                title="Close word lookup"
              >
                <X size={15} />
              </button>
            </div>
            <div className="max-h-[min(22rem,55vh)] overflow-y-auto p-4 scrollbar-thin">
              {lookupPanel.error ? (
                <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-bit-border bg-bit-bg/25 px-3 py-5 text-center">
                  <p className="text-sm leading-6 text-bit-muted">{lookupPanel.error}</p>
                  <button
                    type="button"
                    onClick={() => lookupSelectedWord(lookupPanel.word)}
                    className="inline-flex h-9 items-center gap-2 rounded-md border border-bit-border bg-bit-panel/60 px-3 text-xs font-semibold text-bit-text transition-colors hover:border-bit-accent/40 hover:text-bit-accent"
                  >
                    <RotateCw size={13} />
                    Retry lookup
                  </button>
                </div>
              ) : lookupPanel.loading ? (
                <div className="flex min-h-24 items-center justify-center gap-3 text-sm text-bit-muted">
                  <Loader2 size={18} className="animate-spin text-bit-accent" />
                  Looking up definition...
                </div>
              ) : lookupPanel.entries.length === 0 ? (
                <p className="rounded-lg border border-dashed border-bit-border bg-bit-bg/25 px-3 py-5 text-center text-sm leading-6 text-bit-muted">
                  No definition found for &ldquo;{lookupPanel.word}&rdquo;.
                </p>
              ) : (
                <div className="space-y-4">
                  {lookupPanel.entries.map((entry, entryIndex) => (
                    <article key={`${entry.word}-${entryIndex}`} className="rounded-xl border border-bit-border bg-bit-panel/35 p-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-xl font-bold text-bit-text">{entry.word}</h3>
                        {entry.audio && (
                          <button
                            type="button"
                            onClick={() => playLookupAudio(entry.audio as string)}
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-bit-border bg-bit-bg/35 text-bit-muted transition-colors hover:border-bit-accent/35 hover:text-bit-accent"
                            aria-label={`Play pronunciation for ${entry.word}`}
                            title="Play pronunciation"
                          >
                            <Volume2 size={14} />
                          </button>
                        )}
                        {entry.phonetic && <p className="text-sm text-bit-muted">{entry.phonetic}</p>}
                      </div>
                      <div className="mt-3 space-y-3">
                        {entry.meanings.slice(0, 3).map((meaning, meaningIndex) => (
                          <section key={`${meaning.partOfSpeech}-${meaningIndex}`} className="border-t border-bit-border/70 pt-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-md bg-bit-accent/10 px-2 py-0.5 text-[10px] font-mono font-bold uppercase tracking-[0.16em] text-bit-accent">
                                {meaning.partOfSpeech}
                              </span>
                              {meaning.etymology && (
                                <span className="text-xs text-bit-muted">Origin: {meaning.etymology}</span>
                              )}
                            </div>
                            <ol className="mt-2.5 space-y-2.5">
                              {meaning.definitions.slice(0, 4).map((definition, definitionIndex) => (
                                <li key={`${definition.definition}-${definitionIndex}`} className="flex items-start gap-2.5 text-sm leading-7 text-bit-muted">
                                  <span className="mt-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-bit-accent/25 bg-bit-accent/10 font-mono text-[10px] font-bold text-bit-accent tabular-nums">
                                    {definitionIndex + 1}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <p className="text-bit-text">{definition.definition}</p>
                                    {definition.example && (
                                      <p className="mt-1 border-l-2 border-bit-accent/30 pl-2.5 text-xs italic leading-6 text-bit-muted">&ldquo;{definition.example}&rdquo;</p>
                                    )}
                                  </div>
                                </li>
                              ))}
                            </ol>
                          </section>
                        ))}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <main className="flex-1 overflow-y-auto relative scrollbar-hide bg-bit-bg flex flex-col items-center">
        {isPdfReader && pdfChapters.length > 1 && (
          <div className="flex w-full items-center gap-2 overflow-x-auto border-b border-bit-border bg-bit-bg px-3 py-2 md:hidden">
            {pdfChapters.map((entry, index) => (
              <button
                key={`${entry.pdfUrl}-${index}`}
                type="button"
                onClick={() => setSelectedPdfChapterIndex(index)}
                className={`h-9 shrink-0 rounded-full border px-3 text-[10px] font-mono font-bold uppercase tracking-widest transition-all ${selectedPdfChapterIndex === index ? 'border-bit-accent bg-bit-accent text-white' : 'border-bit-border bg-bit-panel/30 text-bit-muted hover:border-bit-accent/40 hover:text-bit-text'}`}
              >
                {entry.title}
              </button>
            ))}
          </div>
        )}
        {readableResources.length > 1 && !activePdfChapter && (
          <div className="flex w-full items-center gap-2 overflow-x-auto border-b border-bit-border bg-bit-bg px-3 py-2 md:hidden">
            {readableResources.map((entry, index) => (
              <button
                key={`${entry.url}-${index}`}
                type="button"
                onClick={() => setSelectedResourceUrl(entry.url)}
                title={[entry.label, entry.provider, entry.format].filter(Boolean).join(' - ')}
                className={`h-9 shrink-0 rounded-full border px-3 text-[10px] font-mono font-bold uppercase tracking-widest transition-all ${(readerResource?.url || readableResources[0]?.url) === entry.url ? 'border-bit-accent bg-bit-accent text-white' : 'border-bit-border bg-bit-panel/30 text-bit-muted hover:border-bit-accent/40 hover:text-bit-text'}`}
              >
                {getReadableResourceLabel(entry)}
              </button>
            ))}
          </div>
        )}
        {isExternal && isPdfReader && !isDownloadOnly ? (
          <React.Suspense fallback={<div className="flex h-full w-full items-center justify-center gap-3 text-bit-muted" role="status"><Loader2 size={24} className="animate-spin text-bit-accent" /> Loading PDF reader…</div>}>
          <PDFFlipBook
            pdfUrl={readerUrl}
            title={book.title}
            backgroundPreset={pdfBackgroundPreset}
            highlightColor={pdfHighlightColor}
            speechHighlightMode={speechHighlightMode}
            speechReadingOrder={pdfSpeechReadingOrder}
            studyPanelOpen={pdfHighlightMode}
            tableOfContentsRequestId={pdfTableOfContentsRequestId}
            studyAction={pdfStudyAction}
            onStudyPanelOpenChange={setPdfHighlightMode}
            onHighlightColorChange={setPdfHighlightColor}
            onStudySnapshotChange={handlePdfStudySnapshotChange}
            onTableOfContentsChange={handlePdfTableOfContentsChange}
            onPreviousBoundary={selectedPdfChapterIndex > 0 ? goToPreviousPdfChapter : undefined}
            onNextBoundary={selectedPdfChapterIndex < pdfChapters.length - 1 ? goToNextPdfChapter : undefined}
            preferFullDocumentLoad={preferFullPdfDocumentLoad}
            searchRequest={isPdfReader ? { query: searchQuery, caseSensitive: searchCaseSensitive, wholeWord: searchWholeWord, pageOnly: searchPageOnly, activeIndex: searchActiveIndex, navRequest: searchNavRequest, version: searchRequestVersion } : undefined}
            onSearchResultsChange={handleSearchResultsChange}
            onLookupWord={lookupSelectedWord}
            controlsCompact={false}
          />
          </React.Suspense>
        ) : isExternal && canEmbedReaderUrl && !isDownloadOnly ? (
          <div className="w-full h-full bg-white relative shadow-2xl border-x border-bit-border overflow-hidden">
            {iframeLoading && (
              <div className="absolute inset-0 bg-bit-bg z-20 p-12 md:p-24 animate-fade-in flex flex-col gap-10">
                <div className="h-12 w-3/4 animate-shimmer bg-bit-panel/30 rounded-lg border border-bit-border/30" />
                <div className="flex-1 flex flex-col gap-6">
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(i => (
                    <div key={i} className="h-4 w-full animate-shimmer bg-bit-panel/20 rounded border border-bit-border/20" style={{ animationDelay: `${i * 100}ms` }} />
                  ))}
                  <div className="h-4 w-1/2 animate-shimmer bg-bit-panel/20 rounded border border-bit-border/20" style={{ animationDelay: '1100ms' }} />
                </div>
              </div>
            )}

            <iframe
              key={`reader-frame-${iframeLoadAttempt}`}
              ref={inlineReaderFrameRef}
              src={inlineReaderUrl}
              onLoad={handleInlineReaderLoad}
              className="w-full h-full border-none bg-white"
              title={book.title}
              sandbox={isPdfReader ? undefined : 'allow-scripts allow-same-origin allow-forms allow-popups allow-pointer-lock allow-modals'}
              loading="eager"
            ></iframe>

            {isImmersive && (
              <div className="absolute top-4 left-1/2 -translate-x-1/2 px-4 py-2 bg-bit-panel/90 backdrop-blur-md border border-bit-border rounded-full text-[10px] text-bit-accent font-mono z-10 uppercase tracking-widest shadow-2xl font-bold">
                ARCHIVAL_CONDUIT_ACTIVE
              </div>
            )}
          </div>
        ) : isExternal ? (
          <div className="flex min-h-full w-full items-center justify-center px-6 py-16">
            <div className="w-full max-w-xl rounded-xl border border-bit-border bg-bit-panel/35 p-8 text-center shadow-sm">
              <ExternalLink className="mx-auto mb-5 text-bit-accent" size={34} />
              <p className="text-[10px] font-mono font-bold uppercase tracking-[0.24em] text-bit-accent">External source</p>
              <h2 className="mt-3 text-2xl font-display font-bold text-bit-text">{book.title}</h2>
              <p className="mt-4 text-sm leading-7 text-bit-muted">
                {downloadOptions.length > 0
                  ? 'This material is available, but the selected format cannot be viewed inside BitLibrary. Download it to open with a compatible app.'
                  : 'This material is available, but the selected format cannot be embedded here. Open the best readable file or use another available format.'}
              </p>
              {downloadOptions.length > 0 && (
                <div className="mt-6 flex justify-center">
                  <DownloadSplitButton options={downloadOptions} />
                </div>
              )}
              {researchResources.length > 0 && (
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {researchResources
                    .filter((link) => ['html', 'pdf', 'text', 'xml', 'epub', 'package'].includes(link.format))
                    .slice(0, 8)
                    .map((link) => (
                      <a
                        key={`${link.format}-${link.url}`}
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-full border border-bit-border bg-bit-bg px-3 py-1.5 text-[10px] font-mono font-bold uppercase tracking-widest text-bit-muted transition-colors hover:border-bit-accent/50 hover:text-bit-accent"
                        title={link.label || link.provider}
                      >
                        {link.format}
                      </a>
                    ))}
                </div>
              )}
              <a
                href={readerUrl || sourcePageUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-7 inline-flex items-center justify-center gap-2 rounded-lg bg-bit-accent px-5 py-3 font-mono text-[10px] font-bold uppercase tracking-widest text-white shadow-lg shadow-bit-accent/20 transition-all hover:scale-105 active:scale-95"
              >
                Open Material
                <ExternalLink size={15} />
              </a>
              {sourcePageUrl && sourcePageUrl !== readerUrl && (
                <a
                  href={sourcePageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 inline-flex items-center justify-center gap-2 text-[10px] font-mono font-bold uppercase tracking-widest text-bit-muted transition-colors hover:text-bit-accent"
                >
                  Source page
                  <ExternalLink size={13} />
                </a>
              )}
            </div>
          </div>
        ) : (
          <div className="w-full max-w-[560px] min-h-full bg-bit-panel/5 px-10 md:px-16 py-24 md:py-40 animate-fade-in border-x border-bit-border shadow-sm relative z-10">
            {/* Visual Continuity Guides */}
            <div className="absolute inset-y-0 -left-[1px] w-[1px] bg-gradient-to-b from-transparent via-bit-accent/20 to-transparent"></div>
            <div className="absolute inset-y-0 -right-[1px] w-[1px] bg-gradient-to-b from-transparent via-bit-accent/20 to-transparent"></div>

            {loading && content.length === 0 && (
              <div className="flex flex-col items-center justify-center py-40 gap-6">
                <Loader2 className="animate-spin text-bit-accent" size={48} />
                <div className="text-center">
                  <p className="font-mono text-xs text-bit-accent/60 mb-2 uppercase tracking-[0.3em] font-bold">Sector Synchronization</p>
                  <p className="font-mono text-sm text-bit-accent uppercase tracking-widest animate-pulse font-bold">Establishing Neural Link...</p>
                </div>
              </div>
            )}

            <div
              ref={contentRef}
              style={{ fontSize: `${fontSize}px` }}
              className={`prose-bit max-w-none transition-all duration-300 font-serif ${isImmersive ? 'opacity-100' : 'opacity-90'}`}
            >
              {speechStatus !== 'idle' || activeSpeechSegmentIndex !== null ? (
                <div className="whitespace-pre-wrap leading-[1.9]">
                  {speechSegments.map((segment, index) => (
                    <span
                      key={`${segment}-${index}`}
                      ref={(node) => {
                        speechSegmentRefs.current[index] = node;
                      }}
                      className={`rounded-md px-1 transition-colors duration-200 ${activeSpeechSegmentIndex === index && speechHighlightMode === 'paragraph' ? 'bg-bit-accent/20 text-bit-text ring-1 ring-bit-accent/30' : 'text-bit-muted/90'}`}
                    >
                      {renderSpeechSegmentText(segment, activeSpeechSegmentIndex === index, activeSpeechWordRange, index, speechHighlightMode)}
                      {' '}
                    </span>
                  ))}
                </div>
              ) : (
                <ReactMarkdown>{content}</ReactMarkdown>
              )}
              {loading && content.length > 0 && <span className="inline-block w-2.5 h-5 bg-bit-accent animate-pulse ml-1 align-baseline"></span>}
            </div>

            {!loading && (
              <div className="mt-16 border-t border-bit-border pt-6">
                <div className="mb-8 flex flex-col gap-3 rounded-xl border border-bit-border bg-bit-bg/35 p-3 opacity-80 transition-opacity hover:opacity-100 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-2 text-bit-accent">
                    <Headphones size={16} />
                    <span className="text-[10px] font-mono font-bold uppercase tracking-[0.22em]">
                      Read aloud
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={speechStatus !== 'idle' ? stopSpeech : startSpeech}
                      disabled={speechSegments.length === 0}
                      className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-bit-accent/25 bg-bit-accent/10 px-4 text-[10px] font-mono font-bold uppercase tracking-widest text-bit-accent transition-all hover:bg-bit-accent hover:text-white disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none"
                    >
                      <Headphones size={14} />
                      {speechStatus !== 'idle' ? 'Stop' : 'Play'}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between opacity-40 hover:opacity-100 transition-opacity text-[10px] font-mono tracking-[0.4em] text-bit-muted">
                <button
                  disabled={chapter <= 1}
                  onClick={() => setChapter(c => c - 1)}
                  className={`flex items-center gap-2 px-6 py-4 rounded-xl border border-bit-border transition-all font-bold ${chapter <= 1 ? 'opacity-20 cursor-not-allowed' : 'hover:bg-bit-panel hover:border-bit-accent/50 text-bit-text'}`}
                >
                  <ChevronLeft size={16} /> SYNC_PREV
                </button>
                <div className="hidden sm:block font-bold">CHUNK_NODE_{chapter}</div>
                <button
                  onClick={() => setChapter(c => c + 1)}
                  className="flex items-center gap-3 px-8 py-4 rounded-xl bg-bit-accent text-white font-bold hover:scale-95 transition-all shadow-lg shadow-bit-accent/20"
                >
                  SYNC_NEXT <ChevronRight size={16} />
                </button>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {canUseReaderSpeech && speechStatus !== 'idle' && (
        <div
          className={`pointer-events-auto fixed z-[10010] flex max-w-[calc(100vw-0.75rem)] items-center gap-1.5 rounded-full border border-bit-border bg-bit-panel/95 px-2 py-1.5 shadow-2xl shadow-black/25 backdrop-blur-xl md:gap-2 md:px-3 md:py-2 ${speechPillDragRef.current ? 'cursor-grabbing' : 'cursor-grab'}`}
          style={speechPillPosition ? { left: speechPillPosition.x, top: speechPillPosition.y } : { left: '50%', bottom: '1.5rem', transform: 'translateX(-50%)' }}
          onPointerDown={handleSpeechPillPointerDown}
          onPointerMove={handleSpeechPillPointerMove}
          onPointerUp={handleSpeechPillPointerUp}
          onPointerCancel={handleSpeechPillPointerUp}
          aria-label="Read aloud controls"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-bit-accent/12 text-bit-accent" title="Drag read aloud controls" aria-hidden="true">
            <GripVertical size={16} />
          </div>
          <button
            type="button"
            onClick={speechStatus === 'playing' ? pauseSpeech : startSpeech}
            disabled={speechSegments.length === 0}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-bit-accent/35 bg-bit-accent/10 text-bit-accent transition-all hover:bg-bit-accent hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            aria-label={speechStatus === 'playing' ? 'Pause read aloud' : 'Resume read aloud'}
            title={speechStatus === 'playing' ? 'Pause' : 'Resume'}
          >
            {speechStatus === 'playing' ? <Pause size={14} /> : <Play size={14} />}
          </button>
          <AppSelect
            label=""
            size="xs"
            searchable
            searchPlaceholder="Search voice or language…"
            value={selectedSpeechVoiceURI}
            onChange={setSelectedSpeechVoiceURI}
            options={speechVoices.length === 0
              ? [{ value: '', label: 'System voice' }]
              : speechVoices.map((voice) => ({
                  value: voice.voiceURI,
                  label: getSpeechVoiceDisplayName(voice),
                  meta: voice.lang || '',
                  searchText: `${getSpeechVoiceDisplayName(voice)} ${voice.name} ${voice.lang || ''}`,
                }))}
            className="w-24 min-w-0 flex-1 md:w-36 md:flex-none"
            selectClassName="rounded-full border-bit-border bg-bit-bg/75 hover:border-bit-accent/35"
            ariaLabel="Read aloud voice"
          />
          <label className="flex items-center gap-2 rounded-full border border-bit-border bg-bit-bg/60 px-2 py-1 text-[10px] font-mono font-bold text-bit-muted md:px-3">
            <span className="tabular-nums">{speechRate.toFixed(1)}x</span>
            <input
              type="range"
              min={0.5}
              max={2.5}
              step={0.1}
              value={speechRate}
              onInput={(event) => handleSpeechRateChange(Number(event.currentTarget.value))}
              onChange={(event) => handleSpeechRateChange(Number(event.currentTarget.value))}
              className="h-6 w-14 accent-bit-accent md:w-20"
              aria-label="Read aloud speed"
            />
          </label>
          <button
            type="button"
            onClick={stopSpeech}
            className="inline-flex h-8 min-w-8 items-center justify-center rounded-full border border-bit-border bg-bit-bg/60 px-2 text-[10px] font-mono font-bold uppercase tracking-widest text-bit-muted transition-all hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-300"
            aria-label="Stop read aloud"
            title="Stop read aloud (Esc)"
          >
            Esc
          </button>
        </div>
      )}

      {/* Floating Rescue Controls - Accessible in immersive */}
      {isImmersive && (
        <div className="fixed top-6 right-6 flex gap-2 z-[10002] animate-fade-in group">
          <button
            onClick={() => {
              setSidebarOpen((open) => !open);
            }}
            className={`p-3 backdrop-blur-xl border rounded-xl transition-all shadow-2xl ${sidebarOpen ? 'border-bit-accent bg-bit-accent text-white' : 'border-bit-border bg-bit-panel/80 text-bit-muted hover:text-bit-accent hover:border-bit-accent/50'}`}
            title="Reader sidebar"
            aria-label="Open reader sidebar"
            aria-expanded={sidebarOpen}
          >
            <PanelRight size={18} />
          </button>
          <button
            onClick={exitFocusMode}
            className="p-3 bg-bit-panel/80 backdrop-blur-xl border border-bit-border rounded-xl text-bit-muted hover:text-bit-accent hover:border-bit-accent/50 transition-all shadow-2xl"
            title="Restore Interface"
            aria-label="Exit focus mode"
          >
            <Minimize2 size={18} />
          </button>
          <button
            onClick={onClose}
            className="p-3 bg-red-500/10 backdrop-blur-xl border border-red-500/20 rounded-xl text-red-500 hover:bg-red-500 hover:text-white transition-all shadow-2xl"
            title="Terminate Stream"
          >
            <X size={18} />
          </button>
        </div>
      )}
    </div>
  );
};

export const ReaderSkeleton: React.FC = () => {
  return (
    <div className="fixed inset-0 bg-bit-bg flex flex-col items-center animate-fade-in z-[2000]">
      <div className="h-16 w-full border-b border-bit-border bg-bit-panel/50 px-6 flex items-center justify-between">
        <div className="h-4 w-32 animate-shimmer bg-bit-panel/20 rounded-full border border-bit-border/30" />
        <div className="flex items-center gap-3">
          <div className="h-4 w-16 animate-shimmer bg-bit-panel/20 rounded-full border border-bit-border/30" />
          <div className="h-4 w-12 animate-shimmer bg-bit-panel/20 rounded-full border border-bit-border/30" />
        </div>
      </div>
      <div className="flex w-full max-w-[648px] flex-1 items-start gap-0 border-x border-bit-border bg-bit-panel/[0.02] shadow-2xl">
        <div className="hidden w-56 shrink-0 border-r border-bit-border/50 p-6 md:flex flex-col gap-6">
          {[1, 2, 3, 4, 5].map(i => (
            <div key={i} className="space-y-2">
              <div className="h-3 w-full animate-shimmer bg-bit-panel/20 rounded border border-bit-border/10" style={{ animationDelay: `${i * 60}ms` }} />
              <div className="h-3 w-2/3 animate-shimmer bg-bit-panel/10 rounded border border-bit-border/10" style={{ animationDelay: `${i * 60 + 30}ms` }} />
            </div>
          ))}
        </div>
        <div className="flex-1 space-y-6 overflow-hidden p-10">
          <div className="h-8 w-3/4 animate-shimmer bg-bit-panel/20 rounded border border-bit-border/20" />
          <div className="space-y-3">
            {[1, 2, 3, 4, 5, 6, 7, 8].map(i => (
              <div key={i} className="flex gap-4">
                <div className="h-4 flex-1 animate-shimmer bg-bit-panel/10 rounded border border-bit-border/10" style={{ animationDelay: `${i * 80}ms` }} />
                <div className="h-4 w-12 animate-shimmer bg-bit-panel/10 rounded border border-bit-border/10" style={{ animationDelay: `${i * 80 + 40}ms` }} />
              </div>
            ))}
          </div>
          <div className="h-64 w-full animate-shimmer bg-bit-panel/10 rounded-lg border border-bit-border/20" />
        </div>
      </div>
    </div>
  );
};

export default Reader;

