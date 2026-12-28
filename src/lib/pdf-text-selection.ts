import type { PDFPageProxy } from 'pdfjs-dist';
import type { TextContent, TextItem } from 'pdfjs-dist/types/src/display/api';
import { convertPreetiToUnicode, hasDevanagariUnicode, isLegacyNepaliFontName } from './nepali-unicode';

export interface PdfSelectionPiece {
  text: string;
  legacy: boolean;
  breakAfter?: boolean;
}

/** Convert only explicitly identified legacy-font runs, never the entire page.
 * Join adjacent pieces first: a Preeti vowel/conjunct can span several PDF items. */
export const normalizePdfSelectionPieces = (pieces: PdfSelectionPiece[]): string => {
  let result = '';
  let encoded = '';
  const flush = () => {
    if (!encoded) return;
    result += convertPreetiToUnicode(encoded);
    encoded = '';
  };
  for (const piece of pieces) {
    if (piece.legacy && !hasDevanagariUnicode(piece.text)) {
      encoded += piece.text;
    } else {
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

/** Don't cut a Devanagari vowel sign, conjunct, or surrogate pair in half. */
export const expandPdfTextOffsets = (text: string, start: number, end: number, legacy = false): [number, number] => {
  let left = Math.max(0, Math.min(start, text.length));
  let right = Math.max(left, Math.min(end, text.length));
  if (left === right) return [left, right];
  if (legacy) {
    // A browser treats Preeti punctuation as Latin word breaks. Select the
    // entire encoded token, including pre-base vowel signs and reph markers.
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

interface PdfSelectionRun {
  node: Text;
  item: TextItem;
  breakAfter: boolean;
}

export interface PdfSelectionLayer {
  page: PDFPageProxy;
  styles: TextContent['styles'];
  runs: PdfSelectionRun[];
}

export const createPdfSelectionLayer = (
  page: PDFPageProxy,
  content: TextContent,
  textDivs: HTMLElement[],
): PdfSelectionLayer => {
  const runs: PdfSelectionRun[] = [];
  let index = 0;
  for (const item of content.items) {
    if (!('str' in item)) continue;
    const div = textDivs[index++];
    const node = div?.firstChild;
    if (node?.nodeType === Node.TEXT_NODE && item.str) {
      runs.push({ node: node as Text, item, breakAfter: item.hasEOL });
    } else if (item.hasEOL && runs.length) {
      runs[runs.length - 1].breakAfter = true;
    }
  }
  return { page, styles: content.styles, runs };
};

const isLegacyRun = (layer: PdfSelectionLayer, run: PdfSelectionRun): boolean => {
  if (hasDevanagariUnicode(run.item.str)) return false;
  const style = layer.styles[run.item.fontName];
  // PDF.js may resolve the embedded font after rendering the text layer.
  // Look up its original name at extraction time, not once per page.
  let originalName: string | undefined;
  try {
    if (layer.page.commonObjs.has(run.item.fontName)) {
      originalName = (layer.page.commonObjs.get(run.item.fontName) as { name?: string } | null)?.name;
    }
  } catch {
    // Some PDFs expose only a generic fallback font family.
  }
  return [originalName, run.item.fontName, style?.fontFamily].some(isLegacyNepaliFontName);
};

export const readPdfTextSelection = (layer: PdfSelectionLayer, range: Range) => {
  const pieces: PdfSelectionPiece[] = [];
  const rects: DOMRect[] = [];
  const ranges: Array<{ run: PdfSelectionRun; index: number; start: number; end: number; legacy: boolean }> = [];
  layer.runs.forEach((run, index) => {
    const { node } = run;
    if (!node.isConnected || !range.intersectsNode(node)) return;
    const start = range.startContainer === node ? range.startOffset : 0;
    const end = range.endContainer === node ? range.endOffset : node.length;
    if (start >= end) return;
    const legacy = isLegacyRun(layer, run);
    const [expandedStart, expandedEnd] = expandPdfTextOffsets(node.data, start, end, legacy);
    ranges.push({ run, index, start: expandedStart, end: expandedEnd, legacy });
  });

  // If PDF.js split a legacy word over multiple spans, recover its adjacent
  // fragments before converting. Respect actual spaces and line breaks.
  const first = ranges[0];
  const last = ranges[ranges.length - 1];
  if (first?.legacy && first.start === 0 && !/^\s/u.test(first.run.node.data)) {
    for (let index = first.index - 1; index >= 0; index--) {
      const run = layer.runs[index];
      if (!run.node.isConnected || run.breakAfter || run.item.fontName !== first.run.item.fontName || /\s$/u.test(run.node.data) || !isLegacyRun(layer, run)) break;
      const start = run.node.data.search(/\S+$/u);
      if (start < 0) break;
      ranges.unshift({ run, index, start, end: run.node.length, legacy: true });
      if (start > 0) break;
    }
  }
  if (last?.legacy && last.end === last.run.node.length && !last.run.breakAfter && !/\s$/u.test(last.run.node.data)) {
    for (let index = last.index + 1; index < layer.runs.length; index++) {
      const run = layer.runs[index];
      if (!run.node.isConnected || run.item.fontName !== last.run.item.fontName || /^\s/u.test(run.node.data) || !isLegacyRun(layer, run)) break;
      const end = run.node.data.match(/^\S+/u)?.[0].length ?? 0;
      if (!end) break;
      ranges.push({ run, index, start: 0, end, legacy: true });
      if (end < run.node.length || run.breakAfter) break;
    }
  }

  for (const { run, start, end, legacy } of ranges) {
    const fragmentRange = run.node.ownerDocument.createRange();
    fragmentRange.setStart(run.node, start);
    fragmentRange.setEnd(run.node, end);
    pieces.push({ text: run.node.data.slice(start, end), legacy, breakAfter: run.breakAfter });
    rects.push(...Array.from(fragmentRange.getClientRects()));
  }
  return { text: normalizePdfSelectionPieces(pieces), rects };
};

export const clearActivePdfSelection = () => {
  const selection = window.getSelection();
  const anchor = selection?.anchorNode;
  const element = anchor?.nodeType === Node.ELEMENT_NODE ? anchor as Element : anchor?.parentElement;
  if (element?.closest('.bit-pdf-text-layer')) selection?.removeAllRanges();
};
