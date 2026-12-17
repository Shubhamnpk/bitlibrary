export interface LinkableBook {
  id: string;
  title: string;
  author?: string;
  href?: string;
  aliases?: string[];
}

interface LinkTarget {
  text: string;
  lower: string;
  href: string;
}

const TITLE_ALIASES: Record<string, string[]> = {
  'gutenberg-11': ['Alice in Wonderland', "Alice's Adventures in Wonderland"],
  'gutenberg-1661': ['The Adventures of Sherlock Holmes', 'Adventures of Sherlock Holmes', 'Sherlock Holmes'],
  'gutenberg-74': ['The Adventures of Tom Sawyer', 'Adventures of Tom Sawyer', 'Tom Sawyer'],
  'gutenberg-55': ['The Wonderful Wizard of Oz', 'Wizard of Oz'],
  'gutenberg-174': ['The Picture of Dorian Gray', 'Picture of Dorian Gray', 'Dorian Gray'],
  'gutenberg-1065': ['The Raven and Other Poems', 'The Raven'],
};

export const getBookHref = (book: Pick<LinkableBook, 'id' | 'href'>): string => (
  book.href || `/book/${book.id}`
);

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const findMatching = (line: string, start: number, open: string, close: string): number => {
  let depth = 0;
  for (let i = start; i < line.length; i++) {
    if (line[i] === '\\') {
      i++;
      continue;
    }
    if (line[i] === open) depth++;
    else if (line[i] === close) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
};

export const buildBookLinkTargets = (content: string, books: LinkableBook[] = []): LinkTarget[] => {
  const targets = new Map<string, LinkTarget>();
  const add = (rawText: string, href: string) => {
    const text = rawText.replace(/\s+/g, ' ').trim();
    if (text.length < 2) return;
    const key = text.toLowerCase();
    if (!targets.has(key)) targets.set(key, { text, lower: key, href });
  };

  for (const book of books) {
    const href = getBookHref(book);
    add(book.title, href);
    for (const alias of book.aliases || []) add(alias, href);
    for (const alias of TITLE_ALIASES[book.id] || []) add(alias, href);
    const stripped = book.title.replace(/^(the|a|an)\s+/i, '');
    if (stripped !== book.title && stripped.split(/\s+/).length >= 2) add(stripped, href);
  }

  // Pull titles paired with gutenberg ids in tables and lists (for example the 50 books guide).
  for (const line of content.split('\n')) {
    const tokens = line.match(/\bgutenberg-\d+\b/g);
    if (!tokens) continue;
    const isTableRow = /^\s*\|/.test(line);
    const isListLine = /^\s*[-*]\s+/.test(line);
    if (!isTableRow && !isListLine) continue;
    const bold = line.match(/\*\*([^*]+)\*\*/);
    let title = bold ? bold[1] : '';
    if (!title && isTableRow) {
      title = line.split('|').map((cell) => cell.trim()).filter(Boolean)[0] || '';
    }
    title = title.replace(/[*_`]/g, '').trim();
    if (title.length < 2) continue;
    for (const token of tokens) add(title, `/book/${token}`);
  }

  return [...targets.values()].sort((a, b) => b.text.length - a.text.length);
};

const linkifyPlainText = (
  text: string,
  matcher: RegExp,
  hrefByLower: Map<string, string>,
): string => text.replace(matcher, (match) => {
  const href = hrefByLower.get(match.toLowerCase());
  return href ? `[${match}](${href})` : match;
});

const linkifyLine = (
  line: string,
  matcher: RegExp,
  hrefByLower: Map<string, string>,
): string => {
  let out = '';
  let plainStart = 0;
  let i = 0;

  const flushPlain = (end: number) => {
    if (end > plainStart) {
      out += linkifyPlainText(line.slice(plainStart, end), matcher, hrefByLower);
    }
  };

  const protect = (start: number, end: number) => {
    flushPlain(start);
    out += line.slice(start, end);
    i = end;
    plainStart = end;
  };

  while (i < line.length) {
    const ch = line[i];

    if (ch === '`') {
      const run = (line.slice(i).match(/^`+/) || [''])[0];
      const close = run ? line.indexOf(run, i + run.length) : -1;
      protect(i, close === -1 ? line.length : close + run.length);
      continue;
    }

    if (ch === '[' || (ch === '!' && line[i + 1] === '[')) {
      const bracketStart = ch === '!' ? i + 1 : i;
      const closeBracket = findMatching(line, bracketStart, '[', ']');
      if (closeBracket !== -1) {
        const after = closeBracket + 1;
        if (line[after] === '(') {
          const closeParen = findMatching(line, after, '(', ')');
          protect(i, closeParen === -1 ? line.length : closeParen + 1);
          continue;
        }
        if (line[after] === '[') {
          const closeRef = findMatching(line, after, '[', ']');
          if (closeRef !== -1) {
            protect(i, closeRef + 1);
            continue;
          }
        }
        if (ch === '!') {
          protect(i, closeBracket + 1);
          continue;
        }
      }
    }

    if (ch === '<') {
      const close = line.indexOf('>', i + 1);
      if (close !== -1) {
        protect(i, close + 1);
        continue;
      }
    }

    if ((ch === 'h' || ch === 'H') && /^https?:\/\//i.test(line.slice(i))) {
      let end = i;
      while (end < line.length && !/\s/.test(line[end])) end++;
      protect(i, end);
      continue;
    }

    i++;
  }

  flushPlain(line.length);
  return out;
};

export const linkifyBlogBooks = (content: string, books: LinkableBook[] = []): string => {
  const targets = buildBookLinkTargets(content, books);
  if (targets.length === 0) return content;

  const hrefByLower = new Map(targets.map((target) => [target.lower, target.href]));
  const matcher = new RegExp(
    `(?<![\\p{L}\\p{N}_])(${targets.map((target) => escapeRegExp(target.text)).join('|')})(?![\\p{L}\\p{N}_])`,
    'giu',
  );

  let fenceMarker = '';
  return content
    .split('\n')
    .map((line) => {
      const fence = line.trimStart().match(/^(`{3,}|~{3,})/);
      if (fence) {
        const marker = fence[1][0];
        if (!fenceMarker) fenceMarker = marker;
        else if (fenceMarker === marker) fenceMarker = '';
        return line;
      }
      if (fenceMarker) return line;
      return linkifyLine(line, matcher, hrefByLower);
    })
    .join('\n');
};
