# v0.6.0 — Blog, Curriculum, PDF Reader & SEO Overhaul

## New Features

- **Blog system** — 40 educational posts (CDC guides, reading tips, open access resources) with dedicated pages, table of contents, and suggested books
- **Curriculum courses page** — browse and filter courses by grade, subject, and semester with mobile-responsive filters
- **Reader search** — in-document text search with match highlighting and keyboard navigation
- **Data portability export** — download your reading history, highlights, and bookmarks as JSON from profile settings
- **Profile page** — centralized settings for reading preferences, data export, and account management
- **Prerendering** — static HTML generation for critical routes for faster first paint and better SEO

## Improvements

- **PDF reader overhaul** — rewritten with draggable speech pill, voice search, highlight color presets, background presets, text annotations, and mobile touch support
- **Speech voice selection** — searchable `AppSelect` dropdown with language tags replaces native `<select>` in Reader and PDF reader
- **AppSelect component** — searchable, keyboard-navigable, virtualized dropdown with custom metadata badges
- **Sitemap consolidation** — single source of truth via build-time generation from `blog.json`; covers 79 URLs (was 20 stale)
- **SEO** — dynamic meta tags, Open Graph images, structured data for all pages and blog posts
- **Library UI** — infinite scroll shelves by category, touch-friendly BookCard overlays, swipe gestures on mobile
- **Audiobook service** — expanded catalog with category browsing and improved playback

## Fixes

- Removed unused Google AI packages (`@google/genai`, `@google/generative-ai`)
- Deduplicated `isDownloadableResource` into shared `url-utils.ts`
- Fixed stale `public/sitemap.xml` (was missing 60+ URLs including all blog posts)
- Fixed `INITIAL_BOOKS` empty-array cache bug on search errors

## Internal

- Added `scripts/prerender.mjs` for static site generation
- Migrated encrypted storage to generic IndexedDB records
- Added storage architecture analysis docs
- Updated roadmap with Phase 4 progress

---

**Full diff:** https://github.com/Shubhamnpk/bitlibrary/compare/v0.5.0...v0.6.0

72 files changed, 11,351 additions, 2,841 deletions across 18 commits.
