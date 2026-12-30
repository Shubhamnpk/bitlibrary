import { withProviderDeadline } from './provider-request';
import { readCacheEntry, writeCacheEntry } from './storage-manager';

export interface ReleaseNote {
  version: string;
  title: string;
  status: string;
  summary?: string;
  changes?: string[];
  markdown?: string;
  publishedAt?: string;
  githubUrl?: string;
}

export const GITHUB_RELEASES_URL = 'https://api.github.com/repos/Shubhamnpk/bitlibrary/releases?per_page=100';
export const GITHUB_RELEASES_PAGE = 'https://github.com/Shubhamnpk/bitlibrary/releases';
const CACHE_KEY = 'github-public-releases-v1';
const CACHE_TTL = 7 * 24 * 60 * 60 * 1000;

export const parseGitHubReleases = (value: unknown): ReleaseNote[] => {
  if (!Array.isArray(value)) throw new Error('Invalid GitHub releases response');
  const seen = new Set<string>();
  const result: ReleaseNote[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || raw.draft === true) continue;
    const version = typeof raw.tag_name === 'string' ? raw.tag_name.trim() : '';
    if (!version || version.length > 120 || seen.has(version.toLowerCase())) continue;
    seen.add(version.toLowerCase());
    const publishedAt = typeof raw.published_at === 'string' && Number.isFinite(Date.parse(raw.published_at))
      ? raw.published_at : undefined;
    result.push({
      version,
      title: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : version,
      status: raw.prerelease ? 'Pre-release' : 'Released',
      markdown: typeof raw.body === 'string' ? raw.body.slice(0, 50_000) : '',
      publishedAt,
      githubUrl: `${GITHUB_RELEASES_PAGE}/tag/${encodeURIComponent(version)}`,
    });
  }
  return result.sort((a,b) => (Date.parse(b.publishedAt || '') || 0) - (Date.parse(a.publishedAt || '') || 0));
};

/** Prefer GitHub for matching tags; never discard local historical entries. */
export const mergeReleaseHistory = (remote: ReleaseNote[], local: ReleaseNote[]): ReleaseNote[] => {
  const tags = new Set(remote.map(note => note.version.toLowerCase()));
  return [...remote, ...local.filter(note => !tags.has(note.version.toLowerCase()))];
};

export const readCachedGitHubReleases = (): ReleaseNote[] => {
  try {
    const cached = readCacheEntry<ReleaseNote[]>('api', CACHE_KEY, CACHE_TTL);
    return Array.isArray(cached) ? cached : [];
  } catch { return []; }
};

export const fetchGitHubReleases = async (signal?: AbortSignal): Promise<ReleaseNote[]> => {
  const result = await withProviderDeadline(async requestSignal => {
    const releases: unknown[] = [];
    // GitHub limits a page to 100. Follow pagination for repositories with
    // long histories, bounded so the local timeline never waits indefinitely.
    let next: string | null = GITHUB_RELEASES_URL;
    for (let page = 0; next && page < 5; page++) {
      const response: Response = await fetch(next, {
        signal: requestSignal,
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (!response.ok) throw new Error(`GitHub returned ${response.status}`);
      const data: unknown = await response.json();
      if (!Array.isArray(data)) throw new Error('Unexpected GitHub response');
      releases.push(...data);
      const link: string | undefined = response.headers.get('link')?.match(/<([^>]+)>;\s*rel="next"/i)?.[1];
      if (!link) { next = null; continue; }
      const checked = new URL(link);
      next = checked.protocol === 'https:' && checked.hostname === 'api.github.com'
        && checked.pathname.toLowerCase() === '/repos/shubhamnpk/bitlibrary/releases' ? checked.href : null;
    }
    return parseGitHubReleases(releases);
  }, signal, 6000);
  if (!signal?.aborted && result.length) {
    try { writeCacheEntry('api', CACHE_KEY, result, CACHE_TTL); } catch { /* private browsing / cache full */ }
  }
  return result;
};
