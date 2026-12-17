// The API answers only this computer. server.js listens on 127.0.0.1, so other devices on the
// network can't reach it, and localOnly() refuses two kinds of request that could still arrive:
// - a Host header that isn't this computer: a site whose name is pointed at 127.0.0.1 (DNS
//   rebinding) would otherwise count as the API's own origin and could read everything;
// - an Origin header from a page not served here: any open tab could otherwise post to it.
// Requests without an Origin (curl, the Vite proxy's GETs, links and downloads) get through.
//
// The bookmarklet is the exception: it runs on employers' pages, so its one route is open to
// other sites and checks a per-job key instead, an HMAC of the job id made with a secret kept
// in MySQL. A key someone copies from a page reads that one job and nothing else.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { getDb } from './db.js';

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** True for a Host header naming this computer (127.0.0.1, localhost or [::1], any port). */
export function isLocalHost(host) {
  if (!host) return false;
  try {
    return LOOPBACK.has(new URL(`http://${host}`).hostname);
  } catch {
    return false;
  }
}

/** True for the Origin of a page served from this computer, such as http://localhost:5173. */
export function isLocalOrigin(origin) {
  try {
    const url = new URL(origin);
    return (url.protocol === 'http:' || url.protocol === 'https:') && LOOPBACK.has(url.hostname);
  } catch {
    return false;
  }
}

/**
 * Express middleware that refuses requests from anywhere but this computer (see the top of
 * the file). `open` lists GET paths other sites may call; each must check a key itself.
 */
export function localOnly({ open = [], warn = console.warn } = {}) {
  const warned = new Set();
  function refuse(req, res, what) {
    // Once per host or site, so a page that keeps retrying can't flood the log.
    if (warned.size < 50 && !warned.has(what)) {
      warned.add(what);
      warn(`[api] refused ${what} (${req.method} ${req.path}): only this computer may call the API`);
    }
    res.status(403).json({ error: 'local_only', message: 'Navlen only answers its own dashboard, on this computer' });
  }
  return (req, res, next) => {
    if (!isLocalHost(req.headers.host)) return refuse(req, res, `the host ${req.headers.host || '(none)'}`);
    const origin = req.headers.origin;
    if (origin === undefined || isLocalOrigin(origin)) return next();
    if (req.method === 'GET' && open.some((path) => path.test(req.path))) return next();
    refuse(req, res, `a request from ${origin}`);
  };
}

/** The key that lets the bookmarklet read one job. */
export function bookmarkletKey(secret, jobId) {
  return createHmac('sha256', secret).update(`bookmarklet:${Number(jobId)}`).digest('base64url').slice(0, 24);
}

/** True when `key` is that job's bookmarklet key. */
export function checkBookmarkletKey(secret, jobId, key) {
  if (typeof key !== 'string') return false;
  const expected = Buffer.from(bookmarkletKey(secret, jobId));
  const given = Buffer.from(key);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

let secretPromise = null;

/** The secret behind the bookmarklet keys: made on first use, then kept in app_secrets. */
export function getBookmarkletSecret() {
  secretPromise ??= (async () => {
    const p = await getDb();
    await p.execute("INSERT IGNORE INTO app_secrets (name, value) VALUES ('bookmarklet', ?)", [
      randomBytes(32).toString('base64url'),
    ]);
    const [rows] = await p.execute("SELECT value FROM app_secrets WHERE name = 'bookmarklet'");
    return rows[0].value;
  })().catch((e) => {
    secretPromise = null;
    throw e;
  });
  return secretPromise;
}
