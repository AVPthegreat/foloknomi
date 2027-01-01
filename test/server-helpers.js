// Shared helpers for tests that run a real server process (never imported by the server).
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const freePort = () => new Promise((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

export const procs = [];
export async function startServer(env, stateDir) {
  const port = await freePort();
  const out = { text: '' };
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: {
      PATH: process.env.PATH, PORT: String(port), HOST: '127.0.0.1', STATE_DIR: stateDir,
      BOT_MIN_MS: '5', BOT_MAX_MS: '10', BOT_FAST_MS: '1', PACE: '0', AUTO_END_MS: '600000', STANDIN_AFTER_MS: '600000', HOST_GRACE_MS: '600000',
      ...env,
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

export async function call(base, method, p, { body, cookie, headers = {} } = {}) {
  const h = { ...headers };
  if (cookie) h.cookie = cookie;
  if (body !== undefined && !h['content-type']) h['content-type'] = 'application/json';
  const res = await fetch(base + p, { method, headers: h, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, headers: res.headers };
}

export function client(port, headers = {}) {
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
export const isJoined = (m) => m.t === 'joined' || m.t === 'error' || m.t === 'resumeFailed';
export const roomWhere = (fn) => (m) => m.t === 'room' && fn(m);
