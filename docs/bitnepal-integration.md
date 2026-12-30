# BitLibrary × Drishti: a shared BitNepal ecosystem

## Current state

- BitLibrary is a React/Vite app at `https://bitlibrary.bitnepal.net`. Its current profile, favorites, recent searches, reader study state and caches are local to the browser (see `src/lib/local-user.ts`, `src/lib/pdf-reader-storage.ts`, `src/lib/storage-manager.ts`). The optional Convex schema is not evidence of an active shared identity/session.
- [Drishti](https://github.com/Shubhamnpk/drishti) is a Next.js public-data app at `https://drishti.bitnepal.net`; its README documents the public dataset, place, project and source routes.
- The apps share a registrable site, not an origin. LocalStorage and IndexedDB are origin-isolated. Do not use `document.domain`, hidden iframes, domain-wide local-storage workarounds, or a parent-domain cookie containing personal data. The current patch only adds explicit, ordinary public links to Drishti. No personal data is sent.

## Phase 1 — share public data and reusable code

Start without accounts. Catalog and normalize stable identifiers (DOI, ISBN, publisher URL, geographic codes, source ID and dataset ID). Expose modest versioned public endpoints, e.g. `/v1/datasets` and `/v1/resources`, with source URL, license/access conditions, date retrieved, and cache metadata. Keep original source records authoritative. Cache only when upstream terms allow it; do not mirror copyrighted files by default.

Use a shared versioned package (or a small monorepo workspace) for the BitNepal design tokens, formatters, Nepali Unicode routines, citation utilities and source-record contracts. Share only APIs/schemas and small verified public datasets at first; avoid importing all of Drishti's data or Next.js internals into BitLibrary. Good first cross-links: a Drishti district's education statistics to BitLibrary research, or a library paper to its related Drishti source/dataset. Cache public metadata separately; let each app own its own rendering.

## Phase 2 — optional user-controlled workspace

Before building real synchronization, agree on the identity provider, backend ownership, fields, retention, privacy UI, and migration plan. A proposed deployment could use an auth service at `auth.bitnepal.net` and an API at `api.bitnepal.net` (not deployed by this patch).

Use standard OIDC/OAuth authorization-code with PKCE for each app and narrowly scoped, server-managed sessions. Prefer host-only Secure, HttpOnly cookies for session-bearing endpoints with appropriate SameSite and CSRF protections, rather than broadly scoped credentials for every sibling subdomain. API endpoints must enforce identity and per-record authorization on the server. If using credentialed browser CORS, allow exactly the approved HTTPS origins, never wildcard origins; CORS is not authorization. Validate request bodies and rate-limit abuse. Never expose backend service keys to Vite or Next.js client code.

Suggested user-visible scopes:

| Data | Default | Proposed opt-in |
|---|---|---|
| Theme, language | Local | Sync preference only |
| Favorites, saved datasets | Local | Shared personal collection |
| Reading progress, annotations | Local | BitLibrary-specific sync, only by user choice |
| Search and browsing history | Local | Separate consent, off by default |
| Uploads / PDF files | Local or original source | Private object storage only where needed and permitted |
| API keys / credentials | Never shared | Never expose |

A shared collection item could contain `id`, `ownerId`, `kind` (book/paper/dataset/place/report), `sourceApp`, `canonicalUrl`, `title`, `sourceId`, `createdAt`, `updatedAt`, `deletedAt`; the server derives owner identity from the session. Keep full account details and content blobs out of this index. Design export/delete, revocation, device sign-out, conflict handling and migration tests before rollout. Sync from local data only after clear consent; use upsert/idempotency and tombstones. Do not upload a user's existing history or private files automatically.

## Acceptance checks

- Public navigation works without sign-in, sends no reading/search history.
- Cross-origin API validates exact origins, rejects unauthenticated or unauthorized operations, and validates payloads.
- Login and logout, offline local behavior, per-scope consent/revocation, conflicts, delete/export, and account isolation tested in both apps.
- No credential leakage, third-party file mirroring, or weakening of origin isolation.

References: [MDN same-origin policy](https://developer.mozilla.org/en-US/docs/Web/Security/Same-origin_policy), [OWASP session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
