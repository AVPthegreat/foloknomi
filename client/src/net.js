// Folonomy connection: one WebSocket to the server, the room snapshot it sends, and the saved
// seat (code + token, same key as the plain client so a refresh or a switch keeps your seat).
import { useSyncExternalStore } from 'react';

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

const readSession = () => { try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; } };
const writeSession = (s) => { try { if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s)); else localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ } };
export const savedName = () => { try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; } };
export const saveName = (n) => { try { localStorage.setItem(NAME_KEY, n); } catch { /* ignore */ } };

let ws = null;
let retry = 0;
let retryTimer = null;
let state = {
  status: 'connecting', // connecting | open | closed
  resuming: !!readSession(),
  room: null,
  you: null,
  clockSkew: 0, // serverNow - local now
  toast: null, // { id, text, tone }
  received: 0,
};
const listeners = new Set();
function set(patch) { state = { ...state, ...patch }; listeners.forEach((l) => l()); }
const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
const getState = () => state;
export const useNet = () => useSyncExternalStore(subscribe, getState, getState);

let toastId = 0;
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
    set({ status: 'open' });
    const saved = readSession();
    if (saved) sock.send(JSON.stringify({ t: 'resume', code: saved.code, token: saved.token }));
    else set({ resuming: false });
  };
  sock.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    if (msg.t === 'joined') {
      writeSession({ code: msg.code, token: msg.token });
      set({ you: msg.you, resuming: false });
    } else if (msg.t === 'room') {
      set({ room: msg, you: msg.you, resuming: false, clockSkew: (msg.serverNow || Date.now()) - Date.now(), received: state.received + 1 });
    } else if (msg.t === 'error') {
      toast(msg.message, 'error');
    } else if (msg.t === 'resumeFailed') {
      writeSession(null);
      set({ room: null, resuming: false });
    } else if (msg.t === 'kicked') {
      writeSession(null);
      set({ room: null });
      toast('The host removed you from the room.', 'error');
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
  const ms = Math.min(8000, 600 * 2 ** Math.min(retry, 4));
  retryTimer = setTimeout(connect, ms);
}

export function send(obj) {
  if (ws && ws.readyState === 1) { ws.send(JSON.stringify(obj)); return true; }
  toast('Reconnecting… try again in a moment.', 'error');
  return false;
}
export const act = (action) => send({ t: 'act', action });

export function leaveRoom() {
  send({ t: 'leave' });
  writeSession(null);
  set({ room: null });
}

// Reconnect at once when the tab comes back or the network returns.
if (typeof window !== 'undefined') {
  const kick = () => { if (!ws || ws.readyState > 1) { retry = 0; connect(); } };
  window.addEventListener('online', kick);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') kick(); });
}

export function start() { if (!ws) connect(); }
