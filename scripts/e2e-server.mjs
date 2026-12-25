// Server checks: a computer stands in for a friend who left (and hands the seat back on return),
// and STATE_DIR snapshots bring a game back after a restart. Starts its own server on PORT (default 8788).
// Usage: timeout 120 node scripts/e2e-server.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import WebSocket from 'ws';
import THEME from '../shared/theme.js';
import { botAction } from '../shared/bot.js';

const PORT = Number(process.env.PORT || 8788);
const STATE_DIR = fs.mkdtempSync('/tmp/folonomy-state-test-');
const WS_URL = `ws://127.0.0.1:${PORT}/ws`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = {};
let srv;

function startServer() {
  srv = spawn(process.execPath, ['server/index.js'], {
    cwd: new URL('..', import.meta.url).pathname,
    env: { ...process.env, PORT: String(PORT), STATE_DIR, BOT_MIN_MS: '50', BOT_MAX_MS: '80', HOST_GRACE_MS: '400' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let errText = '';
  srv.stderr.on('data', (d) => { errText += d; });
  return new Promise((res, rej) => {
    srv.stdout.on('data', (d) => { if (String(d).includes('listening')) res(String(d)); });
    srv.on('exit', (code) => rej(new Error(`server exited (${code}): ${errText.split('\n')[0] || 'no output'}`)));
  });
}
function client(name) {
  return new Promise((res) => {
    const c = { name, ws: new WebSocket(WS_URL), room: null, you: null, token: null, code: null, errors: [] };
    c.ws.on('message', (d) => {
      const m = JSON.parse(d);
      if (m.t === 'joined') { c.you = m.you; c.token = m.token; c.code = m.code; }
      if (m.t === 'room') c.room = m;
      if (m.t === 'error') c.errors.push(m.message);
      if (m.t === 'resumeFailed') c.resumeFailed = true;
    });
    c.ws.on('open', () => res(c));
  });
}
const send = (c, o) => c.ws.send(JSON.stringify(o));
const until = async (fn, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(30); } return false; };

try {
  await startServer();
  const host = await client('Host');
  send(host, { t: 'create', name: 'Host' });
  await until(() => host.code);
  const guest = await client('Guest');
  send(guest, { t: 'join', name: 'Guest', code: host.code });
  await until(() => host.room && host.room.members.length === 2);
  send(host, { t: 'start' });
  await until(() => host.room.game);

  // Guest leaves; host cannot hand an ONLINE player to a computer, then can once they are gone.
  send(host, { t: 'takeOver', id: guest.you });
  await until(() => host.errors.length);
  checks.refusedWhileOnline = /online/.test(host.errors[0] || '');
  const guestToken = guest.token; const guestId = guest.you;
  guest.ws.close();
  await until(() => host.room.members.find((m) => m.id === guestId && !m.online));
  send(host, { t: 'takeOver', id: guestId });
  await until(() => host.room.members.find((m) => m.id === guestId)?.standIn);
  checks.standInSet = !!host.room.members.find((m) => m.id === guestId)?.standIn;

  // Host plays its own turns; the stand-in plays the guest's.
  const startTurn = host.room.game.turnNo;
  let lastSeq = -1;
  const t0 = Date.now();
  while (Date.now() - t0 < 8000 && host.room.game.turnNo < startTurn + 6 && host.room.game.phase !== 'over') {
    const g = host.room.game;
    if (g.seq !== lastSeq) {
      lastSeq = g.seq;
      const a = botAction(g, THEME, host.you, new Set([guestId]));
      if (a) send(host, { t: 'act', action: a });
    }
    await sleep(40);
  }
  checks.turnsPlayedWithStandIn = host.room.game.turnNo - startTurn;
  checks.guestActedByComputer = host.room.game.log.some((l) => l.text.startsWith('Guest '));

  // Guest returns: the seat goes back to the human.
  const back = await client('Guest');
  send(back, { t: 'resume', code: host.code, token: guestToken });
  await until(() => back.room);
  const gm = back.room.members.find((m) => m.id === guestId);
  checks.seatReturned = !!gm && !gm.bot && !gm.standIn && gm.online;

  // Restart with STATE_DIR: the game comes back.
  await sleep(1300); // let the debounced snapshot land
  const seqBefore = host.room.game.seq;
  srv.kill('SIGTERM');
  await sleep(500);
  checks.snapshotFile = fs.existsSync(`${STATE_DIR}/folonomy-rooms.json`);
  await startServer();
  const again = await client('Host');
  send(again, { t: 'resume', code: host.code, token: host.token });
  await until(() => again.room || again.resumeFailed);
  checks.restoredAfterRestart = !!again.room && again.room.game && again.room.game.seq === seqBefore;
  checks.restoredMembers = again.room ? again.room.members.length : 0;
  // Host leaves: after the grace period the other human becomes host.
  const h2 = await client('H2');
  send(h2, { t: 'create', name: 'H2' });
  await until(() => h2.code);
  const g2 = await client('G2');
  send(g2, { t: 'join', name: 'G2', code: h2.code });
  await until(() => g2.room && g2.room.members.length === 2);
  h2.ws.close();
  await until(() => g2.room.hostId === g2.you, 3000);
  checks.hostHandedOver = g2.room.hostId === g2.you;
  checks.noServerErrors = true;
} catch (e) {
  checks.exception = e.message;
} finally {
  srv?.kill('SIGTERM');
  fs.rmSync(STATE_DIR, { recursive: true, force: true });
}
const ok = Object.entries(checks).every(([k, v]) => k === 'restoredMembers' || k === 'turnsPlayedWithStandIn' ? v > 0 : v === true);
console.log(JSON.stringify({ ok, ...checks }, null, 1));
process.exit(ok ? 0 : 1);
