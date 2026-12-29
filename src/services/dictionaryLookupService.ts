import { fetchEnglishDictionaryEntries } from '@/services/englishDictionaryService';
import { fetchNepaliDictionaryEntries, stripLeadingSenseNumber } from '@/services/nepaliDictionaryService';
import { looksLikeLegacyNepaliText, normalizeNepaliTextToUnicode } from '@/lib/nepali-unicode';

export type DictionaryLanguage = 'english' | 'nepali';

export interface DictionaryDefinition {
  definition: string;
  example?: string;
  synonyms: string[];
  antonyms: string[];
}

export interface DictionaryMeaning {
  partOfSpeech: string;
  etymology?: string;
  definitions: DictionaryDefinition[];
}

export interface DictionaryEntry {
  language: DictionaryLanguage;
  word: string;
  phonetic?: string;
  audio?: string;
  origin?: string;
  meanings: DictionaryMeaning[];
}

const DEVANAGARI_PATTERN = /[\u0900-\u097F]/u;
const ENGLISH_WORD_PATTERN = /^[A-Za-z][A-Za-z'-]*$/;

// Single implementation lives in nepaliDictionaryService so the dictionary
// page, search popover and reader lookup all strip source numbering the same way.
export const stripLeadingDefinitionNumber = stripLeadingSenseNumber;

/**
 * Strips surrounding punctuation (including Devanagari danda `।` / `॥` and smart quotes)
 * and normalizes legacy Preeti-encoded Nepali text to Unicode before lookup.
 */
export const normalizeDictionaryQuery = (rawQuery: string): string => {
  const trimmed = rawQuery.replace(/[\u200B-\u200D\uFEFF]/gu, '').replace(/\s+/g, ' ').trim();
  if (!trimmed) return '';

  const unicodeCandidate = looksLikeLegacyNepaliText(trimmed)
    ? normalizeNepaliTextToUnicode(trimmed)
    : trimmed;

  return unicodeCandidate
    .replace(/^[\s"'“”‘’«»()[\]{}<>,.;:!?।॥\-–—/]+/gu, '')
    .replace(/[\s"'“”‘’«»()[\]{}<>,.;:!?।॥\-–—/]+$/gu, '')
    .trim();
};

export const getDictionaryLanguageForQuery = (query: string): DictionaryLanguage | null => {
  const normalizedQuery = normalizeDictionaryQuery(query);
  if (!normalizedQuery) return null;
  if (DEVANAGARI_PATTERN.test(normalizedQuery)) return 'nepali';
  if (ENGLISH_WORD_PATTERN.test(normalizedQuery)) return 'english';
  return null;
};

export const fetchDictionaryEntries = async (query: string, signal?: AbortSignal): Promise<DictionaryEntry[]> => {
  const normalizedQuery = normalizeDictionaryQuery(query);
  const language = getDictionaryLanguageForQuery(normalizedQuery);
  if (language === 'nepali') {
    const entries = await fetchNepaliDictionaryEntries(normalizedQuery, signal);

    return entries.map((entry) => ({
      language,
      word: entry.word,
      meanings: entry.definitions
        .map((definition) => ({
          partOfSpeech: definition.grammar || 'अर्थ',
          etymology: definition.etymology,
          definitions: definition.senses
            .map((sense, senseIndex) => ({
              definition: stripLeadingDefinitionNumber(sense, senseIndex + 1),
              synonyms: [],
              antonyms: [],
            }))
            .filter((item) => item.definition.length > 0),
        }))
        .filter((meaning) => meaning.definitions.length > 0),
    }));
  }

  if (language === 'english') {
    const entries = await fetchEnglishDictionaryEntries(normalizedQuery, signal);

    return entries.map((entry) => ({
      ...entry,
      language,
    }));
  }

  return [];
};
