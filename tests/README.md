# PDF reader regression checks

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
```

The browser test generates its own small PDFs, starts Vite on a local port,
and checks canvas rendering, page navigation, page-only and full-document
search, bookmark isolation across documents, reading-position restoration,
desktop/mobile layout transitions, and reload persistence without external
book providers.

For manual testing with the development app (`pnpm dev`), try a scanned or
image-heavy book, a long PDF, a Nepali PDF, a chaptered title, a remote server
that does not support byte ranges, zoom/pinch, text selection, read-aloud
and annotated export. Check that errors are recoverable and that changing
chapters does not carry bookmarks or annotations into another document.
