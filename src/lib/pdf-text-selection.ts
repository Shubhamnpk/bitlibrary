import type { PDFPageProxy } from 'pdfjs-dist';
import type { TextContent, TextItem } from 'pdfjs-dist/types/src/display/api';
import { convertPreetiToUnicode, convertLegacyNepaliToUnicode, getLegacyNepaliEncoding, hasDevanagariUnicode, looksLikeLegacyNepaliText, type LegacyNepaliEncoding } from './nepali-unicode';

export interface PdfSelectionPiece {
  text: string;
  legacy: boolean;
  breakAfter?: boolean;
}

export const normalizePdfSelectionPieces = (pieces: PdfSelectionPiece[]): string => {
  let result = '';
  let encoded = '';
  const flush = () => {
    if (!encoded) return;
    result += convertPreetiToUnicode(encoded);
    encoded = '';
  };
  for (const piece of pieces) {
    if (piece.legacy && !hasDevanagariUnicode(piece.text)) encoded += piece.text;
    else {
      flush();
      result += piece.text;
    }
    if (piece.breakAfter) {
      flush();
      result += ' ';
    }
  }
  flush();
  return result.replace(/[\u200B\uFEFF]/gu, '').replace(/\s+/gu, ' ').trim().normalize('NFC');
};

/** Maintain grapheme boundaries for Devanagari, combining marks and emoji. */
export const expandPdfTextOffsets = (text: string, start: number, end: number, legacy = false): [number, number] => {
  let left = Math.max(0, Math.min(start, text.length));
  let right = Math.max(left, Math.min(end, text.length));
  if (left === right) return [left, right];
  if (legacy) {
    while (left > 0 && !/\s/u.test(text[left - 1]) && !/\s/u.test(text[left] || ' ')) left--;
    while (right < text.length && !/\s/u.test(text[right]) && !/\s/u.test(text[right - 1] || ' ')) right++;
    return [left, right];
  }
  if (typeof Intl.Segmenter === 'function') {
    const segments = new Intl.Segmenter('ne', { granularity: 'grapheme' }).segment(text);
    const first = segments.containing(left);
    const last = segments.containing(right - 1);
    if (first) left = first.index;
    if (last) right = last.index + last.segment.length;
  } else {
    const continuation = (ch: string) => /[\p{M}\u200c\u200d]/u.test(ch);
    while (left > 0 && (continuation(text[left]) || text[left - 1] === '्' || text[left - 1] === '\u200d')) left--;
    while (right < text.length && (continuation(text[right]) || text[right - 1] === '्' || text[right - 1] === '\u200d')) right++;
    if (left > 0 && /[\uDC00-\uDFFF]/u.test(text[left])) left--;
    if (right < text.length && /[\uDC00-\uDFFF]/u.test(text[right])) right++;
  }
  return [left, right];
};

// PDF.js shares commonObjs across pages of one document. Once a font is
// identified, an ASCII-only word on a subsequent page can inherit its map.
const fontProfiles = new WeakMap<object, Map<string, LegacyNepaliEncoding>>();

export const resolvePdfLegacyProfiles = (page: Pick<PDFPageProxy, 'commonObjs'>, content: TextContent): Map<string, LegacyNepaliEncoding> => {
  const samples = new Map<string, { raw: string; unicode: boolean }>();
  let preceding: TextItem | undefined;
  for (const item of content.items) {
    if (!('str' in item)) continue;
    const sample = samples.get(item.fontName) || { raw: '', unicode: false };
    if (hasDevanagariUnicode(item.str)) sample.unicode = true;
    else if (sample.raw.length < 12_000) {
      const separator = preceding && canJoinLegacyFragments(preceding, item) ? '' : ' ';
      sample.raw += separator + item.str.slice(0, 12_000 - sample.raw.length);
    }
    samples.set(item.fontName, sample);
    preceding = item;
  }
  let previous = fontProfiles.get(page.commonObjs);
  if (!previous) {
    previous = new Map();
    fontProfiles.set(page.commonObjs, previous);
  }
  const legacy = new Map<string, LegacyNepaliEncoding>();
  for (const [fontName, sample] of samples) {
    const style = content.styles[fontName];
    let originalName: string | undefined;
    let baseFontName: string | undefined;
    try {
      if (page.commonObjs.has(fontName)) {
        const font = page.commonObjs.get(fontName) as { name?: string; systemFontInfo?: { baseFontName?: string } } | undefined;
        originalName = font?.name;
        baseFontName = font?.systemFontInfo?.baseFontName;
      }
    } catch { /* a font may not have loaded yet */ }
    const names = [originalName, baseFontName, fontName, style?.fontFamily];
    const known = names.map(getLegacyNepaliEncoding).find(Boolean);
    // Do not silently apply a Preeti map to unrelated encodings.
    const unsupported = names.some(name => /kruti.?dev|devlys|chanakya|pcs.?nepali/i.test(name || ''));
    if (sample.unicode || unsupported) continue;
    const encoding = known || previous.get(fontName) || (looksLikeLegacyNepaliText(sample.raw) ? 'preeti' : null);
    if (encoding) {
      legacy.set(fontName, encoding);
      previous.set(fontName, encoding);
    }
  }
  return legacy;
};

export const resolvePdfLegacyFonts = (page: Pick<PDFPageProxy, 'commonObjs'>, content: TextContent): Set<string> =>
  new Set(resolvePdfLegacyProfiles(page, content).keys());

type DecodedRun = { item: TextItem; first: number; last: number; raw: string; width: number };

const canJoinLegacyFragments = (first: TextItem, second: TextItem): boolean => {
  if (!first.str || !second.str || first.hasEOL || first.fontName !== second.fontName || /\s$/u.test(first.str) || /^\s/u.test(second.str)) return false;
  const a = first.transform, b = second.transform;
  // Merge only horizontal, baseline-aligned fragments that actually touch.
  // Separate words/columns and rotated or vertical text retain their layout.
  const size = Math.max(1, first.height || Math.abs(a[3]));
  return Math.abs(a[1]) < 0.01 && Math.abs(b[1]) < 0.01
    && Math.abs(a[2]) < 0.01 && Math.abs(b[2]) < 0.01
    && Math.abs(a[3] - b[3]) < Math.max(0.1, size * 0.025)
    && Math.abs(a[5] - b[5]) < size * 0.12
    && b[4] - (a[4] + first.width) >= -size * 0.25
    && b[4] - (a[4] + first.width) <= size * 0.13;
};

const decodePdfRuns = (page: Pick<PDFPageProxy, 'commonObjs'>, content: TextContent): DecodedRun[] => {
  const profiles = resolvePdfLegacyProfiles(page, content);
  const items = content.items.filter((item): item is TextItem => 'str' in item);
  const result: DecodedRun[] = [];
  for (let i = 0; i < items.length; i++) {
    const first = items[i];
    const encoding = profiles.get(first.fontName);
    let last = i;
    let raw = first.str;
    if (encoding && !hasDevanagariUnicode(raw)) {
      while (last + 1 < items.length && raw.length < 3000
        && !hasDevanagariUnicode(items[last + 1].str)
        && canJoinLegacyFragments(items[last], items[last + 1])) {
        raw += items[++last].str;
      }
    }
    const width = last > i ? Math.max(first.width, items[last].transform[4] + items[last].width - first.transform[4]) : first.width;
    const text = encoding ? convertLegacyNepaliToUnicode(raw, encoding) : raw;
    result.push({ item: { ...first, str: text, width, hasEOL: items[last].hasEOL }, first: i, last, width, raw });
    i = last;
  }
  return result;
};

export const decodePdfTextItems = (page: Pick<PDFPageProxy, 'commonObjs'>, content: TextContent): TextItem[] =>
  decodePdfRuns(page, content).map(run => run.item);

/** Keep the corrected Unicode text in the browser's selectable layer. When
 * a word spans multiple adjacent glyph items, decode it as a single run and
 * scale it across the original union of glyph widths, without DOM reflow
 * reads. The visible PDF canvas is never altered. */
export const restorePdfUnicodeTextLayer = (
  page: Pick<PDFPageProxy, 'commonObjs'>,
  content: TextContent,
  textDivs: HTMLElement[],
): void => {
  let context: CanvasRenderingContext2D | null = null;
  for (const run of decodePdfRuns(page, content)) {
    const span = textDivs[run.first];
    const text = run.item.str;
    if (!span || (text === run.raw && run.first === run.last)) continue;
    const group = textDivs.slice(run.first, run.last + 1);
    if (group.length !== run.last - run.first + 1 || group.map(div => div.textContent).join('') !== run.raw) continue;
    // Avoid joining over marked-content wrappers: keep original layout when
    // the browser can't represent this run in a single positioned span.
    if (group.some(div => div.parentElement !== span.parentElement)) continue;
    const fontHeight = Number.parseFloat(span.style.getPropertyValue('--font-height'));
    if (fontHeight > 0 && span.style.fontFamily) {
      context ??= span.ownerDocument.createElement('canvas').getContext('2d');
      if (context) {
        context.font = `${fontHeight}px ${span.style.fontFamily}`;
        const after = context.measureText(text).width;
        const scaleX = Number.parseFloat(span.style.getPropertyValue('--scale-x')) || 1;
        const originalWidth = run.last > run.first && run.width > 0 ? run.width : context.measureText(run.raw).width * scaleX;
        if (originalWidth > 0 && after > 0) span.style.setProperty('--scale-x', String(originalWidth / after));
      }
    }
    span.textContent = text;
    for (const div of group.slice(1)) div.textContent = '';
  }
};

/** Expand only the endpoints of the browser range, without global selection
 * listeners or interference with scrolling, pinching or Turn.js. */
export const expandPdfSelectionRange = (range: Range): Range => {
  const expanded = range.cloneRange();
  const start = expanded.startContainer;
  const end = expanded.endContainer;
  if (start === end && start.nodeType === Node.TEXT_NODE) {
    const [left, right] = expandPdfTextOffsets((start as Text).data, expanded.startOffset, expanded.endOffset);
    expanded.setStart(start, left);
    expanded.setEnd(end, right);
    return expanded;
  }
  if (start.nodeType === Node.TEXT_NODE && expanded.startOffset < (start as Text).length) {
    const [left] = expandPdfTextOffsets((start as Text).data, expanded.startOffset, expanded.startOffset + 1);
    expanded.setStart(start, left);
  }
  if (end.nodeType === Node.TEXT_NODE && expanded.endOffset > 0) {
    const [, right] = expandPdfTextOffsets((end as Text).data, expanded.endOffset - 1, expanded.endOffset);
    expanded.setEnd(end, right);
  }
  return expanded;
};
