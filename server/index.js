// Folonomy game server: serves the built frontend and runs rooms over WebSocket (/ws).
// Server-authoritative: clients send intents, the engine decides. Writes nothing to disk.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createGame, act, cleanSettings, DEFAULT_SETTINGS, MAX_PLAYERS, whoMustAct } from '../shared/engine.js';
import THEME from '../shared/theme.js';
import { botAction, botFallback, BOT_NAMES } from '../shared/bot.js';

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
const MAX_ROOMS = 200;
const MAX_SPECTATORS = 20;
// Optional: STATE_DIR (a writable folder outside the app) keeps a snapshot of every room so a restart
// can restore games in progress. Without it, rooms live only in memory.
const STATE_DIR = process.env.STATE_DIR || '';
const STATE_FILE = STATE_DIR ? path.join(STATE_DIR, 'folonomy-rooms.json') : '';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
};

const server = http.createServer((req, res) => {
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
  if (rel.endsWith('/')) rel += 'index.html';
  let base = STATIC;
  if (rel.startsWith('/shared/')) base = ROOT;
  else if (rel === '/lite' || rel.startsWith('/lite/')) { base = LITE; rel = rel.slice(5) || '/index.html'; if (rel === '/') rel = '/index.html'; }
  const file = path.normalize(path.join(base, rel));
  const send = (f) => {
    const ext = path.extname(f);
    const headers = {
      'content-type': MIME[ext] || 'application/octet-stream',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'cache-control': f.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    };
    if (ext === '.html') headers['content-security-policy'] = "default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:";
    res.writeHead(200, headers);
    fs.createReadStream(f).pipe(res);
  };
  if (!file.startsWith(base + path.sep)) { res.writeHead(400); res.end(); return; }
  fs.stat(file, (err, st) => {
    if (!err && st.isFile()) send(file);
    else if (base === ROOT || path.extname(rel)) { res.writeHead(404); res.end('Not found'); }
    else send(path.join(base, 'index.html')); // SPA fallback
  });
});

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

function cleanName(n) {
  return String(n || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 18);
}

function makeRoom() {
  const code = newCode();
  const room = {
    code,
    hostId: null,
    members: [], // {id, name, token, role: 'player'|'spectator', sockets:Set}
    settings: { ...DEFAULT_SETTINGS },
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
        code: r.code, hostId: r.hostId, settings: r.settings, game: r.game, chat: r.chat.slice(-60), chatSeq: r.chatSeq, touched: r.touched,
        members: r.members.map((m) => ({ id: m.id, name: m.name, token: m.token, role: m.role, bot: !!m.bot, standIn: !!m.standIn })),
      }));
      const tmp = `${STATE_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ v: 1, savedAt: Date.now(), rooms: data }));
      fs.renameSync(tmp, STATE_FILE);
    } catch (e) {
      console.error('could not save room snapshot:', e.message);
    }
  }
}
function restoreRooms() {
  if (!STATE_FILE || !fs.existsSync(STATE_FILE)) return 0;
  try {
    const data = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    for (const r of data.rooms || []) {
      if (Date.now() - r.touched > ROOM_IDLE_MS) continue;
      const room = {
        ...r, members: r.members.map((m) => ({ ...m, sockets: new Set() })), chat: r.chat || [], chatSeq: r.chatSeq || 0,
        turnTimer: null, turnDeadline: null, auctionTimer: null, auctionDeadline: null, lastFx: [], botTimer: null,
      };
      rooms.set(room.code, room);
      if (room.game) { schedule(room); scheduleBots(room); }
    }
    return rooms.size;
  } catch (e) {
    console.error('could not restore rooms:', e.message);
    return 0;
  }
}

function publicMember(m) {
  const out = { id: m.id, name: m.name, role: m.role, online: m.bot ? true : m.sockets.size > 0 };
  if (m.bot) out.bot = true;
  if (m.standIn) out.standIn = true;
  return out;
}

// ---------- computer players ----------
function botTick(room) {
  room.botTimer = null;
  const g = room.game;
  if (!g || g.phase === 'over') return;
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
  if (!g || g.phase === 'over') return;
  const bots = room.members.filter((m) => m.bot);
  const botIds = new Set(bots.map((b) => b.id));
  if (!bots.length || !bots.some((b) => botAction(g, THEME, b.id, botIds))) return;
  const humansIn = g.players.some((p) => !p.bankrupt && !botIds.has(p.id));
  const delay = humansIn ? BOT_MIN_MS + Math.floor(rng() * (BOT_MAX_MS - BOT_MIN_MS)) : BOT_FAST_MS;
  room.botTimer = setTimeout(() => botTick(room), delay);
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

function schedule(room) {
  clearTimeout(room.turnTimer);
  clearTimeout(room.auctionTimer);
  room.turnTimer = null;
  room.turnDeadline = null;
  room.auctionTimer = null;
  room.auctionDeadline = null;
  const g = room.game;
  if (!g || g.phase === 'over') return;
  if (g.phase === 'auction') {
    const ms = AUCTION_SECONDS * 1000;
    room.auctionDeadline = Date.now() + ms;
    room.auctionTimer = setTimeout(() => runSystem(room, { type: 'auctionClose' }), ms);
    return;
  }
  const secs = g.settings.turnTimer;
  if (secs > 0 && !g.debts.length) {
    room.turnDeadline = Date.now() + secs * 1000;
    room.turnTimer = setTimeout(() => runSystem(room, { type: 'timeout' }), secs * 1000);
  }
}

function runSystem(room, action) {
  if (!room.game) return;
  const r = act(room.game, '__system__', action, THEME, rng);
  if (r.error) return;
  commit(room, r.state);
}

function commit(room, next) {
  const prev = room.game;
  room.game = next;
  room.lastFx = (room.lastFx || []).concat(next.fxList || []);
  // Reset the clocks when the turn, phase, or the auction's top bid changes.
  const changed = !prev || prev.turn !== next.turn || prev.phase !== next.phase || prev.debts.length !== next.debts.length
    || (next.auction && (!prev.auction || prev.auction.bidSeq !== next.auction.bidSeq || prev.auction.square !== next.auction.square));
  if (changed) schedule(room);
  broadcast(room);
  scheduleBots(room);
}

// If the host's last tab closes, host controls pass to another online human player (after a short grace
// period, so a page refresh does not move the host).
function handOverHostIfGone(room) {
  const host = room.members.find((x) => x.id === room.hostId);
  if (!host || host.sockets.size) return;
  clearTimeout(room.hostTimer);
  room.hostTimer = setTimeout(() => {
    const h = room.members.find((x) => x.id === room.hostId);
    if (h && h.sockets.size) return;
    const next = room.members.find((x) => x.role === 'player' && !x.bot && x.sockets.size);
    if (!next) return;
    room.hostId = next.id;
    addChat(room, null, `${h ? h.name : 'The host'} left, so ${next.name} is the host now.`, 'system');
    broadcast(room);
  }, HOST_GRACE_MS);
  room.hostTimer.unref?.();
}

function send(ws, obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function err(ws, message) { send(ws, { t: 'error', message }); }

function attach(ws, room, m) {
  if (ws.room && ws.member) ws.member.sockets.delete(ws);
  ws.room = room;
  ws.member = m;
  m.sockets.add(ws);
  room.touched = Date.now();
  send(ws, { t: 'joined', code: room.code, token: m.token, you: m.id, role: m.role });
  broadcast(room);
}

function addChat(room, from, text, kind = 'chat') {
  room.chatSeq += 1;
  room.chat.push({ seq: room.chatSeq, from, text, kind, at: Date.now() });
  if (room.chat.length > 120) room.chat.splice(0, room.chat.length - 120);
}

function handle(ws, msg) {
  const t = msg.t;
  if (t === 'create') {
    if (rooms.size >= MAX_ROOMS) return err(ws, 'The server is full right now. Try again later.');
    const name = cleanName(msg.name);
    if (!name) return err(ws, 'Type your name first.');
    const room = makeRoom();
    const m = { id: newId(), name, token: newToken(), role: 'player', sockets: new Set() };
    room.members.push(m);
    room.hostId = m.id;
    return attach(ws, room, m);
  }
  if (t === 'join') {
    const code = String(msg.code || '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) return err(ws, `No room with code ${code || '(blank)'}. Check the code with your host.`);
    const name = cleanName(msg.name);
    if (!name) return err(ws, 'Type your name first.');
    const wantsWatch = !!msg.spectator;
    const players = room.members.filter((x) => x.role === 'player');
    if (!wantsWatch) {
      if (room.game) return err(ws, 'This game has already started. You can join as a spectator.');
      if (players.length >= MAX_PLAYERS) return err(ws, `The room is full (${MAX_PLAYERS} players). You can watch instead.`);
      if (players.some((x) => x.name.toLowerCase() === name.toLowerCase())) return err(ws, 'Someone in this room already has that name. Pick another.');
    } else if (room.members.filter((x) => x.role === 'spectator').length >= MAX_SPECTATORS) {
      return err(ws, 'Too many spectators in this room.');
    }
    const m = { id: newId(), name, token: newToken(), role: wantsWatch ? 'spectator' : 'player', sockets: new Set() };
    room.members.push(m);
    if (wantsWatch) addChat(room, null, `${name} is watching.`, 'system');
    return attach(ws, room, m);
  }
  if (t === 'resume') {
    const room = rooms.get(String(msg.code || '').toUpperCase());
    const m = room && typeof msg.token === 'string' && room.members.find((x) => x.token === msg.token);
    if (!m) return send(ws, { t: 'resumeFailed' });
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
    room.members.push({ id: newId(), name, token: newToken(), role: 'player', bot: true, sockets: new Set() });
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
    for (const s of target.sockets) send(s, { t: 'kicked' });
    return broadcast(room);
  }
  if (t === 'leave') {
    if (!room.game) {
      room.members = room.members.filter((x) => x.id !== m.id);
      if (room.hostId === m.id) room.hostId = room.members.find((x) => x.role === 'player')?.id || null;
      if (!room.members.length) { rooms.delete(room.code); return undefined; }
    }
    m.sockets.delete(ws);
    ws.room = null; ws.member = null;
    return broadcast(room);
  }
  if (t === 'act') {
    if (!room.game) return err(ws, 'The game has not started yet.');
    if (m.role !== 'player') return err(ws, 'Spectators can only watch.');
    const r = act(room.game, m.id, msg.action, THEME, rng);
    if (r.error) return err(ws, r.error);
    return commit(room, r.state);
  }
  return err(ws, 'Unknown message.');
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
wss.on('connection', (ws) => {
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
      if (ws.room) {
        handOverHostIfGone(ws.room);
        broadcast(ws.room);
      }
    }
  });
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
  const now = Date.now();
  for (const [code, room] of rooms) {
    const online = room.members.some((x) => x.sockets.size);
    if (!online && now - room.touched > ROOM_IDLE_MS) {
      clearTimeout(room.turnTimer); clearTimeout(room.auctionTimer); clearTimeout(room.botTimer);
      rooms.delete(code);
    }
  }
}, 30000).unref();

const restored = restoreRooms();
if (restored) console.log(`Restored ${restored} room(s) from ${STATE_FILE}`);
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { saveNow(); process.exit(0); });
server.listen(PORT, HOST, () => {
  console.log(`Folonomy listening on http://${HOST}:${PORT} (static: ${path.relative(ROOT, STATIC)})`);
});

export { whoMustAct };
