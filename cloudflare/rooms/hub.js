// The game server on Cloudflare: one Durable Object holds every room (server/core.js, the same code Node runs).
// The website itself is on Pages (../pages), which passes /ws, /api and /healthz here.
import { DurableObject } from 'cloudflare:workers';
import { createCore } from '../../server/core.js';
import { createStore, MIGRATIONS } from '../../server/store.js';
import THEME from '../../shared/theme.js';

const MAX_FRAME = 16 * 1024;
const MAX_BODY = 8 * 1024;

// A Cloudflare socket with the face of a Node one. Cloudflare has no protocol pings, so a ping is a small message
// that the page answers.
class Sock {
  #ws; #on = { message: [], close: [], error: [], pong: [] }; #closed = false;
  constructor(ws) {
    this.#ws = ws;
    ws.addEventListener('message', (e) => {
      const big = typeof e.data === 'string' ? e.data.length > MAX_FRAME : true;
      if (big) { this.close(1009, 'Message too big'); return; }
      this.#emit('pong'); // anything heard means the page is there
      if (e.data !== '{"t":"pong"}') this.#emit('message', e.data);
    });
    ws.addEventListener('close', () => { try { ws.close(); } catch { /* already closed */ } this.#end(); });
    ws.addEventListener('error', () => this.#end());
  }
  get readyState() { return this.#closed ? 3 : 1; }
  on(name, fn) { this.#on[name]?.push(fn); }
  #emit(name, ...args) { for (const fn of this.#on[name]) fn(...args); }
  #end() { if (this.#closed) return; this.#closed = true; this.#emit('close'); }
  send(text) { if (this.#closed) return; try { this.#ws.send(text); } catch { this.#end(); } }
  ping() { this.send('{"t":"ping"}'); }
  close(code, reason) { try { this.#ws.close(code, reason); } catch { /* already closed */ } this.#end(); }
  terminate() { this.close(1001, 'Gone'); }
}

// Runs one of the API's Node-style handlers for a fetch Request.
async function nodeStyle(request, run) {
  const headers = Object.fromEntries(request.headers);
  let body = new Uint8Array();
  if (request.body) {
    if (!(Number(headers['content-length']) <= MAX_BODY)) return Response.json({ error: 'That request is too large.' }, { status: 413 });
    body = new Uint8Array(await request.arrayBuffer());
  }
  return new Promise((resolve) => {
    const on = {};
    const req = {
      method: request.method, url: request.url, headers, socket: {}, resume() {}, destroy() {},
      on(name, fn) {
        on[name] = fn;
        if (name === 'end') queueMicrotask(() => { if (body.length) on.data?.(Buffer.from(body)); on.end(); });
        return req;
      },
    };
    let status = 200; let head = {};
    const res = {
      headersSent: false,
      writeHead(s, h = {}) { status = s; head = h; res.headersSent = true; },
      end(text = '') { resolve(new Response(text, { status, headers: head })); },
    };
    run(req, res);
  });
}

export class Hub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const { sql } = ctx.storage;
    const tx = (fn) => ctx.storage.transactionSync(fn);
    tx(() => {
      sql.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value INTEGER NOT NULL)');
      sql.exec('CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, json TEXT NOT NULL)');
      const at = sql.exec("SELECT value FROM meta WHERE key = 'version'").toArray()[0]?.value || 0;
      for (let v = at; v < MIGRATIONS.length; v++) sql.exec(MIGRATIONS[v]);
      sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('version', ?)", MIGRATIONS.length);
    });
    const db = createStore({
      tx, raw: sql, close() {},
      prepare: (text) => ({
        get: (...a) => sql.exec(text, ...a).toArray()[0],
        all: (...a) => sql.exec(text, ...a).toArray(),
        run: (...a) => { const c = sql.exec(text, ...a); c.toArray(); return { changes: c.rowsWritten }; },
      }),
    });
    // Each room is a row; only the rooms that changed are written.
    const saved = new Map(sql.exec('SELECT code, json FROM rooms').toArray().map((r) => [r.code, r.json]));
    const persist = {
      load: () => [...saved.values()].map((j) => JSON.parse(j)),
      save: (rooms) => tx(() => {
        const live = new Set();
        for (const r of rooms) {
          live.add(r.code);
          const json = JSON.stringify(r);
          if (saved.get(r.code) === json) continue;
          sql.exec('INSERT OR REPLACE INTO rooms (code, json) VALUES (?, ?)', r.code, json);
          saved.set(r.code, json);
        }
        for (const code of [...saved.keys()]) if (!live.has(code)) { sql.exec('DELETE FROM rooms WHERE code = ?', code); saved.delete(code); }
      }),
    };
    this.core = createCore({ db, persist });
    this.core.restoreRooms();
  }

  async fetch(request) {
    const { core } = this;
    const { pathname } = new URL(request.url);
    if (pathname === '/healthz') return Response.json({ ok: true, rooms: core.rooms.size });
    if (pathname === '/api/theme') return Response.json(THEME, { headers: { 'cache-control': 'no-cache' } });
    if (core.api.handles(pathname)) return nodeStyle(request, (req, res) => core.api.handle(req, res, pathname));
    if (pathname !== '/ws') return new Response('Not found', { status: 404 });
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('This address is for the game connection (WebSocket).', { status: 426 });
    const [page, mine] = Object.values(new WebSocketPair());
    mine.accept();
    const sock = new Sock(mine);
    core.start();
    core.connect(sock, { headers: Object.fromEntries(request.headers), socket: {} });
    // With nobody connected the clocks stop, the rooms are written down, and Cloudflare may put the server to sleep.
    const rest = () => { if (!core.clients.size) { core.stop(); core.saveNow(); } };
    sock.on('close', rest);
    rest();
    return new Response(null, { status: 101, webSocket: page });
  }
}

export default { fetch: () => new Response('Not found', { status: 404 }) };
