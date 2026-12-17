import { HTTP_TIMEOUT_MS, HTTP_USER_AGENT, HTTP_MAX_CONCURRENT } from './config.js';

// All outbound requests share one concurrency limit. Firing every source and every
// company board at once saturated the connection and made the smaller sources time out.
let active = 0;
const waiting = [];

function acquire() {
  if (active < HTTP_MAX_CONCURRENT) {
    active++;
    return Promise.resolve();
  }
  return new Promise((resolve) => waiting.push(resolve));
}

function release() {
  const next = waiting.shift();
  if (next) next(); // hand the slot straight to the next waiter
  else active--;
}

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

/**
 * Fetch with a timeout, the shared concurrency limit, and retries with backoff for
 * network errors, timeouts, 429 and 5xx. The body is read while the slot is held so the
 * limit also bounds bandwidth. Returns { status, ok, headers, body, url } with body read
 * as JSON, text or bytes and url the address it came from in the end, or throws `METHOD url -> status` once retries run out.
 *
 * For an address that comes from somebody else: `allow` says which ones may be asked, and is
 * also asked about each redirect; more than `maxBytes` is not read.
 */
export async function request(url, {
  method = 'GET',
  headers = {},
  body,
  as = 'json',
  retries = 2,
  baseDelayMs = 1000,
  timeoutMs = HTTP_TIMEOUT_MS,
  label,
  allow,
  maxBytes = Infinity,
} = {}) {
  // Error messages end up in logs and the source_health table: never include secrets.
  const shown = label || redactUrl(url);
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    let retryAfterMs = 0;
    await acquire();
    try {
      const res = await ask(url, {
        method,
        body,
        headers: { 'User-Agent': HTTP_USER_AGENT, ...headers },
        signal: AbortSignal.timeout(timeoutMs),
      }, allow);
      if (res.ok) {
        const parsed = as === 'json' ? await res.json() : as === 'bytes' ? await bytesOf(res, maxBytes) : await res.text();
        return { status: res.status, ok: true, headers: res.headers, body: parsed, url: res.url };
      }
      await res.arrayBuffer().catch(() => {});
      lastError = new HttpError(`${method} ${shown} -> ${res.status} ${res.statusText}`, res.status);
      if (!RETRYABLE_STATUS.has(res.status)) throw lastError;
      retryAfterMs = parseRetryAfter(res.headers.get('retry-after'));
    } catch (err) {
      if (err instanceof HttpError && !RETRYABLE_STATUS.has(err.status)) throw err;
      if (!(err instanceof HttpError)) {
        const reason = err.name === 'TimeoutError' ? `timed out after ${timeoutMs}ms` : (err.cause?.code || err.message);
        lastError = new HttpError(`${method} ${shown} -> ${reason}`, 0);
      }
    } finally {
      release();
    }
    if (attempt < retries) {
      const backoff = baseDelayMs * 3 ** attempt + Math.floor(Math.random() * 500);
      await sleep(Math.min(Math.max(backoff, retryAfterMs), 60_000));
    }
  }
  throw lastError;
}

const MAX_REDIRECTS = 5;

/** Fetch, but with `allow` no address it says no to, also when another one leads there. */
async function ask(url, options, allow) {
  if (!allow) return fetch(url, options);
  let at = url;
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    if (!allow(at)) throw new HttpError(`${redactUrl(at)} is not an address to ask`, 400);
    const res = await fetch(at, { ...options, redirect: 'manual' });
    const next = res.status >= 300 && res.status < 400 && res.headers.get('location');
    if (!next) return res;
    await res.body?.cancel();
    at = new URL(next, at).href;
  }
  throw new HttpError(`${redactUrl(url)} redirects too often`, 400);
}

async function bytesOf(res, maxBytes) {
  const parts = [];
  let size = 0;
  for await (const part of res.body ?? []) {
    size += part.length;
    if (size > maxBytes) throw new HttpError(`${redactUrl(res.url)} is larger than ${maxBytes} bytes`, 413);
    parts.push(part);
  }
  return Buffer.concat(parts);
}

export class HttpError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** Blank out query values whose names look like credentials. */
export function redactUrl(url) {
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) {
      // Whole parameter names, so search params like "keywords" stay readable in warnings.
      if (/^(key|api[_-]?key|app[_-]?(key|id)|(access[_-]?)?token|(client[_-]?)?secret|password|auth(orization)?|sig(nature)?)$/i.test(k)) {
        u.searchParams.set(k, 'REDACTED');
      }
    }
    return u.toString().replace(/REDACTED/g, '***');
  } catch {
    return String(url);
  }
}

function parseRetryAfter(value) {
  if (!value) return 0;
  const secs = Number(value);
  if (Number.isFinite(secs)) return secs * 1000;
  const at = Date.parse(value);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : 0;
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function fetchJson(url, opts = {}) {
  const res = await request(url, { ...opts, as: 'json', headers: { Accept: 'application/json', ...(opts.headers || {}) } });
  return res.body;
}

export async function fetchText(url, opts = {}) {
  const res = await request(url, {
    ...opts,
    as: 'text',
    headers: { Accept: 'text/xml, application/xml, text/html, */*', ...(opts.headers || {}) },
  });
  return res.body;
}

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—',
  hellip: '…', bull: '•', middot: '·', copy: '©', reg: '®', trade: '™',
  euro: '€', pound: '£', eacute: 'é', egrave: 'è', uuml: 'ü', ouml: 'ö', auml: 'ä', szlig: 'ß',
};

/** Decode HTML entities in one pass, so "&amp;lt;" becomes the text "&lt;", not "<". */
export function decodeEntities(s) {
  if (!s) return '';
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? m;
  });
}

/** Text that was read in the wrong encoding and saved again ("Scientist â€“ Geometry"), put right. */
export function fixAccents(text) {
  if (!/[\u00c2-\u00f4][\u0080-\u00bf]/.test(text ?? '')) return text;
  return text.replace(/(?:[\u00c2-\u00df][\u0080-\u00bf]|[\u00e0-\u00ef][\u0080-\u00bf]{2}|[\u00f0-\u00f4][\u0080-\u00bf]{3})+/g, (bytes) => {
    const read = Buffer.from(bytes, 'latin1').toString('utf8');
    return read.includes('\ufffd') ? bytes : read;
  });
}

/**
 * HTML to readable plain text. Keeps paragraph and list structure as line breaks.
 * Handles markup that arrives entity-encoded (Greenhouse, We Work Remotely RSS): it is
 * decoded before tags are stripped, otherwise the tags survive as literal text.
 */
export function stripHtml(html) {
  if (!html) return '';
  let s = String(html);
  if (/&lt;\/?[a-z][a-z0-9]*[\s&\/]/i.test(s) || /&lt;\/?[a-z][a-z0-9]*&gt;/i.test(s)) s = decodeEntities(s);
  s = s
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(style|script|noscript)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<(br|hr)\b[^>]*\/?>/gi, '\n')
    .replace(/<\/(p|div|ul|ol|h[1-6]|tr|table|section|article|blockquote|pre)>/gi, '\n')
    .replace(/<(p|div|ul|ol|h[1-6]|tr|table|section|article|blockquote|pre)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  s = decodeEntities(s);
  return s
    .replace(/\r/g, '')
    .replace(/[ \t\f\v ]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n(•\s*\n)+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** stripHtml collapsed onto one line, for titles, names and locations. */
export function stripHtmlInline(html) {
  return stripHtml(html).replace(/\s+/g, ' ').trim();
}
