// Folonomy game server: serves the built frontend and runs rooms over WebSocket (/ws).
// Server-authoritative: clients send intents, the engine decides. Writes only to STATE_DIR (room snapshot and
// the accounts database), never to the app folder.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createGame, act, cleanSettings, defaultSettings, MAX_PLAYERS, whoMustAct, finalStandings, migrateGame } from '../shared/engine.js';
import THEME from '../shared/theme.js';
import { botAction, botFallback, BOT_NAMES } from '../shared/bot.js';
import { freeAvatar, isAvatar } from '../shared/avatars.js';
// node:sqlite prints an "experimental" warning when it loads; drop only that one line, keep every other warning.
process.removeAllListeners('warning');
process.on('warning', (w) => {
  if (w && w.name === 'ExperimentalWarning' && /SQLite/i.test(w.message)) return;
  console.warn(`${w.name}: ${w.message}`);
});
const { openDb } = await import('./db.js');
import { createKeyStore, GOOGLE_JWKS_URL, parseCookies, COOKIE_NAME, sameOrigin } from './auth.js';
import { createApi } from './api.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
// Frontend: STATIC_DIR if set; else the React client build in client/dist, but ONLY when the build marked
// itself finished (client/dist/.folonomy-ready next to index.html); else the plain lite/ client.
// The lite client is always reachable at /lite/ as a fallback.
const pickStatic = () => {
  if (process.env.STATIC_DIR) return path.resolve(process.env.STATIC_DIR);
  const react = path.join(ROOT, 'client', 'dist');
  if (fs.existsSync(path.join(react, 'index.html')) && fs.existsSync(path.join(react, '.folonomy-ready'))) return react;
  return path.join(ROOT, 'lite');
};
const STATIC = pickStatic();
const LITE = path.join(ROOT, 'lite');
const AUCTION_SECONDS = Number(process.env.AUCTION_SECONDS || 12);
const ROOM_IDLE_MS = 6 * 60 * 60 * 1000;
const BOT_MIN_MS = Number(process.env.BOT_MIN_MS || 800);
const BOT_MAX_MS = Number(process.env.BOT_MAX_MS || 1500);
const BOT_FAST_MS = Number(process.env.BOT_FAST_MS || 150);
const HOST_GRACE_MS = Number(process.env.HOST_GRACE_MS || 20000);
const ROOMS_PER_IP = Number(process.env.ROOMS_PER_IP || 3);
const SOCKETS_PER_IP = Number(process.env.SOCKETS_PER_IP || 40);
const LOBBY_IDLE_MS = Number(process.env.LOBBY_IDLE_MS || 10 * 60 * 1000); // empty lobbies go after 10 min
const DEBT_SECONDS = Number(process.env.DEBT_SECONDS || 90); // then the server reminds (v0.4.4 default) or, with autoRaise on, settles the debt itself
const STANDIN_AFTER_MS = Number(process.env.STANDIN_AFTER_MS || 45000); // a computer covers a player offline this long
const AUTO_END_MS = Number(process.env.AUTO_END_MS || 3000); // grace before an automatic end of turn
const HOLD_MS = Number(process.env.HOLD_MS || 10000); // 'Wait' adds this much, at most twice
// v0.3.2: saved games, pause requests, end-game votes.
const GAME_KEEP_MS = Number(process.env.GAME_KEEP_MS || 14 * 24 * 60 * 60 * 1000); // a started game is kept 14 days after its last activity
const SAVED_PER_IP = Number(process.env.SAVED_PER_IP || 10); // saved games (nobody online) per address
const END_VOTE_MS = Number(process.env.END_VOTE_MS || 60000);
const END_VOTE_COOLDOWN_MS = Number(process.env.END_VOTE_COOLDOWN_MS || 30000);
const PAUSE_REQUEST_MS = Number(process.env.PAUSE_REQUEST_MS || 120000);
const PAUSED_MSG = 'The game is paused. The host can resume it.';
const MANAGE_ACTIONS = new Set(['build', 'sell', 'mortgage', 'unmortgage', 'proposeTrade', 'cancelTrade', 'acceptTrade', 'declineTrade', 'takeover', 'takeLoan',
  'repayLoan', 'loanInterestOnly', 'buyBond', 'loanAsk', 'loanOffer', 'loanAccept', 'loanCounter', 'loanCounterAnswer', 'loanRepay', 'invest', 'sellShare']);
// v0.4.5 loan requests: an independent clock per request (the turn clock keeps running); last call LOAN_LASTCALL_SECONDS
// before the end. Paused or frozen: the clocks wait and come back with at least LOAN_RESUME_SECONDS.
const LOAN_SECONDS = Math.max(5, Number(process.env.LOAN_SECONDS || 90));
const LOAN_LASTCALL_SECONDS = Math.min(LOAN_SECONDS - 1, Number(process.env.LOAN_LASTCALL_SECONDS || 15));
const LOAN_RESUME_SECONDS = Number(process.env.LOAN_RESUME_SECONDS || 30);
const TAKEOVER_GRACE_MS = Math.max(AUTO_END_MS, Number(process.env.TAKEOVER_GRACE_MS || 12000)); // time to decide on a hostile takeover

// A timer callback must never take the process down (F19).
const safe = (label, fn) => (...args) => {
  try { return fn(...args); } catch (e) { console.error(`${label} failed:`, e); return undefined; }
};
process.on('uncaughtException', (e) => { console.error('uncaught exception (kept running):', e); });
process.on('unhandledRejection', (e) => { console.error('unhandled rejection (kept running):', e); });
const MAX_ROOMS = 200;
const MAX_SPECTATORS = 20;
// Optional: STATE_DIR (a writable folder outside the app) keeps a snapshot of every room so a restart
// can restore games in progress. Without it, rooms live only in memory.
const STATE_DIR = process.env.STATE_DIR || '';
const STATE_FILE = STATE_DIR ? path.join(STATE_DIR, 'folonomy-rooms.json') : '';

// ---------- accounts (v0.3.0, see PROTOCOL.md "Accounts") ----------
const GOOGLE_CLIENT_ID = String(process.env.GOOGLE_CLIENT_ID || '').trim();
const ACCOUNTS = !!GOOGLE_CLIENT_ID;
const GUESTS = !ACCOUNTS || process.env.ALLOW_GUESTS === '1';
const COOKIE_SECURE = process.env.COOKIE_SECURE !== '0';
const DB_FILE = process.env.DB_PATH || (STATE_DIR ? path.join(STATE_DIR, 'folonomy.db') : ':memory:');
// Tests point the key set at a local fake; only a loopback address is accepted for that.
const TEST_JWKS = process.env.FOLONOMY_TEST_JWKS_URL || '';
const JWKS_URL = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(TEST_JWKS) ? TEST_JWKS : GOOGLE_JWKS_URL;
let db;
try {
  db = openDb(DB_FILE);
} catch (e) {
  console.error(`could not open the database at ${DB_FILE} (${e.message}); using memory, so accounts and history are not kept`);
  db = openDb(':memory:');
}
const keyStore = createKeyStore({ url: JWKS_URL });

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
};

// Google Identity Services needs its script, its iframe/styles/requests under /gsi/, and avatar images.
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://accounts.google.com/gsi/client",
  "frame-src https://accounts.google.com/gsi/",
  "connect-src 'self' ws: wss: https://accounts.google.com/gsi/",
  "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/",
  "img-src 'self' data: https://*.googleusercontent.com",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join('; ');

const STATIC_FILE_EXT = new Set([...Object.keys(MIME), '.map', '.jpg', '.jpeg', '.webp', '.gif', '.woff', '.ttf', '.mp3', '.wav']);

// Only these files are served from shared/ (F3: never let a path reach the rest of the project).
const SHARED_FILES = new Set(['engine.js', 'theme.js', 'bot.js']);

function serveStatic(req, res) {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/theme') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache' });
    res.end(JSON.stringify(THEME));
    return;
  }
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { res.writeHead(400); res.end(); return; }
  // No hidden files, no parent segments, no NUL or backslashes, checked AFTER decoding.
  if (/[\\\0]/.test(rel) || rel.split('/').some((seg) => seg.startsWith('.'))) { res.writeHead(400); res.end(); return; }
  if (rel.endsWith('/')) rel += 'index.html';
  let base = STATIC;
  let file;
  if (rel.startsWith('/shared/')) {
    const name = rel.slice('/shared/'.length);
    if (!SHARED_FILES.has(name)) { res.writeHead(404); res.end('Not found'); return; }
    base = path.join(ROOT, 'shared');
    file = path.join(base, name);
  } else {
    if (rel === '/lite' || rel.startsWith('/lite/')) { base = LITE; rel = rel.slice(5) || '/index.html'; if (rel === '/') rel = '/index.html'; }
    file = path.normalize(path.join(base, rel));
  }
  if (!file.startsWith(base + path.sep)) { res.writeHead(400); res.end(); return; }
  const send = (f) => {
    const ext = path.extname(f);
    const headers = {
      'content-type': MIME[ext] || 'application/octet-stream',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'cache-control': f.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    };
    if (ext === '.html') headers['content-security-policy'] = CSP;
    res.writeHead(200, headers);
    fs.createReadStream(f).on('error', () => res.destroy()).pipe(res);
  };
  fs.stat(file, (e, st) => {
    if (!e && st.isFile()) send(file);
    else if (base !== STATIC && base !== LITE) { res.writeHead(404); res.end('Not found'); } // /shared/
    else if (base === LITE && path.extname(rel)) { res.writeHead(404); res.end('Not found'); } // lite: as before
    // React client: a missing build file is a real 404 (never HTML in place of a script); every other path is a
    // client route (/r/:code, /u/:id, /leaderboard, /rules, ...) and gets index.html, so the app shows its own 404.
    else if (rel.startsWith('/assets/') || STATIC_FILE_EXT.has(path.extname(rel).toLowerCase())) { res.writeHead(404); res.end('Not found'); }
    else send(path.join(base, 'index.html'));
  });
}

const server = http.createServer((req, res) => {
  try {
    const pathname = new URL(req.url, 'http://x').pathname;
    if (api.handles(pathname)) { api.handle(req, res, pathname); return; }
    if (pathname === '/ws') { res.writeHead(426, { 'content-type': 'text/plain; charset=utf-8', upgrade: 'websocket' }); res.end('This address is for the game connection (WebSocket).'); return; }
    serveStatic(req, res);
  } catch (e) {
    console.error('http error', e.message);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});
server.on('clientError', (e, socket) => { socket.destroy(); });

// ---------- rooms ----------
const rooms = new Map();
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const newCode = () => {
  for (let k = 0; k < 1000; k++) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
    if (!rooms.has(c)) return c;
  }
  throw new Error('no codes left');
};
const newId = () => crypto.randomBytes(6).toString('hex');
const newToken = () => crypto.randomBytes(24).toString('hex');
const rng = () => crypto.randomInt(0, 2 ** 32) / 2 ** 32;
const fmtMoney = (n) => `${THEME.currency || ''}${Math.round(n).toLocaleString('en-IN')}`;

function cleanName(n) {
  return String(n || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 18);
}

function makeRoom(ip) {
  const code = newCode();
  const room = {
    code,
    creatorIp: ip || '',
    lastOnline: Date.now(),
    hostId: null,
    members: [], // {id, name, token, role: 'player'|'spectator', sockets:Set}
    settings: defaultSettings(THEME),
    game: null,
    chat: [],
    chatSeq: 0,
    touched: Date.now(),
    turnTimer: null,
    turnDeadline: null,
    auctionTimer: null,
    auctionDeadline: null,
  };
  rooms.set(code, room);
  return room;
}

let saveTimer = null;
function saveSoon() {
  if (!STATE_FILE || saveTimer) return;
  saveTimer = setTimeout(saveNow, 1000);
}
function saveNow() {
  if (!STATE_FILE) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  {
    try {
      const data = [...rooms.values()].map((r) => ({
        code: r.code, hostId: r.hostId, settings: r.settings, game: r.game, chat: r.chat.slice(-60), chatSeq: r.chatSeq, touched: r.touched, creatorIp: r.creatorIp,
        gameId: r.gameId || null, startedAt: r.startedAt || null, recorded: !!r.recorded, paused: r.paused || null,
        members: r.members.map((m) => ({
          id: m.id, name: m.name, token: m.token, role: m.role, bot: !!m.bot, standIn: !!m.standIn, userId: m.userId || null, picture: m.picture || null, avatar: m.avatar || null,
        })),
      }));
      const tmp = `${STATE_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ v: 1, savedAt: Date.now(), rooms: data }));
      fs.renameSync(tmp, STATE_FILE);
    } catch (e) {
      console.error('could not save room snapshot:', e.message);
    }
  }
}
// How long a room with nobody online is kept after its last activity.
const keepFor = (r) => (r.game && r.game.phase !== 'over' ? GAME_KEEP_MS : ROOM_IDLE_MS);
const humanOnline = (room) => room.members.some((x) => !x.bot && x.sockets.size);

function freshGrace(room) {
  const now = Date.now();
  for (const x of room.members) if (!x.sockets.size && x.offlineSince) x.offlineSince = now;
}

function restoreRooms() {
  if (!STATE_FILE || !fs.existsSync(STATE_FILE)) return 0;
  try {
    const data = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    for (const r of data.rooms || []) {
      if (Date.now() - r.touched > keepFor(r)) continue;
      const room = {
        ...r, members: r.members.map((m) => ({ ...m, sockets: new Set() })), chat: r.chat || [], chatSeq: r.chatSeq || 0,
        turnTimer: null, turnDeadline: null, auctionTimer: null, auctionDeadline: null, lastFx: [], botTimer: null,
        debtTimer: null, debtDeadline: null, lastOnline: Date.now(),
      };
      for (const m of room.members) m.offlineSince = Date.now();
      for (const m of room.members) if (m.role === 'player' && !isAvatar(m.avatar)) m.avatar = pickAvatar(room); // saved before characters
      rooms.set(room.code, room);
      if (room.game && room.game.phase === 'over' && !room.recorded) recordFinished(room); // ended just before a restart
      if (room.game && (room.game.themeVersion || 0) !== (THEME.version || 0)) closeOldBoardGame(room);
      // v0.4.2 on a v0.4.0/v0.4.1 save (same board): new house rules default ON, new fields filled in
      if (room.game) migrateGame(room.game, THEME);
      room.settings = cleanSettings({}, { ...defaultSettings(THEME), ...(room.settings || {}) });
      room.settings.ipo = false; // v0.4.4: the IPO rule is out of play, restored lobbies included
      if (room.game) { schedule(room); scheduleBots(room); }
    }
    return rooms.size;
  } catch (e) {
    console.error('could not restore rooms:', e.message);
    return 0;
  }
}

// A saved game made on another board version (square places, prices) cannot go on under this one: the room goes
// back to its lobby, with the same members, and says why. Finished games were already recorded above.
function closeOldBoardGame(room) {
  const wasOver = room.game.phase === 'over';
  room.game = null;
  room.gameId = null; room.startedAt = null; room.recorded = false;
  room.paused = null; room.pauseRequest = null; room.endVote = null;
  room.lastFx = [];
  room.settings = cleanSettings({}, { ...defaultSettings(THEME), ...(room.settings || {}), startingCash: THEME.startingCash, ipo: false });
  for (const m of room.members) if (m.standIn) m.standIn = false;
  addChat(room, null, wasOver ? 'The board has changed since this game. Back in the lobby for a new game.' : 'This game was on the old board, so it has been closed. Start a new game.', 'system');
  console.log(`room ${room.code}: closed a game saved on an older board version`);
}

// Characters (shared/avatars.js): every seat gets a different one; the wanted one if it is free.
const pickAvatar = (room, wanted, prefer) => freeAvatar(room.members.map((x) => x.avatar).filter(Boolean), wanted, prefer);

function publicMember(m) {
  const out = { id: m.id, name: m.name, role: m.role, online: m.bot ? true : m.sockets.size > 0, userId: m.userId || null };
  if (m.picture) out.picture = m.picture;
  if (m.bot) out.bot = true;
  if (m.standIn) out.standIn = true;
  if (m.avatar) out.avatar = m.avatar;
  return out;
}

// ---------- computer players ----------
function botTick(room) {
  room.botTimer = null;
  const g = room.game;
  if (!g || g.phase === 'over' || room.paused) return;
  const bots = room.members.filter((m) => m.bot);
  // rotate who goes first so several computers in an auction take turns
  room.botRot = ((room.botRot || 0) + 1) % Math.max(1, bots.length);
  const order = bots.slice(room.botRot).concat(bots.slice(0, room.botRot));
  const botIds = new Set(bots.map((b) => b.id));
  for (const b of order) {
    const a = botAction(g, THEME, b.id, botIds);
    if (!a) continue;
    let r = act(g, b.id, a, THEME, rng);
    if (r.error) {
      const fb = botFallback(g, b.id);
      console.error(`computer ${b.name} was refused (${r.error}) for`, JSON.stringify(a), 'fallback', JSON.stringify(fb));
      if (fb) r = act(g, b.id, fb, THEME, rng);
    }
    if (r.error) continue;
    commit(room, r.state);
    return;
  }
}
function scheduleBots(room) {
  if (room.botTimer) return; // the pending tick re-reads the state when it fires
  const g = room.game;
  if (!g || g.phase === 'over' || room.paused) return;
  const bots = room.members.filter((m) => m.bot);
  const botIds = new Set(bots.map((b) => b.id));
  if (!bots.length || !bots.some((b) => botAction(g, THEME, b.id, botIds))) return;
  const humansIn = g.players.some((p) => !p.bankrupt && !botIds.has(p.id));
  const delay = humansIn ? BOT_MIN_MS + Math.floor(rng() * (BOT_MAX_MS - BOT_MIN_MS)) : BOT_FAST_MS;
  room.botTimer = setTimeout(safe('computer move', () => botTick(room)), delay);
}

function snapshot(room) {
  let game = null;
  if (room.game) {
    const { fxList, ...rest } = room.game;
    game = { ...rest, log: rest.log.slice(-80) };
  }
  return {
    t: 'room',
    code: room.code,
    hostId: room.hostId,
    members: room.members.map(publicMember),
    settings: room.settings,
    game,
    fx: room.lastFx || [],
    chat: room.chat.slice(-60),
    turnDeadline: room.turnDeadline,
    auctionDeadline: room.auctionDeadline,
    debtDeadline: room.debtDeadline || null,
    loanDeadlines: room.loanDeadlines || {},
    autoEndAt: room.autoEndAt || null,
    gameId: room.gameId || null,
    paused: room.paused || null,
    pauseRequest: room.pauseRequest || null,
    endVote: room.endVote ? { by: room.endVote.by, deadline: room.endVote.deadline, yes: room.endVote.yes, need: room.endVote.need } : null,
    serverNow: Date.now(),
  };
}

function broadcast(room) {
  saveSoon();
  const snap = snapshot(room);
  for (const m of room.members) {
    const msg = JSON.stringify({ ...snap, you: m.id });
    for (const ws of m.sockets) if (ws.readyState === 1) ws.send(msg);
  }
  room.lastFx = [];
}

function armAutoEnd(room, ms) {
  clearTimeout(room.autoEndTimer);
  room.autoEndAt = Date.now() + ms;
  room.autoEndTimer = setTimeout(safe('auto end turn', () => {
    room.autoEndTimer = null;
    room.autoEndAt = null;
    const g = room.game;
    if (!g || g.phase !== 'end' || g.debts.length) return;
    const r = act(g, g.players[g.turn].id, { type: 'endTurn' }, THEME, rng);
    if (!r.error) commit(room, r.state);
  }), ms);
}

function schedule(room) {
  scheduleClocks(room);
  armLoanClock(room);
}
function scheduleClocks(room) {
  clearTimeout(room.turnTimer);
  clearTimeout(room.auctionTimer);
  clearTimeout(room.debtTimer);
  clearTimeout(room.autoEndTimer);
  room.autoEndTimer = null;
  room.autoEndAt = null;
  room.turnTimer = null;
  room.turnDeadline = null;
  room.auctionTimer = null;
  room.auctionDeadline = null;
  room.debtTimer = null;
  room.debtDeadline = null;
  const g = room.game;
  if (!g || g.phase === 'over') return;
  if (room.paused) return; // every clock stays frozen until the host resumes
  // Nobody here, nothing moves: with no human connected the clocks wait (attach() restarts them).
  if (!humanOnline(room)) { room.frozen = true; return; }
  room.frozen = false;
  if (g.debts.length) {
    // Debt clock (F4): if the debtor does nothing, the server sells and mortgages for them, then pays or
    // declares bankruptcy, exactly as a computer would.
    room.debtDeadline = Date.now() + DEBT_SECONDS * 1000;
    room.debtTimer = setTimeout(safe('debt clock', () => settleDebt(room)), DEBT_SECONDS * 1000);
    return;
  }
  if (g.phase === 'auction') {
    const ms = AUCTION_SECONDS * 1000;
    room.auctionDeadline = Date.now() + ms;
    room.auctionTimer = setTimeout(safe('auction clock', () => runSystem(room, { type: 'auctionClose' })), ms);
    return;
  }
  const secs = g.settings.turnTimer;
  if (secs > 0) {
    room.turnDeadline = Date.now() + secs * 1000;
    room.turnTimer = setTimeout(safe('turn clock', () => runSystem(room, { type: 'timeout' })), secs * 1000);
  }
  // Auto end turn: the landing is resolved (phase 'end' means no double to roll again and nothing to buy),
  // so a human's turn ends by itself after a short grace. Computers end their own turns.
  if (g.phase === 'end' && g.settings.autoEndTurn !== false) {
    const cur = room.members.find((x) => x.id === g.players[g.turn].id);
    if (cur && !cur.bot) {
      room.autoEnd = { resets: 0, holds: 0 };
      const offer = g.takeover && g.takeover.pid === cur.id && g.takeover.turnNo === (g.turnNo || 0);
      armAutoEnd(room, offer ? TAKEOVER_GRACE_MS : AUTO_END_MS);
    }
  }
}

function armLoanClock(room) {
  clearTimeout(room.loanTimer);
  room.loanTimer = null;
  const g = room.game;
  if (!g || g.phase === 'over' || !(g.loanAsks || []).length) { room.loanDeadlines = {}; return; }
  const now = Date.now();
  const had = room.loanDeadlines || {};
  const live = {};
  for (const a of g.loanAsks) live[a.id] = had[a.id] || now + LOAN_SECONDS * 1000;
  room.loanDeadlines = live;
  if (room.paused || room.frozen) { room.loanHeld = true; return; }
  if (room.loanHeld) {
    room.loanHeld = false;
    for (const k of Object.keys(live)) live[k] = Math.max(live[k], now + LOAN_RESUME_SECONDS * 1000);
  }
  let at = Infinity; let what = null;
  for (const a of g.loanAsks) {
    const end = live[a.id];
    const lc = end - LOAN_LASTCALL_SECONDS * 1000;
    if (!a.lastCall && lc < at) { at = lc; what = { type: 'loanLastCall', ask: a.id }; }
    if (end < at) { at = end; what = { type: 'loanExpire', ask: a.id }; }
  }
  if (!what) return;
  room.loanTimer = setTimeout(safe('loan clock', () => {
    room.loanTimer = null;
    const before = room.game;
    runSystem(room, what);
    if (room.game === before) armLoanClock(room);
  }), Math.max(0, at - now));
}

function runSystem(room, action) {
  if (!room.game) return;
  const r = act(room.game, '__system__', action, THEME, rng);
  if (r.error) return;
  commit(room, r.state);
}

function settleDebt(room) {
  let g = room.game;
  if (!g || !g.debts.length) return;
  const debtor = g.debts[0].from;
  const name = g.players.find((p) => p.id === debtor)?.name || 'A player';
  // v0.4.4 (the founder: no automatic mortgage): for a HUMAN debtor the clock only reminds unless the room switched
  // "Auto-raise money when the debt clock ends" on. Computers (and a computer standing in) settle their own debts.
  const dm = room.members.find((x) => x.id === debtor);
  if (!(dm && dm.bot) && !g.settings.autoRaise) {
    const d = g.debts[0];
    const cash = g.players.find((p) => p.id === debtor)?.cash || 0;
    const to = d.to ? g.players.find((p) => p.id === d.to)?.name || 'a player' : 'the bank';
    const short = Math.max(0, d.amount - cash);
    addChat(room, null, short > 0
      ? `Reminder: ${name} must raise ${fmtMoney(short)} to pay ${fmtMoney(d.amount)} to ${to}. Sell offices, mortgage or trade; nothing is sold automatically.`
      : `Reminder: ${name} can now pay ${fmtMoney(d.amount)} to ${to}. Tap Pay to go on.`, 'system');
    room.debtReminders = (room.debtReminders || 0) + 1;
    schedule(room); // the next reminder after another DEBT_SECONDS
    return broadcast(room);
  }
  for (let k = 0; k < 80 && g.debts.length && g.debts[0].from === debtor; k++) {
    const a = botAction(g, THEME, debtor) || { type: 'bankrupt' };
    const r = act(g, debtor, a, THEME, rng);
    if (r.error) {
      const r2 = act(g, debtor, { type: 'bankrupt' }, THEME, rng);
      if (r2.error) break;
      g = r2.state;
      break;
    }
    g = r.state;
  }
  addChat(room, null, `Time ran out, so ${name}'s debt was settled automatically.`, 'system');
  commit(room, g, true);
}

function commit(room, next, force = false) {
  const prev = room.game;
  room.game = next;
  room.lastFx = (room.lastFx || []).concat(next.fxList || []);
  // Reset the clocks when the turn, phase, a roll (F5: a double's second roll gets a full clock), the debts,
  // or the auction's top bid changes.
  const debtKey = (g) => (g.debts.length ? `${g.debts[0].from}:${g.debts.length}` : '');
  const changed = force || !prev || prev.turn !== next.turn || prev.phase !== next.phase || debtKey(prev) !== debtKey(next)
    || (prev.rollNo || 0) !== (next.rollNo || 0)
    || (next.auction && (!prev.auction || prev.auction.bidSeq !== next.auction.bidSeq || prev.auction.square !== next.auction.square));
  if (changed) schedule(room); else armLoanClock(room);
  if (next.phase === 'over') {
    if (room.endVote) { clearTimeout(room.endVoteTimer); room.endVote = null; }
    room.paused = null;
    room.pauseRequest = null;
  }
  if (next.phase === 'over' && !room.recorded) recordFinished(room);
  broadcast(room);
  scheduleBots(room);
}

// Store a finished game in the history exactly once (games.id = room.gameId; INSERT OR IGNORE).
function recordFinished(room) {
  const g = room.game;
  if (!g || g.phase !== 'over' || room.recorded) return;
  // v0.4.4: a test-mode game (the host picked dice) never reaches the history or the leaderboard
  if (g.settings && g.settings.testMode) { room.recorded = true; room.testNotRecorded = true; console.log(`room ${room.code}: test-mode game not recorded`); saveSoon(); return; }
  if (!room.gameId) room.gameId = crypto.randomUUID(); // a game restored from a snapshot older than v0.3.0
  try {
    const byId = new Map(room.members.map((m) => [m.id, m]));
    const players = finalStandings(g, THEME).map((r) => {
      const m = byId.get(r.id);
      const gp = g.players.find((p) => p.id === r.id);
      return {
        userId: (m && m.userId) || null, seatName: gp.name, isComputer: !!(m && m.bot && !m.standIn),
        place: r.place, finalNetWorth: r.netWorth, bankrupt: r.bankrupt,
      };
    });
    db.recordGame({
      id: room.gameId, roomCode: room.code, startedAt: room.startedAt || Date.now(), endedAt: Date.now(),
      endedEarly: !!g.endedEarly, winnerUserId: (g.winner && byId.get(g.winner)?.userId) || null, settings: g.settings, players,
    });
    room.recorded = true;
    saveSoon();
  } catch (e) {
    console.error('could not record the finished game:', e.message);
  }
}

// If the host's last tab closes, host controls pass to another online human player (after a short grace
// period, so a page refresh does not move the host).
function handOverHostIfGone(room) {
  const host = room.members.find((x) => x.id === room.hostId);
  if (!host || host.sockets.size) return;
  clearTimeout(room.hostTimer);
  room.hostTimer = setTimeout(safe('host hand-over', () => {
    const h = room.members.find((x) => x.id === room.hostId);
    if (h && h.sockets.size) return;
    const next = room.members.find((x) => x.role === 'player' && !x.bot && x.sockets.size);
    if (!next) return;
    room.hostId = next.id;
    addChat(room, null, `${h ? h.name : 'The host'} left, so ${next.name} is the host now.`, 'system');
    broadcast(room);
  }), HOST_GRACE_MS);
  room.hostTimer.unref?.();
}

function send(ws, obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function err(ws, message, code) { send(ws, code ? { t: 'error', message, code } : { t: 'error', message }); }

// The signed-in account on this socket, re-checked against the database (sign-out and expiry apply at once).
function accountUser(ws) {
  if (!ACCOUNTS || !ws.sessionToken) return null;
  try { return db.userForToken(ws.sessionToken); } catch (e) { console.error('session check failed:', e.message); return null; }
}
const seatNeedsAccount = () => ACCOUNTS && !GUESTS;
function roomsForUser(userId) {
  const out = [];
  for (const r of rooms.values()) {
    const m = r.members.find((x) => x.userId === userId);
    if (!m) continue;
    const players = r.game ? r.game.players.map((p) => p.name) : r.members.filter((x) => x.role === 'player').map((x) => x.name);
    out.push({
      code: r.code, role: m.role, started: !!r.game, over: !!(r.game && r.game.phase === 'over'), paused: !!r.paused, players, lastActivity: r.touched,
    });
  }
  return out;
}
// A new display name also renames the account's seat in any LOBBY (a running or finished game keeps its names).
function renameInLobbies(userId, name) {
  for (const room of rooms.values()) {
    if (room.game) continue;
    const m = room.members.find((x) => x.userId === userId);
    if (!m || m.name === name) continue;
    if (room.members.some((x) => x !== m && x.name.toLowerCase() === name.toLowerCase())) continue; // taken in this room
    const old = m.name;
    m.name = name;
    addChat(room, null, `${old} is now called ${name}.`, 'system');
    broadcast(room);
  }
}
const api = createApi({
  db, config: { clientId: GOOGLE_CLIENT_ID, guests: GUESTS, cookieSecure: COOKIE_SECURE }, keyStore, clientIp, roomsForUser, onRename: renameInLobbies,
});

function attach(ws, room, m) {
  if (ws.room && ws.member) ws.member.sockets.delete(ws);
  ws.room = room;
  ws.member = m;
  m.sockets.add(ws);
  m.offlineSince = null;
  room.touched = Date.now();
  room.lastOnline = Date.now();
  if (room.frozen && room.game && !m.bot) {
    // Someone is back in an empty room: clocks restart with full time, and the others get a fresh grace period
    // before a computer stands in for them (their time away from an empty or saved game does not count).
    freshGrace(room);
    schedule(room);
  }
  send(ws, { t: 'joined', code: room.code, token: m.token, you: m.id, role: m.role, userId: m.userId || null });
  broadcast(room);
}

function addChat(room, from, text, kind = 'chat') {
  room.chatSeq += 1;
  room.chat.push({ seq: room.chatSeq, from, text, kind, at: Date.now() });
  if (room.chat.length > 120) room.chat.splice(0, room.chat.length - 120);
}

// ---------- end-game vote ----------
function cancelEndVote(room, reason) {
  clearTimeout(room.endVoteTimer);
  room.endVoteTimer = null;
  const v = room.endVote;
  if (!v) return;
  room.endVote = null;
  room.voteCooldown = { ...(room.voteCooldown || {}), [v.by]: Date.now() + END_VOTE_COOLDOWN_MS };
  if (reason) addChat(room, null, reason, 'system');
}
// Ends the game when every needed voter who is still connected and still in the game has said yes.
function checkEndVote(room) {
  const v = room.endVote;
  const g = room.game;
  if (!v || !g || g.phase === 'over') return false;
  const blocking = v.need.filter((id) => {
    if (v.yes.includes(id)) return false;
    const mb = room.members.find((x) => x.id === id);
    const gp = g.players.find((p) => p.id === id);
    return mb && !mb.bot && mb.sockets.size && gp && !gp.bankrupt;
  });
  if (blocking.length) return false;
  clearTimeout(room.endVoteTimer);
  room.endVoteTimer = null;
  room.endVote = null;
  addChat(room, null, 'Everyone agreed, so the game ends now. The richest founder wins.', 'system');
  runSystem(room, { type: 'endEarly', reason: 'vote' });
  return true;
}
function pauseNow(room, m) {
  room.paused = { at: Date.now(), by: m.id };
  room.pauseRequest = null;
  cancelEndVote(room, room.endVote ? 'The vote to end the game was cancelled because the game was paused.' : null);
  clearTimeout(room.botTimer);
  room.botTimer = null;
  schedule(room); // clears every clock
  addChat(room, null, `${m.name} paused the game. It is saved for 14 days; the host resumes it when everyone is back.`, 'system');
  broadcast(room);
}

function handle(ws, msg) {
  const t = msg.t;
  if (t === 'create') {
    const user = accountUser(ws);
    if (!user && seatNeedsAccount()) return err(ws, 'Sign in with Google to create a room.', 'signin');
    const name = user ? user.display_name : cleanName(msg.name);
    if (!name) return err(ws, 'Type your name first.');
    // One room per socket: a lobby this socket made and is alone in goes away (F2).
    if (ws.room && !ws.room.game && ws.room.members.length === 1 && ws.member && ws.room.hostId === ws.member.id) {
      deleteRoom(ws.room);
      ws.room = null; ws.member = null;
    }
    const mine = [...rooms.values()].filter((r) => r.creatorIp === ws.ip);
    // Free this address's empty lobbies and finished games nobody is looking at (already recorded), then apply
    // the caps: open rooms (someone online) and saved games (started, nobody online) are counted separately.
    for (const r of mine) if ((!r.game || r.game.phase === 'over') && !r.members.some((x) => x.sockets.size)) deleteRoom(r);
    const left = [...rooms.values()].filter((r) => r.creatorIp === ws.ip);
    if (left.filter((r) => r.members.some((x) => x.sockets.size)).length >= ROOMS_PER_IP) {
      return err(ws, `You already have ${ROOMS_PER_IP} rooms open. Finish or leave one first.`);
    }
    if (left.filter((r) => r.game && !r.members.some((x) => x.sockets.size)).length >= SAVED_PER_IP) {
      return err(ws, `There are already ${SAVED_PER_IP} saved games from this address. Finish or end one first.`);
    }
    if (rooms.size >= MAX_ROOMS) return err(ws, 'The server is full right now. Try again later.');
    const room = makeRoom(ws.ip);
    const m = { id: newId(), name, token: newToken(), role: 'player', sockets: new Set(), userId: user ? user.id : null, picture: (user && user.picture) || null, avatar: freeAvatar([], msg.avatar) };
    room.members.push(m);
    room.hostId = m.id;
    return attach(ws, room, m);
  }
  if (t === 'join') {
    const code = String(msg.code || '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) return err(ws, `No room with code ${code || '(blank)'}. Check the code with your host.`);
    const wantsWatch = !!msg.spectator;
    const players = room.members.filter((x) => x.role === 'player');
    const user = accountUser(ws);
    if (user) {
      // Rejoin by account from any device: this account already has a member here, so attach to it.
      const mine = room.members.find((x) => x.userId === user.id);
      if (mine) {
        if (mine.role === 'spectator' && !wantsWatch && !room.game && players.length < MAX_PLAYERS) { mine.role = 'player'; mine.avatar = pickAvatar(room, msg.avatar); }
        if (mine.standIn) {
          mine.bot = false;
          mine.standIn = false;
          addChat(room, null, `${mine.name} is back and playing again.`, 'system');
        }
        mine.picture = user.picture || null;
        return attach(ws, room, mine);
      }
    }
    if (!wantsWatch && !user && seatNeedsAccount()) return err(ws, 'Sign in with Google to take a seat. You can watch without an account.', 'signin');
    const name = user ? user.display_name : cleanName(msg.name);
    if (!name) return err(ws, 'Type your name first.');
    if (!wantsWatch) {
      if (room.game) return err(ws, 'This game has already started. You can join as a spectator.');
      if (players.length >= MAX_PLAYERS) return err(ws, `The room is full (${MAX_PLAYERS} players). You can watch instead.`);
    } else if (room.members.filter((x) => x.role === 'spectator').length >= MAX_SPECTATORS) {
      return err(ws, 'Too many spectators in this room.');
    }
    // Names are unique across players AND spectators, so nobody can pose as a player in chat (F14).
    if (room.members.some((x) => x.name.toLowerCase() === name.toLowerCase())) {
      return err(ws, user
        ? `Someone in this room is already called ${name}. Change your display name, or ask them to pick another.`
        : 'Someone in this room already has that name. Pick another.', 'nameTaken');
    }
    const m = {
      id: newId(), name, token: newToken(), role: wantsWatch ? 'spectator' : 'player', sockets: new Set(),
      userId: user ? user.id : null, picture: (user && user.picture) || null, avatar: wantsWatch ? null : pickAvatar(room, msg.avatar),
    };
    room.members.push(m);
    if (wantsWatch) addChat(room, null, `${name} is watching.`, 'system');
    return attach(ws, room, m);
  }
  if (t === 'resume') {
    const room = rooms.get(String(msg.code || '').toUpperCase());
    const m = room && typeof msg.token === 'string' && room.members.find((x) => x.token === msg.token);
    if (!m) return send(ws, { t: 'resumeFailed' });
    const user = accountUser(ws);
    if (m.userId && user && user.id !== m.userId) return send(ws, { t: 'resumeFailed' }); // someone else's seat
    if (!m.userId && user && !room.members.some((x) => x.userId === user.id)) {
      // A seat taken as a guest on this device becomes this account's once it signs in.
      m.userId = user.id;
      m.picture = user.picture || null;
    }
    if (m.standIn) {
      m.bot = false;
      m.standIn = false;
      addChat(room, null, `${m.name} is back and playing again.`, 'system');
    }
    return attach(ws, room, m);
  }

  const room = ws.room;
  const m = ws.member;
  if (!room || !m) return err(ws, 'Join a room first.');
  room.touched = Date.now();

  if (t === 'avatar') {
    if (m.role !== 'player') return err(ws, 'Only players pick a character.');
    if (!isAvatar(msg.id)) return err(ws, 'That character does not exist.');
    if (room.members.some((x) => x.id !== m.id && x.avatar === msg.id)) return err(ws, 'Someone in this room already has that character.');
    if (m.avatar === msg.id) return;
    m.avatar = msg.id;
    return broadcast(room);
  }
  if (t === 'chat') {
    const text = String(msg.text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 240);
    if (!text) return undefined;
    const now = Date.now();
    m.chatTimes = (m.chatTimes || []).filter((x) => now - x < 10000);
    if (m.chatTimes.length >= 8) return err(ws, 'Slow down a little.');
    m.chatTimes.push(now);
    addChat(room, m.id, text);
    return broadcast(room);
  }
  if (t === 'settings') {
    if (m.id !== room.hostId) return err(ws, 'Only the host can change settings.');
    if (room.game) return err(ws, 'Settings are locked once the game starts.');
    room.settings = cleanSettings(msg.settings || {}, room.settings);
    return broadcast(room);
  }
  if (t === 'start') {
    if (m.id !== room.hostId) return err(ws, 'Only the host can start.');
    if (room.game) return err(ws, 'The game has already started.');
    const players = room.members.filter((x) => x.role === 'player');
    if (players.length < 2) return err(ws, 'You need at least two players.');
    room.game = createGame({ players: players.map((x) => ({ id: x.id, name: x.name })), settings: room.settings, theme: THEME, rng });
    room.gameId = crypto.randomUUID();
    room.startedAt = Date.now();
    room.recorded = false;
    addChat(room, null, 'The game has started. Good luck.', 'system');
    schedule(room);
    broadcast(room);
    return scheduleBots(room);
  }
  if (t === 'addBot') {
    if (m.id !== room.hostId) return err(ws, 'Only the host can add computer players.');
    if (room.game) return err(ws, 'Add computers before the game starts.');
    const players = room.members.filter((x) => x.role === 'player');
    if (players.length >= MAX_PLAYERS) return err(ws, `The room is full (${MAX_PLAYERS} players).`);
    const taken = new Set(room.members.map((x) => x.name.toLowerCase()));
    let name = cleanName(msg.name);
    if (!name || taken.has(name.toLowerCase())) name = BOT_NAMES.find((n) => !taken.has(n.toLowerCase())) || `Computer ${players.length + 1}`;
    room.members.push({ id: newId(), name, token: newToken(), role: 'player', bot: true, sockets: new Set(), avatar: pickAvatar(room, null, ['robot', 'alien', 'owl']) });
    return broadcast(room);
  }
  if (t === 'removeBot') {
    if (m.id !== room.hostId) return err(ws, 'Only the host can remove computer players.');
    if (room.game) return err(ws, 'Computers cannot be removed once the game starts.');
    const target = room.members.find((x) => x.id === msg.id && x.bot);
    if (!target) return err(ws, 'That computer player is not in this room.');
    room.members = room.members.filter((x) => x.id !== target.id);
    return broadcast(room);
  }
  if (t === 'takeOver') {
    if (m.id !== room.hostId) return err(ws, 'Only the host can hand a seat to a computer.');
    if (!room.game || room.game.phase === 'over') return err(ws, 'No game is running.');
    const target = room.members.find((x) => x.id === msg.id && x.role === 'player');
    if (!target || target.bot) return err(ws, 'Pick a human player.');
    if (target.sockets.size) return err(ws, `${target.name} is online. A computer can only stand in for someone who has left.`);
    target.bot = true;
    target.standIn = true; // a stand-in: the human gets the seat back by reopening the game
    addChat(room, null, `A computer is playing for ${target.name} until they come back.`, 'system');
    broadcast(room);
    return scheduleBots(room);
  }
  if (t === 'removePlayer') {
    if (m.id !== room.hostId) return err(ws, 'Only the host can remove a player.');
    if (!room.game || room.game.phase === 'over') return err(ws, 'No game is running.');
    const target = room.members.find((x) => x.id === msg.id && x.role === 'player' && (!x.bot || x.standIn));
    const gp = target && room.game.players.find((p) => p.id === target.id);
    if (!target || !gp || gp.bankrupt) return err(ws, 'Pick a player who is still in the game.');
    if (target.sockets.size) return err(ws, `${target.name} is online. Only an absent player can be removed.`);
    const r = act(room.game, '__system__', { type: 'forfeit', pid: target.id }, THEME, rng);
    if (r.error) return err(ws, r.error);
    target.bot = false; target.standIn = false;
    addChat(room, null, `The host removed ${target.name} from the game. Their properties went back to the bank.`, 'system');
    return commit(room, r.state, true);
  }
  if (t === 'reseat') {
    // A friend whose phone died rejoins on a new device as a spectator; the host gives them their seat back.
    if (m.id !== room.hostId) return err(ws, 'Only the host can move a seat.');
    if (!room.game) return err(ws, 'No game is running.');
    const seat = room.members.find((x) => x.id === msg.player && x.role === 'player' && (!x.bot || x.standIn));
    const watcher = room.members.find((x) => x.id === msg.spectator && x.role === 'spectator');
    if (!seat || !watcher) return err(ws, 'Pick an absent player and the spectator who should take that seat.');
    if (seat.sockets.size) return err(ws, `${seat.name} is online on another device.`);
    if (!watcher.sockets.size) return err(ws, `${watcher.name} is not connected.`);
    if (seat.userId && watcher.userId !== seat.userId) {
      return err(ws, `That seat belongs to ${seat.name}'s account. They can sign in on the new device and rejoin with the room code.`);
    }
    if (!seat.userId && watcher.userId) { seat.userId = watcher.userId; seat.picture = watcher.picture || null; }
    seat.token = watcher.token;
    seat.bot = false; seat.standIn = false; seat.offlineSince = null;
    for (const s of watcher.sockets) { s.member = seat; seat.sockets.add(s); send(s, { t: 'joined', code: room.code, token: seat.token, you: seat.id, role: 'player', userId: seat.userId || null }); }
    room.members = room.members.filter((x) => x.id !== watcher.id);
    addChat(room, null, `${watcher.name} took back ${seat.name}'s seat.`, 'system');
    broadcast(room);
    return scheduleBots(room);
  }
  if (t === 'endGame') {
    if (m.id !== room.hostId) return err(ws, 'Only the host can end the game.');
    if (!room.game || room.game.phase === 'over') return err(ws, 'No game is running.');
    const r = act(room.game, '__system__', { type: 'endEarly' }, THEME, rng);
    if (r.error) return err(ws, r.error);
    return commit(room, r.state);
  }
  if (t === 'rematch') {
    if (m.id !== room.hostId) return err(ws, 'Only the host can start a new game.');
    if (!room.game || room.game.phase !== 'over') return err(ws, 'Finish this game first.');
    room.game = null;
    room.gameId = null; room.startedAt = null; room.recorded = false;
    room.paused = null; room.pauseRequest = null;
    cancelEndVote(room, null);
    room.lastFx = [];
    clearTimeout(room.botTimer); room.botTimer = null;
    schedule(room);
    addChat(room, null, 'Back in the lobby for a new game.', 'system');
    return broadcast(room);
  }
  if (t === 'kick') {
    if (m.id !== room.hostId) return err(ws, 'Only the host can remove players.');
    if (room.game) return err(ws, 'Players cannot be removed once the game starts.');
    const target = room.members.find((x) => x.id === msg.id);
    if (!target || target.id === room.hostId) return undefined;
    room.members = room.members.filter((x) => x.id !== target.id);
    for (const s of target.sockets) { send(s, { t: 'kicked' }); s.room = null; s.member = null; }
    target.sockets.clear();
    return broadcast(room);
  }
  if (t === 'leave') {
    if (!room.game) {
      room.members = room.members.filter((x) => x.id !== m.id);
      if (room.hostId === m.id) room.hostId = room.members.find((x) => x.role === 'player' && !x.bot)?.id || null;
      if (!room.members.some((x) => !x.bot)) { deleteRoom(room); ws.room = null; ws.member = null; return undefined; }
    }
    m.sockets.delete(ws);
    ws.room = null; ws.member = null;
    if (room.game && room.game.phase !== 'over' && !room.paused && !room.frozen && !humanOnline(room)) schedule(room); // everyone away: clocks wait
    if (room.endVote && checkEndVote(room)) return undefined;
    return broadcast(room);
  }
  if (t === 'act') {
    if (!room.game) return err(ws, 'The game has not started yet.');
    if (room.paused) return err(ws, PAUSED_MSG);
    if (m.role !== 'player') return err(ws, 'Spectators can only watch.');
    const r = act(room.game, m.id, msg.action, THEME, rng);
    if (r.error) return err(ws, r.error);
    const type = msg.action && msg.action.type;
    const g0 = room.game;
    const isCurrent = g0.players[g0.turn].id === m.id;
    commit(room, r.state);
    // Building, mortgaging or trading during the grace gives one fresh grace period.
    if (room.autoEndTimer && isCurrent && MANAGE_ACTIONS.has(type) && room.autoEnd && room.autoEnd.resets < 1) {
      room.autoEnd.resets += 1;
      armAutoEnd(room, AUTO_END_MS);
      broadcast(room);
    }
    return undefined;
  }
  if (t === 'pickDice') {
    // v0.4.4 test mode (everyone knows: the lobby switch, the TEST badge, a log line for every pick)
    if (m.id !== room.hostId) return err(ws, 'Only the host can pick the dice.');
    if (!room.game || room.game.phase === 'over') return err(ws, 'No game is running.');
    if (room.paused) return err(ws, PAUSED_MSG);
    const r = act(room.game, '__system__', { type: 'pickDice', dice: msg.dice }, THEME, rng);
    if (r.error) return err(ws, r.error);
    return commit(room, r.state);
  }
  if (t === 'holdTurn') {
    if (room.paused) return err(ws, PAUSED_MSG);
    const g = room.game;
    if (!g || g.phase !== 'end' || !room.autoEndTimer) return err(ws, 'Your turn is not about to end.');
    if (g.players[g.turn].id !== m.id) return err(ws, 'It is not your turn.');
    if (room.autoEnd.holds >= 2) return err(ws, 'You can only wait twice. End your turn when you are ready.');
    room.autoEnd.holds += 1;
    armAutoEnd(room, Math.max(0, room.autoEndAt - Date.now()) + HOLD_MS);
    return broadcast(room);
  }
  if (t === 'pauseGame') {
    if (m.id !== room.hostId) return err(ws, 'Only the host can pause the game. Ask for a pause instead.');
    if (!room.game || room.game.phase === 'over') return err(ws, 'No game is running.');
    if (room.paused) return err(ws, 'The game is already paused.');
    return pauseNow(room, m);
  }
  if (t === 'resumeGame') {
    if (m.id !== room.hostId) return err(ws, 'Only the host can resume the game.');
    if (!room.game || !room.paused) return err(ws, 'The game is not paused.');
    room.paused = null;
    freshGrace(room); // time away during the pause does not count toward a computer standing in
    addChat(room, null, `${m.name} resumed the game.`, 'system');
    schedule(room); // fresh clocks with their full time
    broadcast(room);
    return scheduleBots(room);
  }
  if (t === 'pauseRequest') {
    const g = room.game;
    if (!g || g.phase === 'over') return err(ws, 'No game is running.');
    if (room.paused) return err(ws, 'The game is already paused.');
    if (m.role !== 'player' || m.bot) return err(ws, 'Only players can ask for a pause.');
    if (m.id === room.hostId) return pauseNow(room, m);
    if (room.pauseRequest && Date.now() - room.pauseRequest.at < PAUSE_REQUEST_MS) return err(ws, 'A pause has already been asked for. Waiting for the host.');
    room.pauseRequest = { by: m.id, at: Date.now() };
    addChat(room, null, `${m.name} asks to pause the game.`, 'system');
    return broadcast(room);
  }
  if (t === 'pauseDismiss') {
    if (m.id !== room.hostId) return err(ws, 'Only the host can answer a pause request.');
    if (!room.pauseRequest) return err(ws, 'Nobody has asked for a pause.');
    room.pauseRequest = null;
    addChat(room, null, 'The host kept the game going.', 'system');
    return broadcast(room);
  }
  if (t === 'endVote') {
    const g = room.game;
    if (!g || g.phase === 'over') return err(ws, 'No game is running.');
    if (room.paused) return err(ws, PAUSED_MSG);
    const gp = g.players.find((p) => p.id === m.id);
    if (m.role !== 'player' || m.bot || !gp || gp.bankrupt) return err(ws, 'Only players still in the game can vote.');
    if (msg.vote === 'propose') {
      if (room.endVote) return err(ws, 'A vote to end the game is already open.');
      if (Date.now() < ((room.voteCooldown || {})[m.id] || 0)) return err(ws, 'Your last vote did not pass. Wait a little before asking again.');
      const need = g.players.filter((p) => !p.bankrupt)
        .map((p) => room.members.find((x) => x.id === p.id))
        .filter((x) => x && !x.bot && x.sockets.size)
        .map((x) => x.id);
      room.endVote = { by: m.id, deadline: Date.now() + END_VOTE_MS, yes: [m.id], need };
      addChat(room, null, `${m.name} wants to end the game now (the richest founder wins). Everyone playing has ${Math.round(END_VOTE_MS / 1000)} seconds to answer.`, 'system');
      room.endVoteTimer = setTimeout(safe('end vote', () => {
        if (!room.endVote) return;
        cancelEndVote(room, 'Not everyone answered in time, so the game goes on.');
        broadcast(room);
      }), END_VOTE_MS);
      if (!checkEndVote(room)) broadcast(room);
      return undefined;
    }
    if (msg.vote === 'yes' || msg.vote === 'no') {
      if (!room.endVote) return err(ws, 'There is no vote open.');
      if (msg.vote === 'no') {
        cancelEndVote(room, `${m.name} said no, so the game goes on.`);
        return broadcast(room);
      }
      if (!room.endVote.yes.includes(m.id)) room.endVote.yes.push(m.id);
      if (!checkEndVote(room)) broadcast(room);
      return undefined;
    }
    return err(ws, 'Vote with propose, yes or no.');
  }
  return err(ws, 'Unknown message.');
}

function clientIp(req) {
  // Behind the Cloudflare tunnel every socket comes from 127.0.0.1; the tunnel puts the real address here.
  const cf = req.headers['cf-connecting-ip'];
  if (typeof cf === 'string' && cf) return cf.trim();
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff) return xff.split(',')[0].trim();
  return req.socket.remoteAddress || '';
}
function deleteRoom(room) {
  clearTimeout(room.turnTimer); clearTimeout(room.auctionTimer); clearTimeout(room.botTimer);
  clearTimeout(room.debtTimer); clearTimeout(room.hostTimer); clearTimeout(room.autoEndTimer); clearTimeout(room.endVoteTimer); clearTimeout(room.loanTimer);
  rooms.delete(room.code);
}
const socketsByIp = new Map();

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
wss.on('error', (e) => console.error('websocket server error:', e.message));
wss.on('connection', (ws, req) => {
  // F1: a bad frame (invalid UTF-8, too big) makes ws emit 'error'; without a listener that killed the process.
  ws.on('error', () => ws.terminate());
  ws.ip = clientIp(req);
  // The session cookie counts only for a socket opened by this site's own pages (no cross-site hijacking).
  ws.sessionToken = ACCOUNTS && sameOrigin(req) ? parseCookies(req.headers.cookie)[COOKIE_NAME] || '' : '';
  const n = (socketsByIp.get(ws.ip) || 0) + 1;
  socketsByIp.set(ws.ip, n);
  ws.on('close', () => {
    const left = (socketsByIp.get(ws.ip) || 1) - 1;
    if (left <= 0) socketsByIp.delete(ws.ip); else socketsByIp.set(ws.ip, left);
  });
  if (n > SOCKETS_PER_IP) { ws.close(1013, 'Too many connections'); return; }
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.bucket = { tokens: 20, at: Date.now() };
  ws.on('message', (data) => {
    const now = Date.now();
    const b = ws.bucket;
    b.tokens = Math.min(20, b.tokens + ((now - b.at) / 1000) * 10);
    b.at = now;
    if (b.tokens < 1) return err(ws, 'Too many messages. Slow down.');
    b.tokens -= 1;
    let msg;
    try { msg = JSON.parse(data.toString()); } catch { return err(ws, 'Bad message.'); }
    if (!msg || typeof msg !== 'object') return err(ws, 'Bad message.');
    try { handle(ws, msg); } catch (e) {
      console.error('handler error', e);
      err(ws, 'Something went wrong on the server. Try that again.');
    }
    return undefined;
  });
  ws.on('close', () => {
    if (ws.member) {
      ws.member.sockets.delete(ws);
      if (!ws.member.sockets.size) ws.member.offlineSince = Date.now();
      if (ws.room) {
        const r = ws.room;
        handOverHostIfGone(r);
        if (r.game && r.game.phase !== 'over' && !r.paused && !r.frozen && !humanOnline(r)) schedule(r); // everyone away: clocks wait
        if (r.endVote && checkEndVote(r)) return;
        broadcast(r);
      }
    }
  });
});

setInterval(safe('keepalive', () => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}), 30000).unref();

// Every few seconds: drop idle rooms (F2) and let a computer cover players who are gone (F4).
setInterval(safe('room sweep', () => {
  const now = Date.now();
  for (const room of [...rooms.values()]) {
    const online = room.members.some((x) => x.sockets.size);
    if (online) room.lastOnline = now;
    if (!online && !room.game && now - (room.lastOnline || room.touched) > LOBBY_IDLE_MS) { deleteRoom(room); continue; }
    if (!online && now - room.touched > keepFor(room)) { deleteRoom(room); continue; }
    if (room.pauseRequest && now - room.pauseRequest.at > PAUSE_REQUEST_MS) { room.pauseRequest = null; broadcast(room); }
    const g = room.game;
    if (!g || g.phase === 'over' || !online || room.paused) continue; // with nobody watching (or paused), nothing needs to move
    let changed = false;
    for (const mb of room.members) {
      if (mb.role !== 'player' || mb.bot || mb.sockets.size || !mb.offlineSince) continue;
      const gp = g.players.find((p) => p.id === mb.id);
      if (!gp || gp.bankrupt || now - mb.offlineSince < STANDIN_AFTER_MS) continue;
      mb.bot = true;
      mb.standIn = true;
      addChat(room, null, `${mb.name} has been away for a while, so a computer is playing for them until they come back.`, 'system');
      changed = true;
    }
    if (changed) { broadcast(room); scheduleBots(room); }
  }
}), Number(process.env.SWEEP_MS || 5000)).unref();

const restored = restoreRooms();
if (restored) console.log(`Restored ${restored} room(s) from ${STATE_FILE}`);
setInterval(safe('session purge', () => db.purgeExpiredSessions()), 60 * 60 * 1000).unref();
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    saveNow();
    try { db.close(); } catch { /* already closed */ }
    process.exit(0);
  });
}
server.listen(PORT, HOST, () => {
  const acc = ACCOUNTS ? `accounts on${GUESTS ? ', guests allowed' : ''}` : 'accounts off (guest play)';
  console.log(`Folonomy listening on http://${HOST}:${PORT} (static: ${path.relative(ROOT, STATIC)}; ${acc}; db: ${DB_FILE === ':memory:' ? 'memory' : DB_FILE})`);
});

export { whoMustAct };
