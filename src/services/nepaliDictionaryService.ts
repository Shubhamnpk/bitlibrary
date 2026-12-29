export interface NepaliDictionaryDefinition {
  grammar?: string;
  etymology?: string;
  senses: string[];
}

export interface NepaliDictionaryEntry {
  word: string;
  definitions: NepaliDictionaryDefinition[];
}

interface YoShabdakoshWordIndexItem {
  word?: string;
  path?: string;
  chunk?: number;
}

interface YoShabdakoshWordsByLetterResponse {
  words?: YoShabdakoshWordIndexItem[];
}

interface YoShabdakoshChunkResponse {
  entries?: NepaliDictionaryEntry[];
}

export interface NepaliLetterMeta {
  letter: string;
  count: number;
}

interface YoShabdakoshLettersResponse {
  count?: number;
  prefixCounts?: Record<string, number>;
  letters?: Array<{
    letter?: string;
    count?: number;
  }>;
}

// Conjunct/prefix groups that live inside a base letter's words-by-letter file.
const NEPALI_PREFIX_BASE_LETTER: Record<string, string> = {
  'अँ': 'अ',
  'अं': 'अ',
  'अः': 'अ',
  'क्ष': 'क',
  'त्र': 'त',
  'ज्ञ': 'ज',
  'श्र': 'श',
};

const YO_SHABDAKOSH_API_BASE_URL = 'https://shubhamnpk.github.io/yoshabdakosh/api/v1';
const MAX_NEPALI_DICTIONARY_RESULTS = 8;

const wordIndexCache = new Map<string, Promise<YoShabdakoshWordIndexItem[]>>();
const chunkCache = new Map<string, Promise<NepaliDictionaryEntry[]>>();
let lettersMetaCache: Promise<{ counts: Record<string, number>; prefixCounts: Record<string, number> }> | null = null;

const LEADING_LIST_NUMBER_PATTERN = /^\s*(?:[\(\[]?\s*)?[०-९0-9]+\s*(?:[\)\].।,:;\-–—]+)\s*/u;
const LEADING_BARE_NUMBER_PATTERN = /^([०-९0-9]+)\s+/u;
const PACKED_LEADING_NUMBER_PATTERN = /^([०-९0-9]{1,3})(?:[.।]\s*|\s+)/u;
const PACKED_INLINE_NUMBER_PATTERN = /\s+([०-९0-9]{1,2})(?:[.।]\s+|\s+)/gu;

const parseNepaliNumber = (digits: string) => (
  Array.from(digits).reduce((value, character) => {
    const code = character.codePointAt(0) ?? 0;
    const digit = code >= 0x966 && code <= 0x96f ? code - 0x966 : Number(character);
    return Number.isFinite(digit) ? value * 10 + digit : value;
  }, 0)
);

/**
 * Removes the sense numbering that Yo Shabdakosh embeds in the source text
 * (for example "१. ...", "२. १. ..." or a bare "१ ..." at the expected
 * position), because the UI already renders its own list numbers.
 * Numbers that are part of the definition itself, such as "१८० डिग्री"
 * or "६ वटा बिस", are kept: a bare number is only removed when it matches
 * the expected sense number passed by the caller.
 */
export const stripLeadingSenseNumber = (sense: string, expectedNumber?: number) => {
  let result = sense.replace(/\s+/g, ' ').trim();
  let changed = true;
  let guard = 0;

  while (changed && guard < 4) {
    changed = false;
    guard += 1;

    const punctuated = result.replace(LEADING_LIST_NUMBER_PATTERN, '');
    if (punctuated !== result) {
      result = punctuated;
      changed = true;
    }

    if (expectedNumber !== undefined) {
      const bare = result.match(LEADING_BARE_NUMBER_PATTERN);
      if (bare && parseNepaliNumber(bare[1]) === expectedNumber) {
        result = result.slice(bare[0].length);
        changed = true;
      }
    }
  }

  return result.replace(/\s+/g, ' ').trim();
};

/**
 * A few source entries pack several numbered senses into a single string,
 * such as "१ जिम्मेवारी। २ प्रतिज्ञा।". Splits those back into separate
 * senses, but only when the inline numbers form the exact sequence that
 * follows the leading number, so real numbers in prose are untouched.
 */
export const expandPackedNepaliSense = (sense: string): string[] => {
  const text = sense.replace(/\s+/g, ' ').trim();
  const lead = text.match(PACKED_LEADING_NUMBER_PATTERN);
  if (!lead) return [text];

  const startValue = parseNepaliNumber(lead[1]);
  if (startValue < 1 || startValue > 3) return [text];

  const rest = text.slice(lead[0].length);
  const marks: { index: number; end: number }[] = [];
  let expected = startValue + 1;
  let match: RegExpExecArray | null;
  PACKED_INLINE_NUMBER_PATTERN.lastIndex = 0;
  while ((match = PACKED_INLINE_NUMBER_PATTERN.exec(rest)) !== null) {
    if (parseNepaliNumber(match[1]) === expected) {
      marks.push({ index: match.index, end: match.index + match[0].length });
      expected += 1;
    }
  }

  if (marks.length === 0) return [text];

  const pieces: string[] = [];
  let previousEnd = 0;
  for (const mark of marks) {
    pieces.push(rest.slice(previousEnd, mark.index));
    previousEnd = mark.end;
  }
  pieces.push(rest.slice(previousEnd));
  return pieces;
};

const normalizeNepaliWord = (word: string) => word.trim().replace(/\s+/g, ' ');

const getFirstDevanagariCharacter = (word: string) => (
  Array.from(word).find((character) => /[\u0900-\u097F]/u.test(character))
);

const fetchJson = async <T>(path: string, signal?: AbortSignal): Promise<T | null> => {
  const response = await fetch(`${YO_SHABDAKOSH_API_BASE_URL}/${path}`, { signal });
  if (!response.ok) {
    if (response.status === 404) return null;
    throw new Error(`Yo Shabdakosh lookup failed with status ${response.status}`);
  }

  return response.json() as Promise<T>;
};

const getWordsByLetter = (letter: string, signal?: AbortSignal) => {
  const encodedLetter = encodeURIComponent(letter);
  const cacheKey = encodedLetter;
  const cached = wordIndexCache.get(cacheKey);
  if (cached) return cached;

  const request = fetchJson<YoShabdakoshWordsByLetterResponse>(`words-by-letter/${encodedLetter}.json`, signal)
    .then((data) => data?.words || []);
  wordIndexCache.set(cacheKey, request);
  return request;
};

const getChunkEntries = (path: string, signal?: AbortSignal) => {
  const cached = chunkCache.get(path);
  if (cached) return cached;

  const request = fetchJson<YoShabdakoshChunkResponse>(path, signal)
    .then((data) => data?.entries || []);
  chunkCache.set(path, request);
  return request;
};

export const fetchNepaliLettersMeta = async (signal?: AbortSignal): Promise<{ counts: Record<string, number>; prefixCounts: Record<string, number> }> => {
  if (lettersMetaCache) return lettersMetaCache;

  lettersMetaCache = fetchJson<YoShabdakoshLettersResponse>('letters.json', signal)
    .then((data) => {
      const counts: Record<string, number> = {};
      for (const item of data?.letters || []) {
        if (item.letter && typeof item.count === 'number') {
          counts[item.letter] = item.count;
        }
      }
      const prefixCounts: Record<string, number> = { ...(data?.prefixCounts || {}) };
      return { counts, prefixCounts };
    })
    .catch(() => {
      lettersMetaCache = null;
      return { counts: {}, prefixCounts: {} };
    });

  return lettersMetaCache;
};

export const fetchNepaliWordsByLetter = async (letter: string, signal?: AbortSignal): Promise<string[]> => {
  const normalizedLetter = letter.trim();
  if (!normalizedLetter) return [];

  const baseLetter = NEPALI_PREFIX_BASE_LETTER[normalizedLetter] || normalizedLetter;
  const isPrefixGroup = Boolean(NEPALI_PREFIX_BASE_LETTER[normalizedLetter]);

  const wordIndex = await getWordsByLetter(baseLetter, signal);
  const uniqueWords = Array.from(new Set(
    wordIndex
      .map((item) => item.word?.trim() || '')
      .filter((word) => word && (!isPrefixGroup || word.startsWith(normalizedLetter))),
  ));

  return uniqueWords.sort((a, b) => a.localeCompare(b, 'ne'));
};

export const fetchNepaliDictionaryEntries = async (word: string, signal?: AbortSignal): Promise<NepaliDictionaryEntry[]> => {
  const normalizedWord = normalizeNepaliWord(word);
  if (!normalizedWord) return [];

  const firstLetter = getFirstDevanagariCharacter(normalizedWord);
  if (!firstLetter) return [];

  const wordIndex = await getWordsByLetter(firstLetter, signal);
  const exactMatches = wordIndex.filter((item) => item.word === normalizedWord);
  const prefixMatches = exactMatches.length > 0
    ? exactMatches
    : wordIndex.filter((item) => item.word?.startsWith(normalizedWord)).slice(0, MAX_NEPALI_DICTIONARY_RESULTS);

  const chunkPaths = Array.from(new Set(prefixMatches.map((item) => item.path).filter(Boolean))) as string[];
  if (chunkPaths.length === 0) return [];

  const chunks = await Promise.all(chunkPaths.map((path) => getChunkEntries(path, signal)));
  const entries = chunks.flat();
  const matchedWords = new Set(prefixMatches.map((item) => item.word));

  return entries
    .filter((entry) => matchedWords.has(entry.word))
    .map((entry) => ({
      ...entry,
      definitions: (entry.definitions || [])
        .map((definition) => ({
          ...definition,
          grammar: definition.grammar?.trim() || undefined,
          etymology: definition.etymology?.trim() || undefined,
          senses: (definition.senses || [])
            .flatMap((sense, senseIndex) => (
              expandPackedNepaliSense(sense)
                .map((piece, pieceIndex) => stripLeadingSenseNumber(piece, senseIndex + pieceIndex + 1))
            ))
            .filter(Boolean),
        }))
        .filter((definition) => definition.senses.length > 0),
    }))
    .sort((a, b) => {
      if (a.word === normalizedWord) return -1;
      if (b.word === normalizedWord) return 1;
      return a.word.localeCompare(b.word, 'ne');
    })
    .slice(0, MAX_NEPALI_DICTIONARY_RESULTS);
};
