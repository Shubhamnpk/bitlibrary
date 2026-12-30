import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { readerHtmlDocument, readerMessageHtml, readerTextHtml } from './lib/reader-renderer.js';

const sendText = (response: ServerResponse, statusCode: number, message: string) => {
  response.statusCode = statusCode;
  response.setHeader('content-type', 'text/plain; charset=utf-8');
  response.end(message);
};

const isPrivateReaderHostname = (hostname: string) => {
  const normalized = hostname.toLowerCase();
  return normalized === 'localhost'
    || normalized.endsWith('.localhost')
    || normalized === 'metadata.google.internal'
    || normalized === '169.254.169.254'
    || /^127\./.test(normalized)
    || /^10\./.test(normalized)
    || /^192\.168\./.test(normalized)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(normalized)
    || normalized === '::1'
    || normalized === '[::1]';
};

const isXmlLikeReaderTarget = (target: URL) => (
  /\.xml(?:$|[?#])/i.test(target.toString())
  || /\/BioC_xml\//i.test(target.pathname)
  || /fullTextXML/i.test(target.toString())
  || /[?&](?:format|type|ext)=xml(?:&|$)/i.test(target.search)
);

const isTextLikeReaderTarget = (target: URL) => (
  /\.txt(?:$|[?#])/i.test(target.toString())
  || /[?&](?:format|type|ext)=(?:txt|text)(?:&|$)/i.test(target.search)
);

const isHtmlLikeReaderTarget = (target: URL) => (
  /\.x?html?(?:$|[?#])/i.test(target.toString())
  || /[?&](?:format|type|ext)=html?(?:&|$)/i.test(target.search)
);

const sendReaderMessage = (response: ServerResponse, statusCode: number, message: string) => {
  response.statusCode = statusCode;
  response.setHeader('content-type', 'text/html; charset=utf-8');
  response.end(readerMessageHtml(message));
};

const sendReaderTextDocument = async (response: ServerResponse, statusCode: number, body: string, contentType: string, target: URL) => {
  const html = await readerTextHtml(body, contentType, target);
  response.statusCode = statusCode;
  response.setHeader('content-type', 'text/html; charset=utf-8');
  response.setHeader('cache-control', 'no-cache');
  response.setHeader('access-control-allow-origin', '*');
  response.end(html);
};

const getSafeDownloadFilename = (title: string | null) => {
  const safeTitle = (title || 'book')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .slice(0, 120)
    || 'book';

  return safeTitle;
};

const sendReaderHtmlDocument = (response: ServerResponse, statusCode: number, body: string, target: URL) => {
  response.statusCode = statusCode;
  response.setHeader('content-type', 'text/html; charset=utf-8');
  response.setHeader('cache-control', 'no-cache');
  response.setHeader('access-control-allow-origin', '*');
  response.end(readerHtmlDocument(body, target));
};

const getAsciiDownloadFilename = (filename: string) => {
  const ascii = filename
    .normalize('NFKD')
    .replace(/[^\x20-\x7E]+/g, '-')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/-+/g, '-')
    .replace(/^[\s.-]+|[\s.-]+$/g, '')
    .slice(0, 120);

  return /[a-z0-9]{3,}/i.test(ascii) ? ascii : 'download';
};

const getContentDisposition = (filename: string) => {
  const safeFilename = getSafeDownloadFilename(filename);
  const asciiFilename = getAsciiDownloadFilename(safeFilename);
  return `attachment; filename="${asciiFilename}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`;
};

// Upstreams sometimes accept the connection and then never send another
// byte. abortOnIdle turns that silence into a stream error so the client
// gets a real failure it can retry, instead of a spinner that never ends.
const UPSTREAM_IDLE_TIMEOUT_MS = 20000;

const createIdleGuard = () => {
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  const idleGuard = new Transform({
    transform(chunk, _encoding, callback) {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        idleGuard.destroy(new Error('Upstream stalled while streaming.'));
      }, UPSTREAM_IDLE_TIMEOUT_MS);
      callback(null, chunk);
    },
  });
  idleTimer = setTimeout(() => {
    idleGuard.destroy(new Error('Upstream never sent the file.'));
  }, UPSTREAM_IDLE_TIMEOUT_MS);
  const stopIdleGuard = () => {
    if (idleTimer) clearTimeout(idleTimer);
  };
  return { idleGuard, stopIdleGuard };
};

export default async function handler(request: IncomingMessage, response: ServerResponse) {
  const requestUrl = new URL(request.url || '/', 'https://bitlibrary.local');
  const rawUrl = requestUrl.searchParams.get('url');
  const shouldDownload = requestUrl.searchParams.get('download') === '1';
  const isReaderRequest = requestUrl.searchParams.get('reader') === '1';

  if (!rawUrl) {
    (isReaderRequest ? sendReaderMessage : sendText)(response, 400, 'Missing url parameter.');
    return;
  }

  let target: URL;
  try {
    target = new URL(rawUrl);
  } catch {
    (isReaderRequest ? sendReaderMessage : sendText)(response, 400, 'Invalid url parameter.');
    return;
  }

  if (!['http:', 'https:'].includes(target.protocol)) {
    (isReaderRequest ? sendReaderMessage : sendText)(response, 403, `Reader URL protocol is not allowed: ${target.protocol}`);
    return;
  }
  if (isPrivateReaderHostname(target.hostname)) {
    (isReaderRequest ? sendReaderMessage : sendText)(response, 403, 'Reader URL host is private or local.');
    return;
  }

  const upstreamHeaders = new Headers({
    accept: shouldDownload ? '*/*' : isReaderRequest ? 'application/pdf,text/html,application/xhtml+xml,application/xml,text/xml,text/plain,*/*' : 'application/pdf,*/*',
    'user-agent': 'BitLibrary/0.5.0 (reader proxy; academic research access)',
  });
  // A byte-range response must describe the same bytes we stream to PDF.js.
  upstreamHeaders.set('accept-encoding', 'identity');
  const range = request.headers.range;
  if (typeof range === 'string') {
    upstreamHeaders.set('range', range);
  }

  try {
    const upstream = await fetch(target, {
      headers: upstreamHeaders,
    });

    if (!upstream.ok || !upstream.body) {
      (isReaderRequest ? sendReaderMessage : sendText)(response, upstream.status || 502, 'Unable to fetch reader resource.');
      return;
    }

    const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
    const normalizedContentType = contentType.toLowerCase();
    const isPdfUrl = /\.pdf(?:$|[?#])/i.test(target.toString()) || /\/pdf\/?$/i.test(target.pathname) || /\/api\/getpdf\/?$/i.test(target.pathname) || /[?&](?:format|type|ext)=pdf(?:&|$)/i.test(target.search);
    const isXmlUrl = isXmlLikeReaderTarget(target);
    const isTextUrl = isTextLikeReaderTarget(target);
    const isHtmlUrl = isHtmlLikeReaderTarget(target);
    const isSupportedReaderContent = (
      normalizedContentType.includes('pdf')
      || normalizedContentType.includes('text/html')
      || normalizedContentType.includes('application/xhtml')
      || normalizedContentType.includes('xml')
      || normalizedContentType.includes('text/plain')
      || isHtmlUrl
      || isXmlUrl
      || isTextUrl
    );
    const isPdfContent = normalizedContentType.includes('pdf');
    const isGenericBinary = /^(?:application\/(?:octet-stream|binary|force-download)|binary\/octet-stream)(?:;|$)/i.test(normalizedContentType);
    const isPdfResponse = isPdfContent || (isPdfUrl && isGenericBinary);
    if (!shouldDownload && !isPdfResponse && (!isReaderRequest || !isSupportedReaderContent)) {
      await upstream.body.cancel().catch(() => {});
      (isReaderRequest ? sendReaderMessage : sendText)(response, 415, isReaderRequest ? 'Target is not a supported reader resource.' : 'Target is not a PDF.');
      return;
    }

    if (isReaderRequest && !shouldDownload && !isPdfResponse && (normalizedContentType.includes('xml') || normalizedContentType.includes('text/plain') || isXmlUrl || isTextUrl)) {
      const body = await upstream.text();
      await sendReaderTextDocument(response, upstream.status, body, contentType, target);
      return;
    }

    if (isReaderRequest && !shouldDownload && !isPdfResponse && (normalizedContentType.includes('text/html') || normalizedContentType.includes('application/xhtml') || isHtmlUrl)) {
      const body = await upstream.text();
      sendReaderHtmlDocument(response, upstream.status, body, target);
      return;
    }

    response.statusCode = upstream.status;
    response.setHeader('content-type', isPdfResponse ? 'application/pdf' : contentType);
    response.setHeader('cache-control', 'public, max-age=3600, s-maxage=86400');
    response.setHeader('access-control-allow-origin', '*');
    const contentEncoding = upstream.headers.get('content-encoding');
    const identityEncoded = !contentEncoding || contentEncoding.toLowerCase() === 'identity';
    const contentRange = upstream.headers.get('content-range');
    const upstreamHonoredRange = upstream.status === 206 && Boolean(contentRange) && identityEncoded;
    const supportsRanges = identityEncoded && (!range || upstreamHonoredRange)
      && (upstreamHonoredRange || upstream.headers.get('accept-ranges')?.toLowerCase() === 'bytes');
    response.setHeader('accept-ranges', supportsRanges ? 'bytes' : 'none');
    if (shouldDownload) {
      response.setHeader('content-disposition', getContentDisposition(requestUrl.searchParams.get('filename') || 'download'));
    }

    ['content-length', 'content-range'].forEach((headerName) => {
      const headerValue = upstream.headers.get(headerName);
      if (!identityEncoded || (headerName === 'content-range' && !upstreamHonoredRange)) return;
      if (headerValue) response.setHeader(headerName, headerValue);
    });

    // Await the stream so read errors and client disconnects don't leave
    // unhandled promises or a hanging HTTP response.
    const { idleGuard, stopIdleGuard } = createIdleGuard();
    try {
      await pipeline(Readable.fromWeb(upstream.body as unknown as ReadableStream), idleGuard, response);
    } finally {
      stopIdleGuard();
    }
  } catch {
    if (response.destroyed) return;
    if (response.headersSent) {
      response.destroy();
      return;
    }
    for (const header of ['content-length', 'content-range', 'accept-ranges', 'cache-control', 'content-disposition']) {
      response.removeHeader(header);
    }
    (isReaderRequest ? sendReaderMessage : sendText)(response, 502, 'Reader proxy failed.');
  }
}
