# Reader, audiobook and release regression checks

Use Node.js 22.13+ (Node 24 is recommended) and pnpm.

```sh
pnpm install --frozen-lockfile
pnpm check
```

Run the real-browser regression separately. Puppeteer needs its Chrome binary,
or set `PUPPETEER_EXECUTABLE_PATH` to a compatible installed Chromium executable.

```sh
pnpm exec puppeteer browsers install chrome
pnpm test:pdf-reader
pnpm test:audiobooks
pnpm test:releases
pnpm test:research
```

The browser test generates its own small PDFs, starts Vite on a local port,
and checks canvas rendering, page navigation, page-only and full-document
search, bookmark isolation across documents, reading-position restoration,
desktop/mobile layout transitions, reload persistence, mixed Nepali and English
selection, Unicode grapheme boundaries, named and anonymous legacy font decoding,
dictionary lookup, clipboard, speech input, Unicode search, quoted Nepali selection,
page jump and slider, wheel-mode switching, and eased mouse/trackpad and two-finger pinch zoom
without replacing the canvas, all without external book providers. The synthetic Nepali PDF includes original test text
and deliberately named/anonymous stand-in legacy fonts (not actual Preeti typefaces); its
generation script is in `tests/fixtures`.

The audiobook browser test mocks provider responses, holds Archive and Gutenberg
back for four seconds, and verifies that other shelves render first, Archive
metadata requests are bounded, category requests are shared, and load-more works.
It does not measure live provider latency.

The release browser test mocks GitHub success and rate limiting. It checks
immediate local rendering, Markdown, duplicate tag replacement, draft exclusion,
HTML safety, persisted cache on reload and local-only fallback in a clean session. It also checks nested lists, tables, code blocks, safe link resolution, image fallback and mobile overflow.

The research/credits browser test mocks eight scholarly provider responses, including a delayed preprint and one rate-limited API, testing progressive rendering, query replacement, filters, load-more, saved records, citations, searchable credits and responsive layout.

For manual testing with the development app (`pnpm dev`), try a scanned or
image-heavy book, a long PDF, a Nepali PDF, a chaptered title, a remote server
that does not support byte ranges, zoom/pinch, text selection, read-aloud
and annotated export. Check that errors are recoverable and that changing
chapters does not carry bookmarks or annotations into another document.
