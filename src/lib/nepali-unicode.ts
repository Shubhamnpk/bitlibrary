/**
 * Utility for detecting legacy non-Unicode Nepali font encodings (Preeti, Kantipur,
 * Fontasy Himali, Sagarmatha, etc.) and converting them to Unicode Devanagari.
 */

const DEVANAGARI_RANGE_PATTERN = /[\u0900-\u097F]/u;

const LEGACY_NEPALI_FONT_NAME_PATTERN =
  /\b(preeti|kantipur|fontasy|himali|sagarmatha|pcs\s*nepali|nepali|rupee|anuradha|rukmini|himchuli|gorkha|kanchan|lalitpur|pashupati|surya|kailash|shree|devlys|krutidev|kruti\s*dev|chanakya)\b/i;

/**
 * Character mapping for Preeti (and closely compatible layouts such as Kantipur,
 * Sagarmatha, Fontasy Himali, PCS Nepali) to Unicode Devanagari.
 */
const PREETI_MAP: Record<string, string> = {
  // Digits (in Preeti, 3/5/6/7/8/9 map to consonants घ/छ/ट/ठ/ड/ढ)
  '0': '०',
  '1': 'ज्ञ',
  '2': '२',
  '4': '४',

  // Consonants (full)
  's': 'क',
  'v': 'ख',
  'u': 'ग',
  '3': 'घ',
  'ª': 'ङ',
  'r': 'च',
  '5': 'छ',
  'h': 'ज',
  '´': 'झ',
  '`': 'ञ',
  '6': 'ट',
  '7': 'ठ',
  '8': 'ड',
  '9': 'ढ',
  '0f': 'ण',
  't': 'त',
  'y': 'थ',
  'b': 'द',
  'w': 'ध',
  'g': 'न',
  'k': 'प',
  'km': 'फ',
  'a': 'ब',
  'e': 'भ',
  'd': 'म',
  'o': 'य',
  '/': 'र',
  'n': 'ल',
  'j': 'व',
  'z': 'श',
  'if': 'ष',
  ';': 'स',
  'x': 'ह',
  'If': 'क्ष',
  'q': 'त्र',

  // Vowels & Matras
  'c': 'अ',
  'cf': 'आ',
  'O': 'इ',
  'O{': 'ई',
  'p': 'उ',
  'pm': 'ऊ',
  'P': 'ए',
  'P]': 'ऐ',
  'cf]': 'ओ',
  'cf}': 'औ',
  'c+': 'अं',
  'C': 'ऋ',
  'f': 'ा',
  'l': 'ि',
  'L': 'ी',
  "'": 'ु',
  '"': 'ू',
  ']': 'े',
  '}': 'ै',
  'f]': 'ो',
  'f}': 'ौ',
  '+': 'ं',
  'F': 'ँ',
  '\\': '्',
  '~': '।',

  // Half consonants
  'S': 'क्',
  'V': 'ख्',
  'U': 'ग्',
  '£': 'घ्',
  'R': 'च्',
  'H': 'ज्',
  '´\\': 'झ्',
  'T': 'त्',
  'Y': 'थ्',
  'B': 'द्',
  'W': 'ध्',
  'G': 'न्',
  'K': 'प्',
  'A': 'ब्',
  'E': 'भ्',
  'D': 'म्',
  'O\\': 'य्',
  'N': 'ल्',
  'J': 'व्',
  'Z': 'श्',
  'i': 'ष्',
  ':': 'स्',
  'X': 'ह्',
  'I': 'क्ष्',
  'Q': 'त्र्',

  // Special conjuncts / symbols commonly used in Preeti PDFs
  '§': 'ट्ट',
  '¨': 'ड्ड',
  '©': 'ड्ढ',
  'ª\\': 'ङ्',
  '¬': 'द्ध',
  '­': 'द्ध',
  '®': 'द्र',
  '°': 'ठ्ठ',
  '±': 'द्भ',
  '²': 'द्द',
  '³': 'द्ध',
  'µ': 'ध्र',
  '¶': 'क्ष',
  '·': 'द्ग',
  '¸': 'ङ्ग',
  '¹': 'ट्ट',
  'º': 'ड्ड',
  '»': 'द्र',
  '¼': 'क्',
  '½': 'ङ्क',
  '¾': 'ङ्ख',
  '¿': 'रु',
  'À': 'रू',
  'Á': 'हृ',
  'Â': 'ह्म',
  'Ã': 'ह्य',
  'Ä': 'ह्ल',
  'Å': 'ह्व',
  'Æ': 'ज्ञ',
  'Ç': 'श्र',
  'È': 'क्त',
  'É': 'क्र',
  'Ê': 'ग्र',
  'Ë': 'घ्न',
  'Ì': 'ट्र',
  'Í': 'ठ्र',
  'Î': 'ड्र',
  'Ï': 'ढ्र',
  'Ð': 'त',
  'Ñ': 'त्त',
  'Ò': 'त्र',
  'Ó': 'द्व',
  'Ô': 'द्ध',
  'Õ': 'प्र',
  'Ö': 'फ्र',
  '×': 'ब्र',
  'Ø': 'भ्र',
  'Ù': 'म्र',
  'Ú': 'व',
  'Û': 'श्र',
  'Ü': 'ह्र',
  'Ý': 'द्य',
  'Þ': 'क्ष',
  'ß': 'द्ध',
  'à': 'त्त्',
  'á': 'द्म',
  'â': 'दृ',
  'ã': 'न्न',
  'ä': 'प',
  'å': 'द्ध',
  'æ': 'ट्ट',
  'ç': 'द्ध',
  'è': 'ह्न',
  'é': 'क्र',
  'ê': 'त्र',
  'ë': 'श्र',
  'ì': 'क्त',
  'í': 'द्ग',
  'î': 'द्य',
  'ï': 'द्ध',
  'ð': 'ह',
  'ñ': 'ट्ट',
  'ò': 'त्र',
  'ó': 'हृ',
  'ô': 'ड्ड',
  'õ': 'श्र',
  'ö': 'द्य',
  '÷': 'श्र',
  'ø': 'द्ब',
  'ù': 'क्',
  'ú': 'त्त',
  'û': 'प्र',
  'ü': 'ब्र',
  'ý': 'भ्र',
  'þ': 'त्र',
  'ÿ': 'द्र',
  '|': '्र',
  '{': 'र्',
  '[': 'ृ',
  '.': '।',
  ',': ',',
  '?': 'रु',
  '=': '.',
  '-': '-',
  '(': '(',
  ')': ')',
  '>': '>',
  '<': '<',
  '!': '!',
  '@': '@',
  '#': '#',
  '$': '$',
  '%': '%',
  '^': 'ँ',
  '&': 'ण्',
  '*': 'ं',
  '_': '_',
};

// Sort keys longest-first for greedy replacement (single pass handles 2-3 char sequences like cf], f}, km, 0f, If, O{).
const PREETI_MULTI_CHAR_KEYS = Object.keys(PREETI_MAP)
  .filter((key) => key.length > 1)
  .sort((a, b) => b.length - a.length);

// Devanagari consonant range (plus conjunct/vowel-killer) used for reordering `ि` (l) and reph `र्` ({).
const DEVANAGARI_CONSONANT_RE = /[\u0915-\u0939\u0958-\u095F]/u;
const DEVANAGARI_VIRAMA = '\u094D';
const DEVANAGARI_I_MATRA = '\u093F';
const DEVANAGARI_REPH = '\u0930\u094D';

/**
 * Returns true if the given string already contains Unicode Devanagari characters.
 */
export const hasDevanagariUnicode = (text: string): boolean => DEVANAGARI_RANGE_PATTERN.test(text);

/**
 * Returns true if a PDF font name or CSS font-family matches a known legacy Nepali font.
 */
export const isLegacyNepaliFontName = (fontName?: string): boolean => {
  if (!fontName) return false;
  return LEGACY_NEPALI_FONT_NAME_PATTERN.test(fontName);
};

/**
 * Heuristic check for raw text that looks like Preeti/Kantipur legacy Nepali encoding
 * (not Unicode Devanagari, not standard English prose).
 */
export const looksLikeLegacyNepaliText = (text: string): boolean => {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length < 2) return false;
  if (hasDevanagariUnicode(trimmed)) return false;

  // Classic Preeti-only extended glyphs / punctuation markers appearing alongside ASCII letters.
  const preetiSymbolMatches = (trimmed.match(/[fOlL\]\}~§¨©ª¬®°±²³´µ¶·¸¹º»¼½¾¿ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÑÒÓÔÕÖ×ØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõö÷øùúûüýþÿ\{]/g) || []).length;
  const asciiLetters = (trimmed.match(/[A-Za-z]/g) || []).length;

  // Presence of distinctive Preeti-only Latin-1 characters (e.g. ´, ª, §, ¿, À, etc.)
  if (/[ª´§¨©¬®°±²³µ¶·¸¹º»¼½¾¿ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÑÒÓÔÕÖ×ØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõö÷øùúûüýþÿ]/.test(trimmed)) {
    return true;
  }

  // Distinct Preeti vowel-sign / danda patterns that almost never occur in English words.
  if (/[A-Za-z](?:f\]|f\}|cf|O\{|km|0f|If)[A-Za-z]?/.test(trimmed)) {
    return true;
  }

  // Words ending in `=` (Preeti period/danda) or containing `{` / `}` inside words.
  if (/[A-Za-z][\]\}][A-Za-z]|[A-Za-z]\{/.test(trimmed) && preetiSymbolMatches >= 2 && asciiLetters >= 1) {
    return true;
  }

  return false;
};

/**
 * Converts Preeti/Kantipur legacy Nepali encoded text to Unicode Devanagari.
 */
export const convertPreetiToUnicode = (input: string): string => {
  if (!input || hasDevanagariUnicode(input)) return input;

  // 1. Convert using greedy longest-match mapping (handle multi-char sequences first).
  let output = '';
  let i = 0;

  while (i < input.length) {
    let matched = false;

    for (const key of PREETI_MULTI_CHAR_KEYS) {
      if (input.startsWith(key, i)) {
        output += PREETI_MAP[key];
        i += key.length;
        matched = true;
        break;
      }
    }

    if (matched) continue;

    const ch = input[i];
    if (ch in PREETI_MAP) {
      output += PREETI_MAP[ch];
    } else {
      output += ch;
    }
    i += 1;
  }

  // 2. Reorder short `ि` (U+093F) which in Preeti precedes the consonant cluster:
  //    `ि` + (consonant + virama)* + consonant  ==>  (consonant + virama)* + consonant + `ि`
  output = output.replace(
    new RegExp(`${DEVANAGARI_I_MATRA}((?:${DEVANAGARI_CONSONANT_RE.source}${DEVANAGARI_VIRAMA})*${DEVANAGARI_CONSONANT_RE.source})`, 'gu'),
    '$1' + DEVANAGARI_I_MATRA,
  );

  // 3. Reorder reph `{` (`र्`) which in Preeti follows the consonant + matra:
  //    (consonant + virama)* + consonant + [vowel sign] + `र्`  ==>  `र्` + (consonant + virama)* + consonant + [vowel sign]
  output = output.replace(
    new RegExp(`((?:${DEVANAGARI_CONSONANT_RE.source}${DEVANAGARI_VIRAMA})*${DEVANAGARI_CONSONANT_RE.source}[\u093E-\u094C\u0901-\u0903]?)${DEVANAGARI_REPH}`, 'gu'),
    DEVANAGARI_REPH + '$1',
  );

  // 4. Clean up rare double-virama or stray `ाे` / `ाै` / `अा` sequences.
  output = output
    .replace(/\u0905\u093E/gu, 'आ')
    .replace(/\u0906\u0947/gu, 'ओ')
    .replace(/\u0906\u0948/gu, 'औ')
    .replace(/\u093E\u0947/gu, 'ो')
    .replace(/\u093E\u0948/gu, 'ौ')
    .replace(/\u094D\u094D+/gu, '\u094D');

  return output;
};

/**
 * Normalizes Nepali text for selection, copy, speech, and dictionary lookup:
 * converts legacy Preeti/Kantipur text to Unicode when detected either by font name
 * or by text heuristics.
 */
export const normalizeNepaliTextToUnicode = (text: string, options?: { forceLegacy?: boolean }): string => {
  if (!text) return text;
  if (hasDevanagariUnicode(text)) return text;
  if (options?.forceLegacy || looksLikeLegacyNepaliText(text)) {
    return convertPreetiToUnicode(text);
  }
  return text;
};
