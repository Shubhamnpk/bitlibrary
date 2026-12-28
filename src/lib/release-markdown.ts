const REPOSITORY = 'https://github.com/Shubhamnpk/bitlibrary';
const IMAGE_HOSTS = new Set(['github.com', 'raw.githubusercontent.com', 'user-images.githubusercontent.com', 'private-user-images.githubusercontent.com', 'avatars.githubusercontent.com', 'media.githubusercontent.com', 'objects.githubusercontent.com', 'camo.githubusercontent.com']);

export const releaseHeadingSlug = (text: string) => text.normalize('NFC').toLowerCase().trim()
  .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '').replace(/\s+/g, '-');

/** Relative repository files should link to the release tag, never BitLibrary's SPA.
 * Markdown can contain hostile URLs; accept only ordinary HTTP(S) links and
 * explicitly allowlisted HTTPS image hosts for automatic loading. */
export const resolveReleaseMarkdownUrl = (raw: string, version: string, anchor: string, image = false): string => {
  if (!raw || /[\u0000-\u001f\u007f]/u.test(raw)) return '';
  const value = raw.trim();
  if (value.startsWith('#') && !image) {
    try { return '#' + encodeURIComponent(anchor + '-' + releaseHeadingSlug(decodeURIComponent(value.slice(1)))); } catch { return ''; }
  }
  try {
    const tag = encodeURIComponent(version);
    const base = image ? `https://raw.githubusercontent.com/Shubhamnpk/bitlibrary/${tag}/` : `${REPOSITORY}/blob/${tag}/`;
    const url = new URL(value, value.startsWith('/') ? 'https://github.com/' : base);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return '';
    return url.href;
  } catch { return ''; }
};

export const canLoadReleaseImage = (src: string): boolean => {
  try {
    const url = new URL(src);
    return url.protocol === 'https:' && !url.username && !url.password && IMAGE_HOSTS.has(url.hostname);
  } catch { return false; }
};
