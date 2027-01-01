// Folonomy game server: serves the built frontend and runs rooms over WebSocket (/ws).
// Server-authoritative: clients send intents, the engine decides. Writes only to STATE_DIR (room snapshot and
// the accounts database), never to the app folder.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { whoMustAct } from '../shared/engine.js';
import THEME from '../shared/theme.js';
// node:sqlite prints an "experimental" warning when it loads; drop only that one line, keep every other warning.
process.removeAllListeners('warning');
process.on('warning', (w) => {
  if (w && w.name === 'ExperimentalWarning' && /SQLite/i.test(w.message)) return;
  console.warn(`${w.name}: ${w.message}`);
});
const { openDb } = await import('./db.js');
import { createCore, ACCOUNTS, GUESTS } from './core.js';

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
process.on('uncaughtException', (e) => { console.error('uncaught exception (kept running):', e); });
process.on('unhandledRejection', (e) => { console.error('unhandled rejection (kept running):', e); });
// Optional: STATE_DIR (a writable folder outside the app) keeps a snapshot of every room so a restart
// can restore games in progress. Without it, rooms live only in memory.
const STATE_DIR = process.env.STATE_DIR || '';
const STATE_FILE = STATE_DIR ? path.join(STATE_DIR, 'folonomy-rooms.json') : '';

const DB_FILE = process.env.DB_PATH || (STATE_DIR ? path.join(STATE_DIR, 'folonomy.db') : ':memory:');
let db;
try {
  db = openDb(DB_FILE);
} catch (e) {
  console.error(`could not open the database at ${DB_FILE} (${e.message}); using memory, so accounts and history are not kept`);
  db = openDb(':memory:');
}
// Every room in one file, replaced in one step.
const persist = STATE_FILE ? {
  load: () => (fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')).rooms || [] : []),
  save: (rooms) => {
    const tmp = `${STATE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ v: 1, savedAt: Date.now(), rooms }));
    fs.renameSync(tmp, STATE_FILE);
  },
} : null;
const { rooms, api, connect, restoreRooms, saveNow, start } = createCore({ db, persist });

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

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
wss.on('error', (e) => console.error('websocket server error:', e.message));
wss.on('connection', connect);

const restored = restoreRooms();
if (restored) console.log(`Restored ${restored} room(s) from ${STATE_FILE}`);
start();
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
