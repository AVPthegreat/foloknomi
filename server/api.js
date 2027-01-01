// REST endpoints for accounts, profiles and the leaderboard. See PROTOCOL.md, "Accounts (v0.3.0)".
import {
  AuthError, COOKIE_NAME, clearCookie, createLimiter, parseCookies, sameOrigin, sessionCookie, verifyGoogleIdToken,
} from './auth.js';
import { meUser } from './store.js';

const MAX_BODY = 8 * 1024;

function json(res, status, body, extra = {}) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    ...extra,
  });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (type !== 'application/json') { reject(Object.assign(new Error('Send JSON.'), { status: 415 })); req.resume(); return; }
    const declared = Number(req.headers['content-length'] || 0);
    if (declared > MAX_BODY) { reject(Object.assign(new Error('That request is too large.'), { status: 413 })); req.resume(); return; }
    let size = 0;
    const chunks = [];
    let done = false;
    const timer = setTimeout(() => { if (!done) { done = true; reject(Object.assign(new Error('The request took too long.'), { status: 408 })); req.destroy(); } }, 10000);
    req.on('data', (c) => {
      if (done) return;
      size += c.length;
      if (size > MAX_BODY) { done = true; clearTimeout(timer); reject(Object.assign(new Error('That request is too large.'), { status: 413 })); req.resume(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (!size) { resolve({}); return; }
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(v && typeof v === 'object' && !Array.isArray(v) ? v : {});
      } catch { reject(Object.assign(new Error('That is not valid JSON.'), { status: 400 })); }
    });
    req.on('error', () => { if (!done) { done = true; clearTimeout(timer); reject(Object.assign(new Error('Request failed.'), { status: 400 })); } });
  });
}

export function createApi({ db, config, keyStore, clientIp, roomsForUser, onSignOut = () => {}, onRename = () => {}, now = Date.now }) {
  const signInLimit = createLimiter({ max: 20, windowMs: 10 * 60000, now });
  const writeLimit = createLimiter({ max: 20, windowMs: 10 * 60000, now });
  const readLimit = createLimiter({ max: 300, windowMs: 60000, now });
  const sweep = setInterval(() => { signInLimit.sweep(); writeLimit.sweep(); readLimit.sweep(); }, 60000);
  sweep.unref?.();

  const accounts = () => !!config.clientId;
  const cfg = () => ({ accounts: accounts(), guests: config.guests, googleClientId: config.clientId || null });
  const tokenOf = (req) => parseCookies(req.headers.cookie)[COOKIE_NAME] || '';
  const userOf = (req) => {
    if (!accounts()) return null;
    const token = tokenOf(req);
    return token ? db.userForToken(token) : null;
  };

  async function route(req, res, pathname) {
    const ip = clientIp(req);
    const method = req.method || 'GET';
    const isWrite = method === 'POST' || method === 'PATCH';
    if (isWrite && !sameOrigin(req)) return json(res, 403, { error: 'This request came from another site.' });

    if (pathname === '/api/auth/config' && method === 'GET') return json(res, 200, cfg());

    if (pathname === '/api/auth/google') {
      if (method !== 'POST') return json(res, 405, { error: 'Use POST.' }, { allow: 'POST' });
      if (!accounts()) return json(res, 404, { error: 'Sign-in is not switched on for this server.' });
      if (!signInLimit.take(ip)) return json(res, 429, { error: 'Too many sign-in attempts. Wait a few minutes and try again.' });
      const body = await readJson(req);
      let claims;
      try {
        claims = await verifyGoogleIdToken(body.credential, { clientId: config.clientId, keyStore, now });
      } catch (e) {
        if (e instanceof AuthError) {
          console.log(`sign-in refused (${e.status}): ${e.reason}`); // the reason only: never the token or the email
          return json(res, e.status, { error: e.reason });
        }
        throw e;
      }
      const user = db.upsertGoogleUser({ sub: claims.sub, email: claims.email, name: claims.name || claims.given_name, picture: claims.picture });
      // A new sign-in on this device replaces any session it already had.
      const old = tokenOf(req);
      if (old) db.deleteSession(old);
      const token = db.createSession(user.id);
      return json(res, 200, { user: meUser(user) }, { 'set-cookie': sessionCookie(token, { secure: config.cookieSecure }) });
    }

    if (pathname === '/api/auth/logout') {
      if (method !== 'POST') return json(res, 405, { error: 'Use POST.' }, { allow: 'POST' });
      await readJson(req);
      const token = tokenOf(req);
      if (token) {
        const u = db.userForToken(token);
        db.deleteSession(token);
        if (u) onSignOut(u.id);
      }
      return json(res, 200, { ok: true }, { 'set-cookie': clearCookie({ secure: config.cookieSecure }) });
    }

    if (pathname === '/api/me') {
      if (method === 'GET') {
        if (!readLimit.take(ip)) return json(res, 429, { error: 'Too many requests. Slow down.' });
        const u = userOf(req);
        return json(res, 200, { user: u ? meUser(u) : null, rooms: u ? roomsForUser(u.id) : [], ...cfg() });
      }
      if (method === 'PATCH') {
        if (!writeLimit.take(ip)) return json(res, 429, { error: 'Too many changes. Wait a few minutes.' });
        const body = await readJson(req);
        const u = userOf(req);
        if (!u) return json(res, 401, { error: 'Sign in first.' });
        const raw = body.display_name ?? body.displayName;
        const r = db.setDisplayName(u.id, raw);
        if (r.error) return json(res, r.status, { error: r.error });
        onRename(u.id, r.user.display_name); // lobby seats follow the new name
        return json(res, 200, { user: meUser(r.user) });
      }
      return json(res, 405, { error: 'Use GET or PATCH.' }, { allow: 'GET, PATCH' });
    }

    // A private friends game: with accounts on, names and pictures are shown only to signed-in players.
    const membersOnly = () => accounts() && !userOf(req);
    const SIGN_IN_TO_SEE = 'Sign in to see profiles and the leaderboard.';

    if (pathname.startsWith('/api/profile/')) {
      if (method !== 'GET') return json(res, 405, { error: 'Use GET.' }, { allow: 'GET' });
      if (!readLimit.take(ip)) return json(res, 429, { error: 'Too many requests. Slow down.' });
      if (membersOnly()) return json(res, 401, { error: SIGN_IN_TO_SEE });
      const id = pathname.slice('/api/profile/'.length);
      const p = /^[a-f0-9]{16}$/.test(id) ? db.profile(id) : null;
      if (!p) return json(res, 404, { error: 'No player with that id.' });
      return json(res, 200, p);
    }

    if (pathname === '/api/leaderboard') {
      if (method !== 'GET') return json(res, 405, { error: 'Use GET.' }, { allow: 'GET' });
      if (!readLimit.take(ip)) return json(res, 429, { error: 'Too many requests. Slow down.' });
      if (membersOnly()) return json(res, 401, { error: SIGN_IN_TO_SEE });
      return json(res, 200, db.leaderboard(20));
    }

    return json(res, 404, { error: 'Not found.' });
  }

  return {
    // Every /api/ path is answered here (unknown ones get a JSON 404), except /api/theme which the static server sends.
    handles: (pathname) => (pathname === '/api' || pathname.startsWith('/api/')) && pathname !== '/api/theme',
    async handle(req, res, pathname) {
      try {
        await route(req, res, pathname);
      } catch (e) {
        if (res.headersSent) { res.end(); return; }
        if (e && e.status) json(res, e.status, { error: e.message });
        else { console.error('api error:', e && e.message); json(res, 500, { error: 'Something went wrong on the server. Try again.' }); }
      }
    },
    userOf,
    close() { clearInterval(sweep); },
  };
}
