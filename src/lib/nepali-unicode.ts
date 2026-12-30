/**
 * Legacy Nepali text is font-specific, not a phonetic transliteration.
 * Character assignments cross-checked against nepali-fonts' MIT-licensed
 * converter (pinned reference in docs/nepali-encoding.md). The conversion
 * pipeline below is BitLibrary's own implementation.
 */
export type LegacyNepaliEncoding = 'preeti' | 'kantipur' | 'sagarmatha' | 'himali' | 'gorkhapatra';

const DEVANAGARI = /[\u0900-\u097F\uA8E0-\uA8FF\u{11B00}-\u{11B5F}]/u;
export const hasDevanagariUnicode = (text: string): boolean => DEVANAGARI.test(text);

export const getLegacyNepaliEncoding = (fontName?: string): LegacyNepaliEncoding | null => {
  const name = (fontName || '').toLowerCase().replace(/[\s_+.-]+/g, '');
  if (/gorkhapatra|nayanepal|ganess|himalayaboldgopa/.test(name)) return 'gorkhapatra';
  if (/fontasy|himalb|himali/.test(name)) return 'himali';
  if (name.includes('kantipur')) return 'kantipur';
  if (name.includes('sagarmatha')) return 'sagarmatha';
  if (name.includes('preeti')) return 'preeti';
  return null;
};

export const isLegacyNepaliFontName = (fontName?: string): boolean => getLegacyNepaliEncoding(fontName) !== null;

// Shared keyboard positions. Digits here are legacy consonant codes; the
// shifted number row contains Devanagari digits, except in Fontasy Himali.
const BASE: Record<string, string> = {
  s:'क', v:'ख', u:'ग', '3':'घ', 'ª':'ङ', r:'च', '5':'छ', h:'ज', '´':'झ', '`':'ञ',
  '6':'ट', '7':'ठ', '8':'ड', '9':'ढ', '0':'ण्', t:'त', y:'थ', b:'द', w:'ध', g:'न',
  k:'प', a:'ब', e:'भ', d:'म', o:'य', '/':'र', n:'ल', j:'व', z:'श', i:'ष्', ';':'स', x:'ह',
  '1':'ज्ञ', '2':'द्द', '4':'द्ध', q:'त्र', Q:'त्त', B:'द्य', '>':'श्र',
  c:'अ', O:'इ', p:'उ', P:'ए', C:'ऋ', f:'ा', l:'ि', L:'ी', "'":'ु', '"':'ू',
  ']':'े', '}':'ै', '[':'ृ', '+':'ं', F:'ँ', M:'ः', '\\':'्', '|':'्र', '{':'\uE000',
  S:'क्', V:'ख्', U:'ग्', '£':'घ्', R:'च्', H:'ज्', T:'त्', Y:'थ्', W:'ध्',
  G:'न्', K:'प्', A:'ब्', E:'भ्', D:'म्', N:'ल्', J:'व्', Z:'श्', ':':'स्', X:'ह्', I:'क्ष्',
  '~':'ञ्', '!':'१', '@':'२', '#':'३', '$':'४', '%':'५', '^':'६', '&':'७', '*':'८', '(':'९', ')':'०',
  '-':'(', '_':')', '=':'.', '.':'।', ',':',', '<':'?', '?':'रु',
  '§':'ट्ट', '¢':'द्घ', '¤':'झ्', '¥':'र्\u200d', '¡':'ज्ञ्', '«':'्र', '°':'ङ्ढ',
  '±':'+', '¶':'ठ्ठ', '¿':'रू', 'Å':'हृ', '©':'र', 'Ë':'ङ्ग', 'Ì':'न्न', 'Í':'ङ्क', 'Î':'ङ्ख',
  'Ò':'¨', 'Ö':'=', '×':'×', 'Ø':'्य', 'Ù':';', 'Û':'!', 'Ü':'%', 'Ý':'ट्ठ',
  'ß':'द्म', 'å':'द्व', 'ç':'ॐ', '÷':'/', 'ì':'त्त्',
  '„':'ध्र', 'ˆ':'फ्', '‰':'झ्', '‹':'ङ्घ', '•':'ड्ड', '˜':'ऽ', '›':'द्र',
  'æ':'“', 'Æ':'”', '…':'‘', 'Ú':'’', '‘':'ॅ',
};

const KANTIPUR = {
  ...BASE, F:'ा', X:'हृ', '†':'!', '‹':'ङ्ग', 'Œ':'त्त्', '“':'ँ', '™':'र', '›':'ऽ', 'œ':'त्र्',
  '¨':'ङ्ग', '¬':'…', '\u00ad':'(', '®':'र', 'µ':'र', 'º':'फ्', 'Â':'र', 'È':'ष', 'Î':'फ्', 'Ï':'फ्', 'Ô':'क्ष', 'ø':'य्',
};

const SAGARMATHA = {
  ...BASE, '‚':')', 'ƒ':'द्र', '„':'्', '†':';', '‡':'े', 'ˆ':'ृ', 'Š':'र्', '‹':'ै', 'Œ':'त्त्', 'œ':'त्र्',
  '‘':'‘', '’':'’', '“':'ँ', '”':'”', '¤':'!', '¬':'ु', '\u00ad':'(', '®':'र', '°':'ङ्क',
  'µ':'झ', '·':'ङ्ग', '¸':'ड्ड', 'Å':'फ', 'Ç':'फ्', 'È':'ष', 'É':'स', 'Ò':'ू', 'Ô':'क्ष', 'Ù':'ह',
  'Þ':'ह्', 'è':'द्भ', 'ø':'य्',
};

const HIMALI = {
  ...BASE, '0':'०', '1':'१', '2':'२', '3':'३', '4':'४', '5':'५', '6':'६', '7':'७', '8':'८', '9':'९',
  '!':'ज्ञ', '@':'द्द', '#':'घ', '$':'द्ध', '%':'छ', '^':'ट', '&':'ठ', '*':'ड', '(':'ढ', ')':'ण्',
  '~':'ञ', '`':'ञ्', F:'ा', X:'हृ', '¤':'ँ', '\u00ad':'(', '®':'+', '°':'ङ्क', '»':'',
  'Ñ':'ङ', 'Ò':'ू', 'Ô':'क्ष', 'Ù':'ह', 'Ú':'ु', 'é':'ङ्ग', 'í':'ष', 'ø':'य्', 'ú':'ू',
};

const MAPS: Record<LegacyNepaliEncoding, Record<string, string>> = {
  preeti: BASE,
  kantipur: KANTIPUR,
  sagarmatha: SAGARMATHA,
  himali: HIMALI,
  gorkhapatra: { ...BASE, 'ƒ':'र', '‚':'स्', '„':'।', '†':'्', 'Œ':'त्त्', 'œ':'त्र्' },
};

// Composite keystrokes and short-I/reph are visual-order encodings.
const MULTI: Record<string, string> = {
  'j|m':'क्र', 'cf]':'ओ', 'cf}':'औ', 'O{':'ई', 'P]':'ऐ', cf:'आ', pm:'ऊ', em:'झ',
  km:'फ', qm:'क्र', Qm:'क्त', If:'क्ष', 'f]':'ो', 'f}':'ौ', 'c+':'अं',
};
const MULTI_KEYS = Object.keys(MULTI).sort((a,b) => b.length - a.length);
const CONSONANT = '[\\u0915-\\u0939\\u0958-\\u095f]';
const CLUSTER = `(?:${CONSONANT}्[\\u200c\\u200d]?)*${CONSONANT}`;
const MARKS = '[\\u0900-\\u0903\\u093a-\\u094c\\u0951-\\u0957\\u0962\\u0963]*';
const I_BEFORE_CLUSTER = new RegExp(`ि(${CLUSTER})`, 'gu');
const REPH_AFTER_CLUSTER = new RegExp(`(${CLUSTER}${MARKS})\\uE000`, 'gu');
const MARK_BEFORE_HALANT = new RegExp(`([ाीुूृेैोौंःँ]+)(्${CLUSTER})`, 'gu');
const HALANT_BEFORE_MARK = new RegExp(`्([ाीुूृेैोौंःँ]+)(${CLUSTER})`, 'gu');
const CP1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';

const decodeLegacyToken = (input: string, encoding: LegacyNepaliEncoding): string => {
  // Preserve already-valid text, including quoted Unicode and join controls.
  if (hasDevanagariUnicode(input)) return input;
  const map = MAPS[encoding];
  const token = input.replace(/[\u0080-\u009f]/gu, ch => CP1252[ch.charCodeAt(0) - 0x80]);
  let result = '';
  for (let i = 0; i < token.length;) {
    const composite = MULTI_KEYS.find(key => token.startsWith(key, i));
    if (composite) { result += MULTI[composite]; i += composite.length; continue; }
    const ch = token[i++];
    result += map[ch] ?? ch;
  }
  return result
    .replace(/्ा/gu, '')
    .replace(I_BEFORE_CLUSTER, '$1ि')
    .replace(REPH_AFTER_CLUSTER, 'र्$1')
    .replace(/\uE000/gu, 'र्')
    .replace(MARK_BEFORE_HALANT, '$2$1')
    .replace(HALANT_BEFORE_MARK, '्$2$1')
    .replace(/([ंँ])([ािीुूृेैोौः]+)/gu, '$2$1')
    .replace(/([ँंेैुू्])\1+/gu, '$1')
    .replace(/ेा/gu, 'ाे').replace(/ैा/gu, 'ाै')
    .replace(/अाे/gu, 'ओ').replace(/अाै/gu, 'औ').replace(/अा/gu, 'आ')
    .replace(/एे/gu, 'ऐ').replace(/ाे/gu, 'ो').replace(/ाै/gu, 'ौ')
    .normalize('NFC');
};

export const convertLegacyNepaliToUnicode = (text: string, encoding: LegacyNepaliEncoding): string => {
  if (!text) return text;
  return text.split(/(\s+)/u).map(token => !token || /^\s+$/u.test(token) ? token : decodeLegacyToken(token, encoding)).join('');
};

export const convertPreetiToUnicode = (text: string): string => convertLegacyNepaliToUnicode(text, 'preeti');

/** Conservative fallback: ordinary accented Latin names/curly quotes alone
 * must not cause English or other languages to be converted. */
export const looksLikeLegacyNepaliText = (text: string): boolean => {
  if (!text || hasDevanagariUnicode(text)) return false;
  return /[A-Za-z][\]}{][A-Za-z]|[A-Za-z]f[\]}]|(?:^|\s)(?:cf[\]}]|O\{)(?=\s|$)/u.test(text)
    || /[ª´§¨¬®²³µ¶·¸º»¼½¾¿÷][A-Za-z]|[A-Za-z][ª´§¨¬®²³µ¶·¸º»¼½¾¿÷]/u.test(text)
    || /\b[a-z]+If[a-z]+\b|æ[A-Za-z][^\s]*Æ|…[A-Za-z][^\s]*Ú/u.test(text)
    || (text.match(/\b[a-z]+(?:km|0f)[a-z]+\b/g) || []).length >= 2;
};

export const normalizeNepaliTextToUnicode = (text: string, options?: { forceLegacy?: boolean; encoding?: LegacyNepaliEncoding }): string => {
  if (!text || hasDevanagariUnicode(text)) return text;
  if (options?.forceLegacy || options?.encoding || looksLikeLegacyNepaliText(text)) return convertLegacyNepaliToUnicode(text, options?.encoding || 'preeti');
  return text;
};
