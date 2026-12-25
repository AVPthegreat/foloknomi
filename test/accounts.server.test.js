// End-to-end: a real server process with accounts on, a fake Google key set, real WebSockets.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import WebSocket from 'ws';
import { signJwt, makeKey, claimsFor, CLIENT_ID } from './jwt-helpers.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const key = makeKey('test-k1');
const freePort = () => new Promise((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

let jwksServer;
let jwksPort;
const procs = [];
async function startServer(env, stateDir) {
  const port = await freePort();
  const out = { text: '' };
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: {
      PATH: process.env.PATH, PORT: String(port), HOST: '127.0.0.1', STATE_DIR: stateDir,
      BOT_MIN_MS: '5', BOT_MAX_MS: '10', BOT_FAST_MS: '1', AUTO_END_MS: '600000', STANDIN_AFTER_MS: '600000', HOST_GRACE_MS: '600000',
      FOLONOMY_TEST_JWKS_URL: `http://127.0.0.1:${jwksPort}/certs`, ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  procs.push(child);
  child.stdout.on('data', (d) => { out.text += d; });
  child.stderr.on('data', (d) => { out.text += d; });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`server did not start: ${out.text}`)), 10000);
    child.stdout.on('data', () => { if (out.text.includes('listening')) { clearTimeout(t); resolve(); } });
    child.on('exit', (c) => { clearTimeout(t); reject(new Error(`server exited ${c}: ${out.text}`)); });
  });
  child.removeAllListeners('exit');
  const stop = () => new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) { resolve(); return; }
    child.once('exit', resolve);
    child.kill('SIGTERM');
  });
  return { port, base: `http://127.0.0.1:${port}`, out, stop };
}

async function call(base, method, p, { body, cookie, headers = {} } = {}) {
  const h = { ...headers };
  if (cookie) h.cookie = cookie;
  if (body !== undefined && !h['content-type']) h['content-type'] = 'application/json';
  const res = await fetch(base + p, { method, headers: h, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, headers: res.headers };
}

async function signIn(base, sub, name, over = {}) {
  const r = await call(base, 'POST', '/api/auth/google', { body: { credential: signJwt(claimsFor(Date.now(), over, sub, name), key) } });
  const set = r.headers.get('set-cookie') || '';
  return { ...r, setCookie: set, cookie: set.split(';')[0] };
}

function client(port, headers = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers });
  const msgs = [];
  const waiters = [];
  ws.on('message', (d) => {
    const m = JSON.parse(d.toString());
    msgs.push(m);
    for (const w of [...waiters]) if (w.from <= msgs.length - 1 && w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); clearTimeout(w.t); w.resolve(m); }
  });
  const c = {
    ws, msgs,
    open: () => new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); }),
    wait(pred, from = 0, ms = 5000) {
      const hit = msgs.slice(from).find(pred);
      if (hit) return Promise.resolve(hit);
      return new Promise((resolve, reject) => {
        const w = { pred, from, resolve };
        w.t = setTimeout(() => { waiters.splice(waiters.indexOf(w), 1); reject(new Error(`timed out waiting; last: ${JSON.stringify(msgs.slice(-2)).slice(0, 400)}`)); }, ms);
        waiters.push(w);
      });
    },
    // send, then wait for the first reply matching pred
    req(obj, pred) { const from = msgs.length; ws.send(JSON.stringify(obj)); return c.wait(pred, from); },
    lastRoom: () => [...msgs].reverse().find((m) => m.t === 'room'),
    close: () => new Promise((resolve) => { if (ws.readyState === 3) resolve(); else { ws.once('close', resolve); ws.close(); } }),
  };
  return c;
}
const isJoined = (m) => m.t === 'joined' || m.t === 'error' || m.t === 'resumeFailed';
const roomWhere = (fn) => (m) => m.t === 'room' && fn(m);

beforeAll(async () => {
  jwksPort = await freePort();
  jwksServer = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'public, max-age=600' });
    res.end(JSON.stringify({ keys: [key.jwk] }));
  });
  await new Promise((r) => jwksServer.listen(jwksPort, '127.0.0.1', r));
});
afterAll(async () => {
  for (const p of procs) if (p.exitCode === null) p.kill('SIGKILL');
  await new Promise((r) => jwksServer.close(r));
});

describe('accounts on (GOOGLE_CLIENT_ID set, no guests)', () => {
  it('sign-in, seats need an account, rejoin from any device, history recorded once, profile and leaderboard', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folonomy-acc-'));
    let srv = await startServer({ GOOGLE_CLIENT_ID: CLIENT_ID }, dir);
    const { base, port } = srv;
    const sockets = [];
    const open = async (headers) => { const c = client(port, headers); sockets.push(c); await c.open(); return c; };
    try {
      // config + CSP
      expect((await call(base, 'GET', '/api/auth/config')).json).toEqual({ accounts: true, guests: false, googleClientId: CLIENT_ID });
      const page = await fetch(`${base}/`);
      const csp = page.headers.get('content-security-policy');
      expect(csp).toContain("script-src 'self' https://accounts.google.com/gsi/client");
      expect(csp).toContain('frame-src https://accounts.google.com/gsi/');
      expect(csp).toContain('connect-src \'self\' ws: wss: https://accounts.google.com/gsi/');
      expect(csp).toContain('img-src \'self\' data: https://*.googleusercontent.com');
      expect(page.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');

      // refused sign-ins
      const t = Date.now();
      expect((await call(base, 'POST', '/api/auth/google', { body: { credential: signJwt(claimsFor(t, { aud: 'other' }), key) } })).status).toBe(401);
      expect((await call(base, 'POST', '/api/auth/google', { body: { credential: signJwt(claimsFor(t, { exp: Math.floor(t / 1000) - 120 }), key) } })).status).toBe(401);
      expect((await call(base, 'POST', '/api/auth/google', { body: { credential: signJwt(claimsFor(t), makeKey('test-k1')) } })).status).toBe(401);
      expect((await call(base, 'POST', '/api/auth/google', { body: 'credential=x', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status).toBe(415);
      expect((await call(base, 'POST', '/api/auth/google', { body: { credential: 'x' }, headers: { origin: 'https://evil.example' } })).status).toBe(403);
      expect((await call(base, 'POST', '/api/auth/google', { body: { pad: 'x'.repeat(9000) } })).status).toBe(413);

      // sign in two friends
      const asha = await signIn(base, 'g-asha', 'Asha Rao');
      expect(asha.status).toBe(200);
      expect(asha.setCookie).toMatch(/^folonomy_session=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Secure; Max-Age=2592000$/);
      expect(asha.json.user).toMatchObject({ displayName: 'Asha Rao', email: 'g-asha@example.test' });
      const bilal = await signIn(base, 'g-bilal', 'Bilal Khan');
      const ashaId = asha.json.user.id;
      const bilalId = bilal.json.user.id;
      const me = await call(base, 'GET', '/api/me', { cookie: asha.cookie });
      expect(me.json).toMatchObject({ user: { id: ashaId, displayName: 'Asha Rao' }, rooms: [], accounts: true, guests: false });
      expect((await call(base, 'GET', '/api/me')).json.user).toBe(null);

      // no account: cannot create or take a seat; may watch
      const anon = await open();
      expect(await anon.req({ t: 'create', name: 'Mallory' }, isJoined)).toMatchObject({ t: 'error', code: 'signin' });
      // the cookie does not count on a socket opened by another site
      const xsite = await open({ cookie: asha.cookie, origin: 'https://evil.example' });
      expect(await xsite.req({ t: 'create', name: 'x' }, isJoined)).toMatchObject({ t: 'error', code: 'signin' });

      // Asha creates (seat name = display name), Bilal joins, a computer is added
      const a1 = await open({ cookie: asha.cookie, origin: base });
      const joinedA = await a1.req({ t: 'create', name: 'Ignored' }, isJoined);
      expect(joinedA).toMatchObject({ t: 'joined', role: 'player', userId: ashaId });
      const code = joinedA.code;
      expect((await call(base, 'GET', '/api/me', { cookie: asha.cookie })).json.rooms).toEqual([{ code, role: 'player', started: false, over: false }]);
      expect(await anon.req({ t: 'join', code, name: 'Mallory' }, isJoined)).toMatchObject({ t: 'error', code: 'signin' });
      expect(await anon.req({ t: 'join', code, name: 'Watcher', spectator: true }, isJoined)).toMatchObject({ t: 'joined', role: 'spectator', userId: null });
      const b1 = await open({ cookie: bilal.cookie });
      const joinedB = await b1.req({ t: 'join', code, name: 'Whatever' }, isJoined);
      expect(joinedB).toMatchObject({ t: 'joined', role: 'player', userId: bilalId });
      await a1.req({ t: 'addBot' }, roomWhere((m) => m.members.some((x) => x.bot)));
      const lobby = a1.lastRoom();
      expect(lobby.members.map((m) => [m.name, m.userId])).toEqual([['Asha Rao', ashaId], ['Watcher', null], ['Bilal Khan', bilalId], ['Byte', null]]);
      expect(lobby.members[0].picture).toBe('https://lh3.googleusercontent.com/a/g-asha');
      expect(JSON.stringify(lobby)).not.toContain('@example.test');

      // a different account cannot take Asha's seat with her token
      expect(await b1.req({ t: 'resume', code, token: joinedA.token }, isJoined)).toMatchObject({ t: 'resumeFailed' });

      const started = await a1.req({ t: 'start' }, roomWhere((m) => m.game));
      expect(started.gameId).toMatch(/^[0-9a-f-]{36}$/);

      // Bilal's new phone: sign in there, join with the code, and get the SAME seat (not a spectator)
      const b2 = await open({ cookie: bilal.cookie });
      expect(await b2.req({ t: 'join', code, spectator: false }, isJoined)).toMatchObject({ t: 'joined', role: 'player', you: joinedB.you, userId: bilalId });

      // the host ends the game: recorded once
      const over = await a1.req({ t: 'endGame' }, roomWhere((m) => m.game && m.game.phase === 'over'));
      expect(over.game.winner).toBe(joinedA.you);
      await a1.req({ t: 'chat', text: 'gg' }, roomWhere((m) => m.chat.some((c) => c.text === 'gg'))); // another commit: no second record
      // members only: not signed in = 401
      expect((await call(base, 'GET', `/api/profile/${ashaId}`)).status).toBe(401);
      expect((await call(base, 'GET', '/api/leaderboard')).json).toEqual({ error: 'Sign in to see profiles and the leaderboard.' });
      let pa = (await call(base, 'GET', `/api/profile/${ashaId}`, { cookie: bilal.cookie })).json;
      expect(pa.stats).toEqual({ games: 1, wins: 1, winRate: 1, bestNetWorth: 1500, currentStreak: 1 });
      expect(pa.recent[0]).toMatchObject({ gameId: started.gameId, roomCode: code, place: 1, seats: 3, endedEarly: true, won: true, netWorth: 1500 });

      // rematch without the computer; Bilal leaves; the host removes him: Asha is last standing (a normal win)
      await a1.req({ t: 'rematch' }, roomWhere((m) => !m.game));
      await a1.req({ t: 'removeBot', id: a1.lastRoom().members.find((x) => x.bot).id }, roomWhere((m) => !m.members.some((x) => x.bot)));
      const g2 = await a1.req({ t: 'start' }, roomWhere((m) => m.game && m.game.phase !== 'over'));
      expect(g2.gameId).not.toBe(started.gameId);
      await b1.close(); await b2.close();
      await a1.wait(roomWhere((m) => m.members.some((x) => x.id === joinedB.you && !x.online)), a1.msgs.length - 1);
      const won = await a1.req({ t: 'removePlayer', id: joinedB.you }, roomWhere((m) => m.game && m.game.phase === 'over'));
      expect(won.game.endedEarly).toBeUndefined();
      pa = (await call(base, 'GET', `/api/profile/${ashaId}`, { cookie: asha.cookie })).json;
      expect(pa.stats).toMatchObject({ games: 2, wins: 2, currentStreak: 2 });
      expect(pa.recent[0]).toMatchObject({ gameId: g2.gameId, endedEarly: false, place: 1, seats: 2 });
      const pb = (await call(base, 'GET', `/api/profile/${bilalId}`, { cookie: asha.cookie })).json;
      expect(pb.stats).toEqual({ games: 2, wins: 0, winRate: 0, bestNetWorth: 1500, currentStreak: 0 });
      expect(pb.recent.map((r) => [r.place, r.bankrupt])).toEqual([[2, true], [2, false]]);
      const lb = (await call(base, 'GET', '/api/leaderboard', { cookie: asha.cookie })).json;
      expect(lb.wins.map((r) => [r.displayName, r.wins])).toEqual([['Asha Rao', 2]]);
      expect(lb.winRate).toEqual([]); // nobody has 3 games yet
      expect(lb.bestNetWorth.map((r) => r.displayName)).toEqual(['Asha Rao', 'Bilal Khan']);
      expect(JSON.stringify([pa, pb, lb])).not.toContain('@');
      expect((await call(base, 'GET', '/api/profile/nope', { cookie: asha.cookie })).status).toBe(404);

      // display names
      expect((await call(base, 'PATCH', '/api/me', { cookie: bilal.cookie, body: { display_name: 'asha rao' } })).status).toBe(409);
      expect((await call(base, 'PATCH', '/api/me', { cookie: bilal.cookie, body: { display_name: '<x>' } })).status).toBe(200);
      expect((await call(base, 'PATCH', '/api/me', { cookie: bilal.cookie, body: { display_name: 'B' } })).json.user.displayName).toBe('B');
      expect((await call(base, 'PATCH', '/api/me', { body: { display_name: 'Nobody' } })).status).toBe(401);
      expect((await call(base, 'PATCH', '/api/me', { cookie: bilal.cookie, body: { display_name: 'x'.repeat(25) } })).status).toBe(400);

      // sign-in attempts are rate limited per address
      let last;
      for (let i = 0; i < 21; i++) last = await call(base, 'POST', '/api/auth/google', { body: { credential: 'a.b.c' }, headers: { 'cf-connecting-ip': '198.51.100.7' } });
      expect(last.status).toBe(429);

      // sign out: the session is gone at once, also for new sockets
      const lo = await call(base, 'POST', '/api/auth/logout', { cookie: bilal.cookie, body: {} });
      expect(lo.json).toEqual({ ok: true });
      expect(lo.headers.get('set-cookie')).toMatch(/Max-Age=0/);
      expect((await call(base, 'GET', '/api/me', { cookie: bilal.cookie })).json.user).toBe(null);
      const b3 = await open({ cookie: bilal.cookie });
      expect(await b3.req({ t: 'create' }, isJoined)).toMatchObject({ t: 'error', code: 'signin' });

      // restart with the same STATE_DIR: the finished game is not recorded again
      for (const c of sockets) await c.close();
      await srv.stop();
      srv = await startServer({ GOOGLE_CLIENT_ID: CLIENT_ID }, dir);
      expect((await call(srv.base, 'GET', `/api/profile/${ashaId}`, { cookie: asha.cookie })).json.stats.games).toBe(2);
      const a2 = client(srv.port, { cookie: asha.cookie });
      sockets.push(a2);
      await a2.open();
      expect(await a2.req({ t: 'join', code }, isJoined)).toMatchObject({ t: 'joined', you: joinedA.you }); // the session survived the restart
      await a2.close();
      const logs = srv.out.text;
      await srv.stop();
      const file = new DatabaseSync(path.join(dir, 'folonomy.db'), { readOnly: true });
      expect(file.prepare('SELECT COUNT(*) n FROM games').get().n).toBe(2);
      expect(file.prepare('SELECT COUNT(*) n FROM game_players').get().n).toBe(5);
      expect(file.prepare("SELECT is_computer, user_id FROM game_players WHERE seat_name = 'Byte'").get()).toEqual({ is_computer: 1, user_id: null });
      expect(file.prepare('SELECT COUNT(*) n FROM sessions').get().n).toBe(1); // Asha's; Bilal signed out
      file.close();
      // logs never carry tokens or email addresses
      for (const text of [logs]) {
        expect(text).not.toContain('@example.test');
        expect(text).not.toContain(asha.cookie.split('=')[1]);
      }
    } finally {
      for (const c of sockets) await c.close().catch(() => {});
      if (srv) await srv.stop().catch(() => {});
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 60000);
});

describe('v0.3.1: lobby rename, client routes', () => {
  it('a new display name renames the seat in a lobby, not in a running game', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folonomy-ren-'));
    const srv = await startServer({ GOOGLE_CLIENT_ID: CLIENT_ID }, dir);
    const socks = [];
    try {
      const asha = await signIn(srv.base, 'g-asha', 'Asha Rao');
      const bilal = await signIn(srv.base, 'g-bilal', 'Bilal Khan');
      const a = client(srv.port, { cookie: asha.cookie }); socks.push(a); await a.open();
      const b = client(srv.port, { cookie: bilal.cookie }); socks.push(b); await b.open();
      const code = (await a.req({ t: 'create' }, isJoined)).code;
      await b.req({ t: 'join', code }, isJoined);
      await a.wait(roomWhere((m) => m.members.length === 2));
      // a second lobby (Chitra's) where an anonymous watcher already uses the new name: Bilal's seat there keeps its name
      const chitra = await signIn(srv.base, 'g-chitra', 'Chitra');
      const c = client(srv.port, { cookie: chitra.cookie }); socks.push(c); await c.open();
      const code2 = (await c.req({ t: 'create' }, isJoined)).code;
      const w = client(srv.port); socks.push(w); await w.open();
      await w.req({ t: 'join', code: code2, name: 'Bilal K', spectator: true }, isJoined);
      const b2 = client(srv.port, { cookie: bilal.cookie }); socks.push(b2); await b2.open();
      await b2.req({ t: 'join', code: code2 }, isJoined);
      const r = await call(srv.base, 'PATCH', '/api/me', { cookie: bilal.cookie, body: { display_name: 'Bilal K' } });
      expect(r.status).toBe(200);
      const renamed = await a.wait(roomWhere((m) => m.members.some((x) => x.name === 'Bilal K')), a.msgs.length - 1);
      expect(renamed.chat.some((x) => x.kind === 'system' && x.text === 'Bilal Khan is now called Bilal K.')).toBe(true);
      await c.req({ t: 'chat', text: 'check' }, roomWhere((m) => m.chat.some((x) => x.text === 'check')));
      expect(c.lastRoom().members.map((x) => x.name)).toEqual(['Chitra', 'Bilal K', 'Bilal Khan']);
      expect((await call(srv.base, 'GET', '/api/me', { cookie: bilal.cookie })).json.rooms.map((x) => x.code).sort()).toEqual([code, code2].sort());
      // mid-game: names stay as they were
      await a.req({ t: 'start' }, roomWhere((m) => m.game));
      await call(srv.base, 'PATCH', '/api/me', { cookie: bilal.cookie, body: { display_name: 'BK' } });
      const after = await a.req({ t: 'chat', text: 'hi' }, roomWhere((m) => m.chat.some((x) => x.text === 'hi')));
      expect(after.members.map((x) => x.name)).toEqual(['Asha Rao', 'Bilal K']);
      expect(after.game.players.map((x) => x.name)).toEqual(['Asha Rao', 'Bilal K']);
    } finally {
      for (const c of socks) await c.close().catch(() => {});
      await srv.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 30000);

  it('client routes get index.html; /api, /ws, /assets, /shared, /lite keep their own handling', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folonomy-routes-'));
    const srv = await startServer({}, dir); // accounts off: profiles and the leaderboard stay open
    try {
      const home = await fetch(`${srv.base}/`);
      const indexHtml = await home.text();
      for (const p of ['/r/ABCD', '/u/0123456789abcdef', '/leaderboard', '/rules', '/some/unknown/page']) {
        const r = await fetch(srv.base + p);
        expect([p, r.status, r.headers.get('content-type')]).toEqual([p, 200, 'text/html; charset=utf-8']);
        expect(r.headers.get('content-security-policy')).toContain('gsi/client');
        expect(await r.text()).toBe(indexHtml);
      }
      const st = async (p) => (await fetch(srv.base + p)).status;
      expect(await st('/assets/missing-file.js')).toBe(404);
      expect(await st('/missing.js')).toBe(404);
      expect(await st('/shared/nope.js')).toBe(404);
      expect(await st('/shared/engine.js')).toBe(200);
      expect(await st('/lite/')).toBe(200);
      expect(await st('/lite/missing.css')).toBe(404);
      expect(await st('/ws')).toBe(426);
      const api404 = await fetch(`${srv.base}/api/nothing-here`);
      expect([api404.status, (await api404.json()).error]).toEqual([404, 'Not found.']);
      expect((await fetch(`${srv.base}/api/theme`)).headers.get('content-type')).toContain('application/json');
      expect(await st('/api/leaderboard')).toBe(200); // accounts off: open
      // the lite page works from a deep link too (absolute asset paths)
      expect(await (await fetch(`${srv.base}/lite/`)).text()).toContain('src="/lite/app.js"');
    } finally {
      await srv.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 30000);
});

describe('guest modes', () => {
  it('ALLOW_GUESTS=1 keeps guest play with accounts on; no GOOGLE_CLIENT_ID = accounts off', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folonomy-guest-'));
    const s1 = await startServer({ GOOGLE_CLIENT_ID: CLIENT_ID, ALLOW_GUESTS: '1' }, dir);
    const s2 = await startServer({}, fs.mkdtempSync(path.join(os.tmpdir(), 'folonomy-off-')));
    try {
      expect((await call(s1.base, 'GET', '/api/auth/config')).json).toEqual({ accounts: true, guests: true, googleClientId: CLIENT_ID });
      const g = client(s1.port);
      await g.open();
      expect(await g.req({ t: 'create', name: 'Guest Gita' }, isJoined)).toMatchObject({ t: 'joined', role: 'player', userId: null });
      await g.close();

      expect((await call(s2.base, 'GET', '/api/auth/config')).json).toEqual({ accounts: false, guests: true, googleClientId: null });
      expect((await call(s2.base, 'POST', '/api/auth/google', { body: { credential: 'a.b.c' } })).status).toBe(404);
      const h = client(s2.port);
      await h.open();
      expect(await h.req({ t: 'create', name: 'Hari' }, isJoined)).toMatchObject({ t: 'joined', role: 'player' });
      await h.close();
    } finally {
      await s1.stop();
      await s2.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 30000);
});
