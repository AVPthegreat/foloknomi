// The game store: one WebSocket to the server feeds one zustand store (the room snapshot, you, the connection, errors).
// Components read it with useNet(selector?) and send moves with send()/act(); nothing else talks to the socket.
// The seat (code + token) is saved under the same key as the plain client, so a refresh or a switch keeps your seat.
import { create } from 'zustand';
import { words } from './words.js';
import { THEME } from '../../shared/theme.js';
import { AVATARS, isAvatar } from '../../shared/avatars.js';

const SESSION_KEY = 'folonomy:session';
const NAME_KEY = 'folonomy:name';

function wsUrl() {
  // Override order: ?ws=... (testing), build-time VITE_WS_URL, then same host /ws.
  try {
    const q = new URLSearchParams(location.search).get('ws');
    if (q && /^wss?:\/\//.test(q)) { sessionStorage.setItem('folonomy:ws', q); return q; }
    const saved = sessionStorage.getItem('folonomy:ws');
    if (saved) return saved;
  } catch { /* storage blocked */ }
  const env = import.meta.env.VITE_WS_URL;
  if (env) return env;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/ws`;
}

// Every game seat this device holds, so a paused or saved game can be picked up again from Home:
// { [code]: { token, savedAt, players: [names], started, paused, over } }, newest 12 kept.
const SEATS_KEY = 'folonomy:seats';
const readSeats = () => { try { return JSON.parse(localStorage.getItem(SEATS_KEY) || '{}') || {}; } catch { return {}; } };
const writeSeats = (m) => {
  try {
    const keep = Object.entries(m).sort((a, b) => (b[1].savedAt || 0) - (a[1].savedAt || 0)).slice(0, 12);
    localStorage.setItem(SEATS_KEY, JSON.stringify(Object.fromEntries(keep)));
  } catch { /* ignore */ }
};
function noteSeat(code, patch) {
  const m = readSeats();
  const cur = m[code] || {};
  const { savedAt, ...rest } = patch;
  const next = { ...cur, ...rest };
  if (JSON.stringify(cur) === JSON.stringify({ ...next, savedAt: cur.savedAt })) return; // nothing new: no write
  m[code] = { ...next, savedAt: savedAt || Date.now() };
  writeSeats(m);
}
export function forgetSeat(code) { const m = readSeats(); delete m[code]; writeSeats(m); set({ seatsRev: now().seatsRev + 1 }); }
// Saved seats for Home, newest first (finished games are left out).
export function savedSeats() {
  return Object.entries(readSeats()).filter(([, v]) => v.token && v.started && !v.over).map(([code, v]) => ({ code, ...v }))
    .sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
}
// Take a saved seat back (a game you left, or one paused and saved).
export function resumeSeat(code) {
  const seat = readSeats()[code];
  if (!seat || !seat.token) return false;
  writeSession({ code, token: seat.token });
  set({ resuming: true, problem: null });
  return send({ t: 'resume', code, token: seat.token });
}
export const hasSeat = (code) => !!readSeats()[code]?.token;
export const justLeft = (code) => left === code;

const readSession = () => { try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; } };
const writeSession = (s) => { try { if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s)); else localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ } };
export const savedName = () => { try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; } };
export const saveName = (n) => { try { localStorage.setItem(NAME_KEY, n); } catch { /* ignore */ } };

// The character you last picked, offered again in the next room (the server gives another one if it is taken).
const AVATAR_KEY = 'folonomy:avatar';
const savedAvatar = () => { try { const a = localStorage.getItem(AVATAR_KEY); return isAvatar(a) ? a : undefined; } catch { return undefined; } };
export function pickAvatar(id) {
  try { localStorage.setItem(AVATAR_KEY, id); } catch { /* ignore */ }
  return send({ t: 'avatar', id });
}

let ws = null;
let left = null; // the room code you just left: its late snapshots are ignored until you join or resume again
let retry = 0;
let retryTimer = null;
const initial = {
  status: 'connecting', // connecting | open | closed
  resuming: !!readSession(),
  room: null,
  you: null,
  clockSkew: 0, // serverNow - local now
  toast: null, // { id, text, tone }
  received: 0,
  lastError: null, // { id, message, at }
  pending: null, // 'create' | 'join' | 'watch' while a lobby request is in flight
  problem: null, // a {t:'kicked'} / {t:'resumeFailed'} / error that sends you back to the start screen
  attempt: 0, // reconnect attempts since the last good connection
  seatsRev: 0, // bumps when the saved seats change
};
export const useGameStore = create(() => initial);
const set = (patch) => useGameStore.setState(patch);
const now = () => useGameStore.getState();
export const useNet = (selector) => useGameStore(selector || ((s) => s));

let toastId = 0;
let errSeq = 0;
let toastTimer = null;
export function toast(text, tone = 'info', ms = 3800) {
  toastId += 1;
  set({ toast: { id: toastId, text, tone } });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => set({ toast: null }), ms);
}
export const clearToast = () => { clearTimeout(toastTimer); set({ toast: null }); };

function connect() {
  clearTimeout(retryTimer);
  set({ status: 'connecting' });
  let sock;
  try { sock = new WebSocket(wsUrl()); } catch { scheduleRetry(); return; }
  ws = sock;
  sock.onopen = () => {
    retry = 0;
    set({ status: 'open', attempt: 0 });
    const saved = readSession();
    if (saved) sock.send(JSON.stringify({ t: 'resume', code: saved.code, token: saved.token }));
    else set({ resuming: false });
  };
  sock.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    if (msg.t === 'ping') { sock.send('{"t":"pong"}'); return; }
    if (msg.t === 'room' && left && msg.code === left) return;
    if (msg.t === 'joined') {
      left = null;
      writeSession({ code: msg.code, token: msg.token });
      if (msg.role !== 'spectator') noteSeat(msg.code, { token: msg.token, savedAt: Date.now() });
      set({ you: msg.you, resuming: false, pending: null, problem: null });
    } else if (msg.t === 'room') {
      // the engine says houses/hotels; players see offices/HQs (words.js)
      if (msg.game && Array.isArray(msg.game.log)) msg.game.log = msg.game.log.map((l) => (/house|hotel/i.test(l.text) ? { ...l, text: words(l.text) } : l));
      // characters live on the room's members; every screen draws players, so hand each player theirs
      if (msg.game) msg.game.players.forEach((p, i) => { p.avatar = msg.members.find((m) => m.id === p.id)?.avatar || AVATARS[(i + 5) % AVATARS.length].id; p.color = p.color || THEME.playerColors[i % THEME.playerColors.length]; });
      if (Array.isArray(msg.chat)) msg.chat = msg.chat.map((c) => (c.kind === 'system' && /house|hotel/i.test(c.text) ? { ...c, text: words(c.text) } : c));
      if (msg.game && msg.game.players.some((p) => p.id === msg.you)) {
        noteSeat(msg.code, { started: true, over: msg.game.phase === 'over', paused: !!(msg.paused ?? msg.pause), players: msg.game.players.map((p) => p.name), savedAt: Date.now() });
      }
      set({ room: msg, you: msg.you, resuming: false, clockSkew: (msg.serverNow || Date.now()) - Date.now(), received: now().received + 1 });
    } else if (msg.t === 'error') {
      errSeq += 1;
      msg = { ...msg, message: words(msg.message) };
      const lastError = { id: errSeq, message: msg.message, at: Date.now() };
      if (!now().room) set({ lastError, pending: null, problem: msg });
      else if (!now().room.game) set({ lastError }); // the waiting room shows it in place
      else { set({ lastError }); toast(msg.message, 'error'); }
    } else if (msg.t === 'resumeFailed') {
      const had = readSession();
      writeSession(null);
      if (had) forgetSeat(had.code);
      set({ room: null, resuming: false, problem: had ? { t: 'resumeFailed', code: had.code } : null });
    } else if (msg.t === 'kicked') {
      writeSession(null);
      set({ room: null, problem: { t: 'kicked' } });
    }
  };
  sock.onclose = () => {
    if (ws !== sock) return;
    set({ status: 'closed' });
    scheduleRetry();
  };
  sock.onerror = () => { /* onclose follows */ };
}

function scheduleRetry() {
  retry += 1;
  set({ attempt: retry });
  const ms = Math.min(8000, 600 * 2 ** Math.min(retry, 4));
  retryTimer = setTimeout(connect, ms);
}

export function send(obj) {
  if (ws && ws.readyState === 1) {
    if (obj.t === 'create' || obj.t === 'join' || obj.t === 'resume') left = null;
    if (obj.t === 'create' || obj.t === 'join') set({ pending: obj.t === 'join' && obj.spectator ? 'watch' : obj.t, problem: null });
    if (obj.t === 'create' && obj.name) saveName(obj.name);
    if (obj.t === 'join' && obj.name) saveName(obj.name);
    ws.send(JSON.stringify(obj.t === 'create' || obj.t === 'join' ? { avatar: savedAvatar(), ...obj } : obj));
    return true;
  }
  toast('Reconnecting… try again in a moment.', 'error');
  return false;
}
export const act = (action) => send({ t: 'act', action });

export function leaveRoom() {
  const code = now().room?.code || null;
  send({ t: 'leave' });
  forgetRoom();
  left = code;
}
// Local clean-up only (the lobby screens send {t:'leave'} themselves).
export function forgetRoom() {
  writeSession(null);
  set({ room: null, problem: null, pending: null, resuming: false });
}
export const clearProblem = () => set({ problem: null, lastError: null });
export function retryNow() { retry = 0; if (!ws || ws.readyState > 1) connect(); }
// The error from the server in the last few seconds (for dialogs that show it in place).
export function recentError(ms = 6000) {
  const e = now().lastError;
  return e && Date.now() - e.at < ms ? e.message : null;
}

// Reconnect at once when the tab comes back or the network returns.
if (typeof window !== 'undefined') {
  const kick = () => { if (!ws || ws.readyState > 1) { retry = 0; connect(); } };
  window.addEventListener('online', kick);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') kick(); });
}

export function start() { if (!ws) connect(); }
// After sign-in or sign-out: open a fresh socket so the server reads the new session cookie (the seat resumes).
export function reconnect() {
  const old = ws;
  ws = null;
  try { if (old) { old.onclose = null; old.close(); } } catch { /* ignore */ }
  retry = 0;
  connect();
}
