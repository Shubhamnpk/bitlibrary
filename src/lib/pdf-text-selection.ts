import type { PDFPageProxy } from 'pdfjs-dist';
import type { TextContent, TextItem } from 'pdfjs-dist/types/src/display/api';
import { convertPreetiToUnicode, hasDevanagariUnicode, isLegacyNepaliFontName, looksLikeLegacyNepaliText } from './nepali-unicode';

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
  }
  return [left, right];
};

// A single accented Latin letter (e.g. café) is not evidence of Preeti.
// Prefer markers within encoded words, or multiple distinctive legacy glyphs.
const hasLegacyEncodingEvidence = (text: string) => {
  if (!looksLikeLegacyNepaliText(text)) return false;
  if (/[A-Za-z][\]}{][A-Za-z]|[A-Za-z]f[\]}]|(?:^|\s)(?:cf[\]}]|O\{)(?=\s|$)/u.test(text)) return true;
  if (/[ª´§¨¬®²³µ¶·¸º»¼½¾¿÷][A-Za-z]|[A-Za-z][ª´§¨¬®²³µ¶·¸º»¼½¾¿÷]/u.test(text)) return true;
  // Run-level evidence rather than page-wide guessing. ASCII-only words such
  // as "sljtfdf" inherit this classification from other text in their font.
  const encodedWords = text.match(/\b[a-z]+(?:If|O\{|km|0f)[a-z]+\b/g) || [];
  return encodedWords.length >= 2;
};

/** Infer legacy encoding for each font, including anonymous/subset fonts.
 * Never classify the entire page merely because one Nepali run is detected. */
export const resolvePdfLegacyFonts = (page: Pick<PDFPageProxy, 'commonObjs'>, content: TextContent): Set<string> => {
  const samples = new Map<string, { raw: string; unicode: boolean }>();
  for (const item of content.items) {
    if (!('str' in item)) continue;
    const sample = samples.get(item.fontName) || { raw: '', unicode: false };
    if (hasDevanagariUnicode(item.str)) sample.unicode = true;
    else if (sample.raw.length < 12_000) sample.raw += ' ' + item.str;
    samples.set(item.fontName, sample);
  }
  const legacy = new Set<string>();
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
    } catch { /* the canvas may not have loaded the embedded font yet */ }
    const names = [originalName, baseFontName, fontName, style?.fontFamily];
    const known = names.some(name => isLegacyNepaliFontName(name)
      || /preeti|kantipur|fontasy|himali|sagarmatha/i.test(name || ''));
    if (!sample.unicode && (known || hasLegacyEncodingEvidence(sample.raw))) legacy.add(fontName);
  }
  return legacy;
};

export const decodePdfTextItems = (page: Pick<PDFPageProxy, 'commonObjs'>, content: TextContent): TextItem[] => {
  const legacy = resolvePdfLegacyFonts(page, content);
  return content.items.flatMap(item => {
    if (!('str' in item)) return [];
    const text = legacy.has(item.fontName) ? convertPreetiToUnicode(item.str).normalize('NFC') : item.str;
    return [{ ...item, str: text }];
  });
};

/** Restore Unicode DOM text for native copy/selection, as in the first patch,
 * but only for confirmed legacy font runs. The original PDF canvas is untouched.
 * Rebalance PDF.js's horizontal scale using canvas font metrics, without
 * forcing DOM layout per span or changing the reader's zoom/gesture path. */
export const restorePdfUnicodeTextLayer = (
  page: Pick<PDFPageProxy, 'commonObjs'>,
  content: TextContent,
  textDivs: HTMLElement[],
): void => {
  const items = content.items.filter((item): item is TextItem => 'str' in item);
  const decoded = decodePdfTextItems(page, content);
  let context: CanvasRenderingContext2D | null = null;
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    const span = textDivs[index];
    const text = decoded[index].str;
    if (!span || text === item.str || span.textContent !== item.str) continue;
    const fontHeight = Number.parseFloat(span.style.getPropertyValue('--font-height'));
    if (fontHeight > 0 && span.style.fontFamily) {
      context ??= span.ownerDocument.createElement('canvas').getContext('2d');
      if (context) {
        context.font = `${fontHeight}px ${span.style.fontFamily}`;
        const before = context.measureText(item.str).width;
        const after = context.measureText(text).width;
        const scaleX = Number.parseFloat(span.style.getPropertyValue('--scale-x')) || 1;
        if (before > 0 && after > 0) span.style.setProperty('--scale-x', String(scaleX * before / after));
      }
    }
    span.textContent = text;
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
