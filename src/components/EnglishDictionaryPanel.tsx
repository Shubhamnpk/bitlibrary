import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, BookOpenText, Loader2, Search, Volume2 } from 'lucide-react';
import { fetchDictionaryEntries, getDictionaryLanguageForQuery, type DictionaryEntry } from '@/services/dictionaryLookupService';
import { fetchEnglishWordsByLetter } from '@/services/englishDictionaryService';
import { fetchNepaliLettersMeta, fetchNepaliWordsByLetter } from '@/services/nepaliDictionaryService';

const SAMPLE_WORD = 'hello';
const QUICK_WORDS = ['hello', 'knowledge', 'river', 'पुस्तक', 'ज्ञान', 'नदी'];

const ENGLISH_VOWELS = ['A', 'E', 'I', 'O', 'U'];
const ENGLISH_CONSONANTS = ['B', 'C', 'D', 'F', 'G', 'H', 'J', 'K', 'L', 'M', 'N', 'P', 'Q', 'R', 'S', 'T', 'V', 'W', 'X', 'Y', 'Z'];

const NEPALI_VOWELS = ['अ', 'आ', 'इ', 'ई', 'उ', 'ऊ', 'ऋ', 'ए', 'ऐ', 'ओ', 'औ', 'अँ', 'अं', 'अः'];
const NEPALI_CONSONANTS = [
  'क', 'ख', 'ग', 'घ', 'ङ',
  'च', 'छ', 'ज', 'झ', 'ञ',
  'ट', 'ठ', 'ड', 'ढ', 'ण',
  'त', 'थ', 'द', 'ध', 'न',
  'प', 'फ', 'ब', 'भ', 'म',
  'य', 'र', 'ल', 'व',
  'श', 'ष', 'स', 'ह',
  'क्ष', 'त्र', 'ज्ञ', 'श्र', 'ॐ',
];

const INITIAL_BROWSE_LIMIT = 48;

interface EnglishDictionaryPanelProps {
  className?: string;
  eyebrow?: string;
  heading?: string;
  description?: string;
  initialWord?: string;
  autoFocus?: boolean;
  hero?: boolean;
  showBrowseByLetter?: boolean;
}

const EnglishDictionaryPanel: React.FC<EnglishDictionaryPanelProps> = ({
  className = '',
  eyebrow = 'English Definitions',
  heading = 'Look up an English word.',
  description = 'Search English definitions or Nepali words in Devanagari script.',
  initialWord = SAMPLE_WORD,
  autoFocus = false,
  hero = false,
  showBrowseByLetter = false,
}) => {
  const [word, setWord] = useState(initialWord);
  const [entries, setEntries] = useState<DictionaryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [error, setError] = useState('');
  const [browseLanguage, setBrowseLanguage] = useState<'english' | 'nepali'>('english');
  const [selectedLetter, setSelectedLetter] = useState<string | null>(null);
  const [browseWords, setBrowseWords] = useState<string[]>([]);
  const [browseLoading, setBrowseLoading] = useState(false);
  const [browseError, setBrowseError] = useState('');
  const [browseFilter, setBrowseFilter] = useState('');
  const [browseLimit, setBrowseLimit] = useState(INITIAL_BROWSE_LIMIT);
  const [nepaliLetterCounts, setNepaliLetterCounts] = useState<Record<string, number>>({});
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);
  const browseControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (autoFocus) {
      inputRef.current?.focus();
    }

    if (showBrowseByLetter) {
      void fetchNepaliLettersMeta().then(({ counts, prefixCounts }) => {
        setNepaliLetterCounts({ ...counts, ...prefixCounts });
      });
    }

    return () => {
      audioRef.current?.pause();
      browseControllerRef.current?.abort();
    };
  }, [autoFocus, showBrowseByLetter]);

  const handleSelectLetter = async (language: 'english' | 'nepali', letter: string) => {
    browseControllerRef.current?.abort();
    const controller = new AbortController();
    browseControllerRef.current = controller;

    setBrowseLanguage(language);
    setSelectedLetter(letter);
    setBrowseFilter('');
    setBrowseLimit(INITIAL_BROWSE_LIMIT);
    setBrowseLoading(true);
    setBrowseError('');

    try {
      const words = language === 'nepali'
        ? await fetchNepaliWordsByLetter(letter, controller.signal)
        : await fetchEnglishWordsByLetter(letter, controller.signal);
      if (controller.signal.aborted) return;
      setBrowseWords(words);
    } catch {
      if (controller.signal.aborted) return;
      setBrowseWords([]);
      setBrowseError('Could not load words for this letter right now.');
    } finally {
      if (!controller.signal.aborted) {
        setBrowseLoading(false);
      }
    }
  };

  const handleBrowseLanguageChange = (language: 'english' | 'nepali') => {
    if (language === browseLanguage) return;
    browseControllerRef.current?.abort();
    setBrowseLanguage(language);
    setSelectedLetter(null);
    setBrowseWords([]);
    setBrowseFilter('');
    setBrowseError('');
    setBrowseLimit(INITIAL_BROWSE_LIMIT);
  };

  const handleBrowseWordClick = (nextWord: string) => {
    setWord(nextWord);
    void lookupWord(nextWord);
    resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const filteredBrowseWords = browseFilter.trim()
    ? browseWords.filter((item) => item.toLowerCase().includes(browseFilter.trim().toLowerCase()))
    : browseWords;
  const visibleBrowseWords = filteredBrowseWords.slice(0, browseLimit);
  const hasMoreBrowseWords = filteredBrowseWords.length > browseLimit;
  const activeVowels = browseLanguage === 'nepali' ? NEPALI_VOWELS : ENGLISH_VOWELS;
  const activeConsonants = browseLanguage === 'nepali' ? NEPALI_CONSONANTS : ENGLISH_CONSONANTS;

  const lookupWord = async (nextWord: string) => {
    const trimmed = nextWord.trim();
    if (!trimmed) return;
    const language = getDictionaryLanguageForQuery(trimmed);
    if (!language) {
      setEntries([]);
      setHasSearched(true);
      setError('Enter an English word or a Nepali word in Devanagari script.');
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError('');
    setHasSearched(true);

    try {
      setEntries(await fetchDictionaryEntries(trimmed, controller.signal));
    } catch {
      setError('Dictionary lookup is unavailable right now.');
      setEntries([]);
    } finally {
      setLoading(false);
    }
  };

  const handleLookup = (event?: React.FormEvent) => {
    event?.preventDefault();
    void lookupWord(word);
  };

  const handleQuickWord = (nextWord: string) => {
    setWord(nextWord);
    void lookupWord(nextWord);
  };

  const playAudio = (audioUrl: string) => {
    audioRef.current?.pause();
    audioRef.current = new Audio(audioUrl);
    void audioRef.current.play();
  };

  return (
    <section className={`${hero ? 'py-2 md:py-4' : 'rounded-2xl border border-bit-border bg-bit-panel/25 p-5 md:p-6'} ${className}`}>
      <div className={`flex flex-col gap-4 ${hero ? 'items-center text-center' : 'sm:flex-row sm:items-start sm:justify-between'}`}>
        <div className={`flex items-start gap-3 ${hero ? 'max-w-3xl flex-col items-center' : ''}`}>
          <div className={`flex shrink-0 items-center justify-center border border-bit-accent/15 bg-bit-accent/10 text-bit-accent ${hero ? 'h-12 w-12 rounded-2xl' : 'h-11 w-11 rounded-xl'}`}>
            <BookOpenText size={20} />
          </div>
          <div>
            <p className="text-[10px] font-mono font-bold uppercase tracking-[0.24em] text-bit-accent">{eyebrow}</p>
            <h2 className={`mt-2 font-display font-bold text-bit-text ${hero ? 'text-4xl leading-tight md:text-6xl' : 'text-2xl'}`}>{heading}</h2>
            <p className={`mt-2 leading-7 text-bit-muted ${hero ? 'text-base md:text-lg' : 'text-sm'}`}>
              {description}
            </p>
          </div>
        </div>
        {!hero && (
          <a
            href="https://shubhamnpk.github.io/yoshabdakosh/openapi.yaml"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex w-fit items-center gap-2 rounded-full border border-bit-border bg-bit-bg/35 px-3 py-1.5 text-[10px] font-mono uppercase tracking-[0.18em] text-bit-muted transition-colors hover:border-bit-accent/35 hover:text-bit-accent"
          >
            API example
          </a>
        )}
      </div>

      <form onSubmit={handleLookup} className={`mx-auto flex flex-col gap-2.5 sm:flex-row sm:items-center ${hero ? 'mt-8 max-w-2xl' : 'mt-5'}`}>
        <label htmlFor="english-dictionary-word" className="sr-only">Dictionary word</label>
        <div className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-xl border border-bit-border bg-bit-panel/35 px-3.5 transition-colors focus-within:border-bit-accent/60 ${hero ? 'h-12' : 'h-10'}`}>
          <Search size={hero ? 18 : 16} className="shrink-0 text-bit-accent" />
          <input
            ref={inputRef}
            id="english-dictionary-word"
            type="search"
            value={word}
            onChange={(event) => setWord(event.target.value)}
            placeholder="Try hello, पुस्तक, नदी..."
            className={`min-w-0 flex-1 bg-transparent text-bit-text outline-none placeholder:text-bit-muted/55 ${hero ? 'text-base' : 'text-sm'}`}
          />
        </div>
        <button
          type="submit"
          disabled={loading || word.trim().length === 0}
          className={`inline-flex items-center justify-center gap-2 rounded-xl bg-bit-accent px-5 text-[10px] font-mono font-bold uppercase tracking-[0.18em] text-white transition-all hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 ${hero ? 'h-12' : 'h-10'}`}
        >
          {loading ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
          Search
        </button>
      </form>

      <div className={`mt-3 flex flex-wrap gap-2 ${hero ? 'justify-center' : ''}`}>
        {QUICK_WORDS.map((quickWord) => (
          <button
            key={quickWord}
            type="button"
            onClick={() => handleQuickWord(quickWord)}
            className="rounded-full border border-bit-border bg-bit-bg/30 px-3 py-1.5 text-[10px] font-mono uppercase tracking-[0.16em] text-bit-muted transition-all hover:border-bit-accent/35 hover:text-bit-accent"
          >
            {quickWord}
          </button>
        ))}
      </div>

      <div ref={resultsRef} className={`mx-auto mt-8 border-t border-bit-border/70 pt-6 ${hero ? 'max-w-3xl' : ''}`}>
        {error ? (
          <div className="flex gap-3 text-sm leading-7 text-red-400">
            <AlertCircle size={17} className="mt-1 shrink-0" />
            <span>{error}</span>
          </div>
        ) : loading ? (
          <div className="flex min-h-24 items-center justify-center gap-3 text-sm text-bit-muted">
            <Loader2 size={18} className="animate-spin text-bit-accent" />
            Searching dictionary...
          </div>
        ) : entries.length > 0 ? (
          <div className="divide-y divide-bit-border/70">
            {entries.map((entry, entryIndex) => (
              <article key={`${entry.word}-${entryIndex}`} className="py-5 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="text-2xl font-display font-bold text-bit-text sm:text-3xl">{entry.word}</h3>
                    {entry.audio && (
                      <button
                        type="button"
                        onClick={() => playAudio(entry.audio as string)}
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-bit-border bg-bit-bg/35 text-bit-muted transition-colors hover:border-bit-accent/35 hover:text-bit-accent"
                        aria-label={`Play pronunciation for ${entry.word}`}
                        title="Play pronunciation"
                      >
                        <Volume2 size={15} />
                      </button>
                    )}
                    {entry.phonetic && (
                      <p className="font-mono text-xs text-bit-muted">{entry.phonetic}</p>
                    )}
                  </div>
                  <span className="rounded-full border border-bit-accent/20 bg-bit-accent/10 px-2.5 py-1 text-[10px] font-mono font-bold uppercase tracking-[0.16em] text-bit-accent">
                    {entry.language === 'nepali' ? 'नेपाली' : 'English'}
                  </span>
                </div>

                <div className="mt-5 space-y-5">
                  {entry.meanings.map((meaning, meaningIndex) => (
                    <section key={`${meaning.partOfSpeech}-${meaningIndex}`} className="border-t border-bit-border/70 pt-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-bit-accent/10 px-2 py-0.5 text-[11px] font-mono font-bold uppercase tracking-[0.14em] text-bit-accent">
                          {meaning.partOfSpeech}
                        </span>
                        {meaning.etymology && (
                          <span className="text-xs text-bit-muted">Origin: {meaning.etymology}</span>
                        )}
                      </div>
                      <ol className="mt-3 space-y-3">
                        {meaning.definitions.map((definition, index) => (
                          <li key={`${definition.definition}-${index}`} className="flex items-start gap-3 text-sm leading-7 text-bit-muted">
                            <span className="mt-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-bit-accent/25 bg-bit-accent/10 font-mono text-[10px] font-bold text-bit-accent tabular-nums">
                              {index + 1}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="text-bit-text">{definition.definition}</p>
                              {definition.example && (
                                <p className="mt-1.5 border-l-2 border-bit-accent/30 pl-3 text-xs italic leading-6 text-bit-muted">
                                  &ldquo;{definition.example}&rdquo;
                                </p>
                              )}
                              {definition.synonyms.length > 0 && (
                                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                  <span className="mr-1 text-[10px] font-mono uppercase tracking-[0.16em] text-bit-muted/80">Synonyms:</span>
                                  {definition.synonyms.slice(0, 6).map((synonym) => (
                                    <button
                                      key={synonym}
                                      type="button"
                                      onClick={() => handleQuickWord(synonym)}
                                      className="rounded-full border border-bit-border bg-bit-bg/40 px-2.5 py-0.5 text-xs text-bit-text transition-colors hover:border-bit-accent/40 hover:text-bit-accent"
                                    >
                                      {synonym}
                                    </button>
                                  ))}
                                </div>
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
        ) : hasSearched ? (
          <div className="flex min-h-32 flex-col justify-center rounded-xl border border-dashed border-bit-border px-4 py-8 text-center">
            <p className="text-[10px] font-mono uppercase tracking-[0.22em] text-bit-muted">No definition found</p>
            <p className="mt-2 text-sm leading-7 text-bit-muted">Try another English word or Nepali word in Devanagari script.</p>
          </div>
        ) : (
          <div className="flex min-h-32 flex-col justify-center rounded-xl border border-dashed border-bit-border px-4 py-8 text-center">
            <p className="text-[10px] font-mono uppercase tracking-[0.22em] text-bit-muted">Try it here</p>
            <p className="mt-2 text-sm leading-7 text-bit-muted">Search a word to get definitions from the matching dictionary API.</p>
          </div>
        )}
      </div>

      {showBrowseByLetter && (
        <div className={`mx-auto mt-10 border-t border-bit-border/70 pt-8 ${hero ? 'max-w-3xl' : ''}`}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[10px] font-mono font-bold uppercase tracking-[0.22em] text-bit-accent">Browse by letter</p>
              <p className="mt-1 text-sm text-bit-muted">
                {browseLanguage === 'nepali'
                  ? 'Explore Nepali words by स्वरवर्ण (vowels) and व्यञ्जनवर्ण (consonants).'
                  : 'Explore English words by vowels and consonants.'}
              </p>
            </div>
            <div className="inline-flex w-fit rounded-xl border border-bit-border bg-bit-panel/40 p-1">
              <button
                type="button"
                onClick={() => handleBrowseLanguageChange('english')}
                className={`rounded-lg px-3.5 py-1.5 text-[11px] font-mono font-bold uppercase tracking-[0.14em] transition-all ${browseLanguage === 'english' ? 'bg-bit-accent text-white shadow-sm' : 'text-bit-muted hover:text-bit-text'}`}
                aria-pressed={browseLanguage === 'english'}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => handleBrowseLanguageChange('nepali')}
                className={`rounded-lg px-3.5 py-1.5 text-[11px] font-mono font-bold uppercase tracking-[0.14em] transition-all ${browseLanguage === 'nepali' ? 'bg-bit-accent text-white shadow-sm' : 'text-bit-muted hover:text-bit-text'}`}
                aria-pressed={browseLanguage === 'nepali'}
              >
                नेपाली
              </button>
            </div>
          </div>

          <div className="mt-5 space-y-4">
            <div>
              <p className="mb-2 text-[10px] font-mono font-bold uppercase tracking-[0.2em] text-bit-muted">
                {browseLanguage === 'nepali' ? 'स्वरवर्ण · Vowels' : 'Vowels'}
              </p>
              <div className="flex flex-wrap gap-2">
                {activeVowels.map((letter) => {
                  const isActive = selectedLetter === letter;
                  const count = browseLanguage === 'nepali' ? nepaliLetterCounts[letter] : undefined;
                  return (
                    <button
                      key={`${browseLanguage}-v-${letter}`}
                      type="button"
                      onClick={() => void handleSelectLetter(browseLanguage, letter)}
                      title={typeof count === 'number' ? `${letter} · ${count.toLocaleString()} words` : letter}
                      className={`inline-flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-xl border px-3 text-sm font-semibold transition-all ${isActive ? 'border-bit-accent bg-bit-accent text-white shadow-sm' : 'border-bit-border bg-bit-panel/35 text-bit-text hover:border-bit-accent/45 hover:text-bit-accent'}`}
                      aria-pressed={isActive}
                    >
                      <span>{letter}</span>
                      {typeof count === 'number' && (
                        <span className={`font-mono text-[9px] tabular-nums ${isActive ? 'text-white/80' : 'text-bit-muted/70'}`}>
                          {count >= 1000 ? `${(count / 1000).toFixed(1)}k` : count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="mb-2 text-[10px] font-mono font-bold uppercase tracking-[0.2em] text-bit-muted">
                {browseLanguage === 'nepali' ? 'व्यञ्जनवर्ण · Consonants' : 'Consonants'}
              </p>
              <div className="flex flex-wrap gap-2">
                {activeConsonants.map((letter) => {
                  const isActive = selectedLetter === letter;
                  const count = browseLanguage === 'nepali' ? nepaliLetterCounts[letter] : undefined;
                  return (
                    <button
                      key={`${browseLanguage}-c-${letter}`}
                      type="button"
                      onClick={() => void handleSelectLetter(browseLanguage, letter)}
                      title={typeof count === 'number' ? `${letter} · ${count.toLocaleString()} words` : letter}
                      className={`inline-flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-xl border px-3 text-sm font-semibold transition-all ${isActive ? 'border-bit-accent bg-bit-accent text-white shadow-sm' : 'border-bit-border bg-bit-panel/35 text-bit-text hover:border-bit-accent/45 hover:text-bit-accent'}`}
                      aria-pressed={isActive}
                    >
                      <span>{letter}</span>
                      {typeof count === 'number' && (
                        <span className={`font-mono text-[9px] tabular-nums ${isActive ? 'text-white/80' : 'text-bit-muted/70'}`}>
                          {count >= 1000 ? `${(count / 1000).toFixed(1)}k` : count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {selectedLetter && (
            <div className="mt-6 border-t border-bit-border/70 pt-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm font-semibold text-bit-text">
                  Words starting with <span className="rounded-md bg-bit-accent/15 px-2 py-0.5 text-bit-accent">{selectedLetter}</span>
                  {!browseLoading && (
                    <span className="ml-2 font-mono text-[10px] uppercase tracking-[0.16em] text-bit-muted">
                      ({filteredBrowseWords.length})
                    </span>
                  )}
                </p>
                {browseWords.length > 0 && (
                  <div className="flex items-center gap-2 rounded-xl border border-bit-border bg-bit-panel/30 px-3 py-1.5">
                    <Search size={13} className="shrink-0 text-bit-muted" />
                    <input
                      type="search"
                      value={browseFilter}
                      onChange={(event) => {
                        setBrowseFilter(event.target.value);
                        setBrowseLimit(INITIAL_BROWSE_LIMIT);
                      }}
                      placeholder={`Filter ${selectedLetter} words...`}
                      className="w-40 bg-transparent text-xs text-bit-text outline-none placeholder:text-bit-muted/60 sm:w-48"
                    />
                  </div>
                )}
              </div>

              {browseError ? (
                <div className="mt-4 flex gap-2 text-sm text-red-400">
                  <AlertCircle size={16} className="mt-0.5 shrink-0" />
                  <span>{browseError}</span>
                </div>
              ) : browseLoading ? (
                <div className="mt-4 flex min-h-24 items-center justify-center gap-2.5 text-sm text-bit-muted">
                  <Loader2 size={16} className="animate-spin text-bit-accent" />
                  Loading {selectedLetter} words...
                </div>
              ) : visibleBrowseWords.length > 0 ? (
                <>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {visibleBrowseWords.map((item) => (
                      <button
                        key={item}
                        type="button"
                        onClick={() => handleBrowseWordClick(item)}
                        className="rounded-full border border-bit-border bg-bit-panel/35 px-3 py-1.5 text-xs font-medium text-bit-text transition-all hover:border-bit-accent/45 hover:bg-bit-accent/10 hover:text-bit-accent"
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                  {hasMoreBrowseWords && (
                    <button
                      type="button"
                      onClick={() => setBrowseLimit((current) => current + 60)}
                      className="mt-4 inline-flex items-center justify-center rounded-xl border border-bit-border bg-bit-panel/30 px-4 py-2 text-[10px] font-mono font-bold uppercase tracking-[0.18em] text-bit-muted transition-all hover:border-bit-accent/40 hover:text-bit-accent"
                    >
                      Show more ({filteredBrowseWords.length - browseLimit} remaining)
                    </button>
                  )}
                </>
              ) : (
                <p className="mt-4 rounded-xl border border-dashed border-bit-border px-4 py-6 text-center text-sm text-bit-muted">
                  No words found for &ldquo;{browseFilter || selectedLetter}&rdquo;.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};

export default EnglishDictionaryPanel;
