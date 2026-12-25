// Google sign-in without a client secret: the browser gets an ID token (a JWT signed by Google) from Google
// Identity Services and posts it here; we check the signature against Google's published keys and the claims
// ourselves. Nothing here logs a token or an email address.
import crypto from 'node:crypto';

export const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
export const GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
export const SKEW_SECONDS = 60;
export const MAX_CREDENTIAL = 4096;

export class AuthError extends Error {
  constructor(reason, status = 401) {
    super(reason);
    this.reason = reason;
    this.status = status;
  }
}

const b64urlJson = (part) => {
  if (typeof part !== 'string' || !/^[A-Za-z0-9_-]+$/.test(part)) throw new AuthError('The sign-in token is malformed.');
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  } catch {
    throw new AuthError('The sign-in token is malformed.');
  }
};

// Cache-Control: max-age=N -> N seconds, clamped to 1 minute .. 1 day; 1 hour if absent.
export function maxAgeSeconds(cacheControl) {
  const m = /(?:^|,)\s*max-age=(\d+)/i.exec(String(cacheControl || ''));
  const n = m ? Number(m[1]) : 3600;
  return Math.min(86400, Math.max(60, n));
}

// Google's key set, cached for as long as Google's Cache-Control says. An unknown key id triggers one early
// refetch (keys rotate), at most once a minute.
export function createKeyStore({ url = GOOGLE_JWKS_URL, fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  let keys = new Map();
  let expiresAt = 0;
  let fetchedAt = 0;
  let inflight = null;

  async function load() {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(5000), headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`key set answered ${res.status}`);
    const text = await res.text();
    if (text.length > 64 * 1024) throw new Error('key set too large');
    const body = JSON.parse(text);
    const next = new Map();
    for (const jwk of Array.isArray(body.keys) ? body.keys : []) {
      if (!jwk || jwk.kty !== 'RSA' || typeof jwk.kid !== 'string') continue;
      if (jwk.alg && jwk.alg !== 'RS256') continue;
      if (jwk.use && jwk.use !== 'sig') continue;
      try {
        next.set(jwk.kid, crypto.createPublicKey({ key: { kty: 'RSA', n: jwk.n, e: jwk.e }, format: 'jwk' }));
      } catch { /* skip a key we cannot read */ }
    }
    if (!next.size) throw new Error('key set had no usable RS256 keys');
    keys = next;
    fetchedAt = now();
    expiresAt = fetchedAt + maxAgeSeconds(res.headers.get('cache-control')) * 1000;
  }
  function refresh() {
    if (!inflight) inflight = load().finally(() => { inflight = null; });
    return inflight;
  }

  return {
    async get(kid) {
      if (now() >= expiresAt) await refresh();
      if (!keys.has(kid) && now() - fetchedAt > 60000) await refresh();
      return keys.get(kid) || null;
    },
    get size() { return keys.size; },
  };
}

// Checks a Google ID token and returns its claims. Throws AuthError (status 401 for a refused token, 503 when
// Google's keys cannot be fetched).
export async function verifyGoogleIdToken(credential, { clientId, keyStore, now = Date.now }) {
  if (!clientId) throw new AuthError('Sign-in is not configured on this server.', 404);
  if (typeof credential !== 'string' || !credential || credential.length > MAX_CREDENTIAL) throw new AuthError('The sign-in token is missing or too long.', 400);
  const parts = credential.split('.');
  if (parts.length !== 3) throw new AuthError('The sign-in token is malformed.');
  const [h, p, sig] = parts;
  const header = b64urlJson(h);
  // RS256 only: never 'none', never HMAC (a public key used as an HMAC secret), never anything else.
  if (!header || header.alg !== 'RS256') throw new AuthError('The sign-in token uses an algorithm we do not accept.');
  if (typeof header.kid !== 'string' || !header.kid) throw new AuthError('The sign-in token has no key id.');
  const claims = b64urlJson(p);
  if (!claims || typeof claims !== 'object') throw new AuthError('The sign-in token is malformed.');
  if (!/^[A-Za-z0-9_-]+$/.test(sig)) throw new AuthError('The sign-in token is malformed.');

  let key;
  try {
    key = await keyStore.get(header.kid);
  } catch {
    throw new AuthError('Google could not be reached to check the sign-in. Try again in a minute.', 503);
  }
  if (!key) throw new AuthError('The sign-in token was signed with a key Google does not list.');
  const ok = crypto.verify('RSA-SHA256', Buffer.from(`${h}.${p}`), key, Buffer.from(sig, 'base64url'));
  if (!ok) throw new AuthError('The sign-in token signature is not valid.');

  if (!GOOGLE_ISSUERS.has(claims.iss)) throw new AuthError('The sign-in token was not issued by Google.');
  if (typeof claims.aud !== 'string' || claims.aud !== clientId) throw new AuthError('The sign-in token is for a different app.');
  const t = Math.floor(now() / 1000);
  if (typeof claims.exp !== 'number' || t > claims.exp + SKEW_SECONDS) throw new AuthError('The sign-in token has expired. Sign in again.');
  if (typeof claims.iat !== 'number' || claims.iat > t + SKEW_SECONDS) throw new AuthError('The sign-in token is not valid yet. Check the clock on this device.');
  if (claims.email_verified !== true && claims.email_verified !== 'true') throw new AuthError('This Google account has no verified email address.');
  if (typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255) throw new AuthError('The sign-in token has no account id.');
  return claims;
}

// ---------- session cookie ----------
export const COOKIE_NAME = 'folonomy_session';
export const SESSION_DAYS = 30;

export const newSessionToken = () => crypto.randomBytes(32).toString('base64url');
export const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    if (!(k in out)) out[k] = part.slice(i + 1).trim();
  }
  return out;
}

export function sessionCookie(token, { secure = true, maxAge = SESSION_DAYS * 86400 } = {}) {
  return [`${COOKIE_NAME}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', secure ? 'Secure' : '', `Max-Age=${maxAge}`].filter(Boolean).join('; ');
}
export const clearCookie = ({ secure = true } = {}) => sessionCookie('', { secure, maxAge: 0 });

// The request comes from this site: no Origin header (same-origin GET, or a non-browser client), or an Origin
// whose host is the Host (or X-Forwarded-Host) this request was sent to.
export function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  let host;
  try { host = new URL(origin).host.toLowerCase(); } catch { return false; }
  const hosts = [req.headers.host, req.headers['x-forwarded-host']]
    .filter((x) => typeof x === 'string' && x)
    .flatMap((x) => x.split(',').map((y) => y.trim().toLowerCase()));
  return hosts.includes(host);
}

// ---------- display names ----------
export const NAME_MAX = 24;
export function cleanDisplayName(raw) {
  const s = String(raw ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f<>]/g, '').replace(/\s+/g, ' ').trim();
  if (!s) return { error: 'Type a name.' };
  if ([...s].length > NAME_MAX) return { error: `Keep your name to ${NAME_MAX} characters or fewer.` };
  if (!/^[\p{L}\p{M}\p{N} ._'-]+$/u.test(s)) return { error: "Use letters, numbers, spaces and . _ - ' only." };
  if (!/[\p{L}\p{N}]/u.test(s)) return { error: 'Your name needs at least one letter or number.' };
  return { name: s };
}

// ---------- per-address rate limit (sliding window) ----------
export function createLimiter({ max, windowMs, now = Date.now }) {
  const hits = new Map();
  return {
    take(key) {
      const t = now();
      const list = (hits.get(key) || []).filter((x) => t - x < windowMs);
      if (list.length >= max) { hits.set(key, list); return false; }
      list.push(t);
      hits.set(key, list);
      return true;
    },
    sweep() {
      const t = now();
      for (const [k, list] of hits) if (!list.some((x) => t - x < windowMs)) hits.delete(k);
    },
  };
}
