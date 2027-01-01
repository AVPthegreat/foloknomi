// Checks for the QA findings fixed in v0.2.2, against a real server it starts on PORT (default 8788).
// Usage: timeout 150 node scripts/e2e-qa.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import WebSocket from 'ws';
import THEME from '../shared/theme.js';
import { createGame } from '../shared/engine.js';
import { botAction } from '../shared/bot.js';

const PORT = Number(process.env.PORT || 8788);
const STATE_DIR = fs.mkdtempSync('/tmp/folonomy-qa-state-');
const WS_URL = `ws://127.0.0.1:${PORT}/ws`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(25); } return false; };
const checks = {};
let srv;

// ---------- crafted rooms, restored at start ----------
// rng () => 0.3: every opening roll ties, so turn order stays the seat order these fixtures expect (v0.4)
const mk = (players) => createGame({ players, theme: THEME, settings: { turnTimer: 0 }, rng: () => 0.3 });
const debtGame = mk([{ id: 'd1', name: 'Debtor' }, { id: 'd2', name: 'Owner' }]);
debtGame.props[1].owner = 'd1'; debtGame.props[3].owner = 'd1';
debtGame.players[0].cash = 100;
// more than cash + both mortgages can raise, so the clock must bankrupt the debtor
const debtTooBig = 100 + Math.floor(THEME.squares[1].price / 2) + Math.floor(THEME.squares[3].price / 2) + 1000;
debtGame.debts = [{ from: 'd1', to: 'd2', amount: debtTooBig, reason: 'rent' }];
const awayGame = mk([{ id: 'a1', name: 'Away' }, { id: 'a2', name: 'Here' }]);
const seatGame = mk([{ id: 's1', name: 'Phone' }, { id: 's2', name: 'Boss' }]);
seatGame.turn = 1;
const room = (code, hostId, game, members) => ({ code, hostId, settings: game.settings, game, chat: [], chatSeq: 0, touched: Date.now(), creatorIp: '198.51.100.1', members });
fs.writeFileSync(`${STATE_DIR}/folonomy-rooms.json`, JSON.stringify({ v: 1, savedAt: Date.now(), rooms: [
  room('DEBT', 'd2', debtGame, [{ id: 'd1', name: 'Debtor', token: 'tok-d1', role: 'player' }, { id: 'd2', name: 'Owner', token: 'tok-d2', role: 'player' }]),
  room('AWAY', 'a2', awayGame, [{ id: 'a1', name: 'Away', token: 'tok-a1', role: 'player' }, { id: 'a2', name: 'Here', token: 'tok-a2', role: 'player' }]),
  room('SEAT', 's2', seatGame, [{ id: 's1', name: 'Phone', token: 'tok-s1', role: 'player' }, { id: 's2', name: 'Boss', token: 'tok-s2', role: 'player' }]),
] }));

function startServer() {
  srv = spawn(process.execPath, ['server/index.js'], {
    cwd: new URL('..', import.meta.url).pathname,
    env: {
      ...process.env, PORT: String(PORT), STATE_DIR, LOBBY_IDLE_MS: '1500', SWEEP_MS: '250', DEBT_SECONDS: '1',
      STANDIN_AFTER_MS: '1800', HOST_GRACE_MS: '400', BOT_MIN_MS: '40', BOT_MAX_MS: '60', AUTO_END_MS: '800', HOLD_MS: '1500',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  srv.stderr.on('data', (d) => { process.stderr.write(`[server] ${d}`); });
  return new Promise((res, rej) => {
    srv.stdout.on('data', (d) => { if (String(d).includes('listening')) res(); });
    srv.on('exit', (c) => rej(new Error(`server exited ${c}`)));
  });
}
function client(headers = {}) {
  return new Promise((res) => {
    const c = { ws: new WebSocket(WS_URL, { headers }), room: null, you: null, token: null, code: null, errors: [], joined: [] };
    c.ws.on('message', (d) => {
      const m = JSON.parse(d);
      if (m.t === 'joined') { c.you = m.you; c.token = m.token; c.code = m.code; c.joined.push(m); }
      if (m.t === 'room') c.room = m;
      if (m.t === 'error') c.errors.push(m.message);
      if (m.t === 'resumeFailed') c.resumeFailed = true;
    });
    c.ws.on('close', () => { c.closed = true; });
    c.ws.on('error', () => {});
    c.ws.on('open', () => res(c));
  });
}
const send = (c, o) => c.ws.send(JSON.stringify(o));
const get = (p) => new Promise((res) => {
  const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method: 'GET' }, (rs) => { let b = ''; rs.on('data', (d) => { b += d; }); rs.on('end', () => res({ code: rs.statusCode, body: b })); });
  r.on('error', () => res({ code: 0, body: '' }));
  r.end();
});
const roomsNow = async () => JSON.parse((await get('/healthz')).body).rooms;

try {
  await startServer();

  // F3: paths
  const paths = {
    '/shared/..%2fpackage.json': 400, '/shared/..%2f.git/HEAD': 400, '/shared/..%2fserver/index.js': 400,
    '/..%2fpackage.json': 400, '/lite/..%2f..%2fpackage.json': 400, '/shared/package.json': 404, '/.git/HEAD': 400,
    '/shared/engine.js': 200, '/shared/theme.js': 200, '/lite/': 200, '/': 200,
  };
  const pathResults = {};
  for (const [p, want] of Object.entries(paths)) pathResults[p] = (await get(p)).code === want;
  checks.F3_paths = Object.values(pathResults).every(Boolean) || pathResults;

  // F1: bad frames do not kill the server
  const victim = await client();
  send(victim, { t: 'create', name: 'Victim' });
  await until(() => victim.code);
  const bad1 = await client();
  bad1.ws.send(Buffer.from([0xff, 0xfe]), { binary: false });
  const bad2 = await client();
  bad2.ws.send('x'.repeat(20 * 1024));
  await sleep(400);
  checks.F1_alive = (await get('/healthz')).code === 200 && !victim.closed;
  send(victim, { t: 'chat', text: 'still here' });
  await until(() => victim.room && victim.room.chat.some((c) => c.text === 'still here'));
  checks.F1_otherClientsFine = !!victim.room.chat.some((c) => c.text === 'still here');

  // F2: room flood from one address
  const H = { 'cf-connecting-ip': '203.0.113.9' };
  const before = await roomsNow();
  const f1 = await client(H);
  send(f1, { t: 'create', name: 'F1' }); await until(() => f1.code);
  const firstCode = f1.code;
  send(f1, { t: 'create', name: 'F1' }); await until(() => f1.code !== firstCode);
  checks.F2_oneRoomPerSocket = (await roomsNow()) === before + 1;
  const f2 = await client(H); send(f2, { t: 'create', name: 'F2' }); await until(() => f2.code);
  const f3 = await client(H); send(f3, { t: 'create', name: 'F3' }); await until(() => f3.code);
  const f4 = await client(H); send(f4, { t: 'create', name: 'F4' }); await until(() => f4.errors.length || f4.code);
  checks.F2_capPerAddress = !f4.code && /already have 3 rooms/.test(f4.errors[0] || '');
  f2.ws.close();
  await sleep(2200); // LOBBY_IDLE_MS 1500 + sweep
  checks.F2_emptyLobbyDropped = (await roomsNow()) === before + 2;

  // F10 + F14: kick really removes; spectators cannot reuse a player's name
  const k1 = await client(); send(k1, { t: 'create', name: 'Kat' }); await until(() => k1.code);
  const k2 = await client(); send(k2, { t: 'join', name: 'Ben', code: k1.code }); await until(() => k2.code);
  const k3 = await client(); send(k3, { t: 'join', name: 'ben', code: k1.code, spectator: true }); await until(() => k3.errors.length || k3.code);
  checks.F14_nameTakenForSpectator = !k3.code && /already has that name/.test(k3.errors[0] || '');
  send(k1, { t: 'kick', id: k2.you }); await sleep(200);
  send(k2, { t: 'chat', text: 'still here after kick' }); await until(() => k2.errors.length);
  checks.F10_kickedCannotChat = /Join a room first/.test(k2.errors.at(-1) || '') && !k1.room.chat.some((c) => c.text === 'still here after kick');

  // F4: debt clock settles an idle debtor (bankrupt here: cash + both mortgages < the debt), game ends for the creditor
  const owner = await client(); send(owner, { t: 'resume', code: 'DEBT', token: 'tok-d2' });
  await until(() => owner.room && owner.room.game && owner.room.game.phase === 'over', 4000);
  checks.F4_debtClock = !!owner.room && owner.room.game.phase === 'over' && owner.room.game.winner === 'd2'
    && owner.room.chat.some((c) => /settled automatically/.test(c.text));

  // F4: a computer stands in for a player who is away, and the host can remove them
  const here = await client(); send(here, { t: 'resume', code: 'AWAY', token: 'tok-a2' });
  await until(() => here.room && here.room.members.find((m) => m.id === 'a1')?.standIn, 4000);
  checks.F4_autoStandIn = !!here.room.members.find((m) => m.id === 'a1')?.standIn;
  await until(() => here.room.game.log.some((l) => l.text.startsWith('Away rolls')), 4000);
  checks.F4_standInPlays = here.room.game.log.some((l) => l.text.startsWith('Away rolls'));
  send(here, { t: 'removePlayer', id: 'a1' });
  await until(() => here.room.game.phase === 'over', 3000);
  checks.F4_hostRemovesAbsent = here.room.game.phase === 'over' && here.room.game.winner === 'a2';

  // F4: a friend on a new device (spectator) gets their seat back from the host
  const boss = await client(); send(boss, { t: 'resume', code: 'SEAT', token: 'tok-s2' });
  await until(() => boss.room);
  const newPhone = await client(); send(newPhone, { t: 'join', code: 'SEAT', name: 'Phone again', spectator: true });
  await until(() => newPhone.you);
  send(boss, { t: 'reseat', player: 's1', spectator: newPhone.you });
  await until(() => newPhone.joined.length >= 2);
  const last = newPhone.joined.at(-1);
  checks.F4_reseat = !!last && last.you === 's1' && last.role === 'player';
  await until(() => newPhone.room && newPhone.room.you === 's1');
  // and the reseated player can act on their own turn
  send(boss, { t: 'act', action: { type: 'roll' } });
  await sleep(300);
  checks.F4_reseatOnline = !!newPhone.room.members.find((m) => m.id === 's1' && m.online && !m.bot);

  // F5: after a double, the turn clock restarts
  const p1 = await client(); send(p1, { t: 'create', name: 'Uma' }); await until(() => p1.code);
  const p2 = await client(); send(p2, { t: 'join', name: 'Vic', code: p1.code }); await until(() => p2.code);
  send(p1, { t: 'settings', settings: { turnTimer: 60, auctions: false, autoEndTurn: false } });
  await sleep(150);
  send(p1, { t: 'start' }); await until(() => p1.room.game);
  let sawDouble = false; let clockRestarted = false;
  for (let k = 0; k < 240 && !sawDouble; k++) {
    const g = p1.room.game;
    if (g.phase === 'over') break;
    const cur = g.players[g.turn].id === p1.you ? p1 : p2;
    const seq = g.seq;
    let a;
    if (g.debts.length) a = botAction(g, THEME, g.debts[0].from) || { type: 'bankrupt' }; // raise money first (F8)
    else if (g.phase === 'roll') a = g.players[g.turn].inJail && g.players[g.turn].cash >= THEME.jailFine ? { type: 'payFine' } : { type: 'roll' };
    else if (g.phase === 'buy') a = { type: 'decline' };
    else a = { type: 'endTurn' };
    const deadline = p1.room.turnDeadline;
    send(g.debts.length ? (g.debts[0].from === p1.you ? p1 : p2) : cur, { t: 'act', action: a });
    await until(() => p1.room.game.seq !== seq, 2000);
    await sleep(20);
    const n = p1.room.game;
    if (n.phase === 'end' && p1.room.autoEndAt) checks.autoEndOffRespected = false;
    if (a.type === 'roll' && n.turn === g.turn && n.phase === 'roll' && !n.debts.length && n.dice && n.dice[0] === n.dice[1]) {
      sawDouble = true;
      clockRestarted = p1.room.turnDeadline > deadline;
    }
    if (cur.errors.length) cur.errors.length = 0;
  }
  checks.F5_clockAfterDouble = sawDouble ? clockRestarted : 'no double rolled in 240 tries';
  if (checks.autoEndOffRespected === undefined) checks.autoEndOffRespected = true;

  // Auto end turn (default on): grace 0.8 s here, Wait adds 1.5 s (twice max), one reset on build/mortgage/trade.
  const U = { 'cf-connecting-ip': '192.0.2.50' }; // its own address: the room cap (3 per address) is tested above
  const u1 = await client(U); send(u1, { t: 'create', name: 'Ada' }); await until(() => u1.code);
  const u2 = await client(U); send(u2, { t: 'join', name: 'Raj', code: u1.code }); await until(() => u2.code);
  send(u1, { t: 'settings', settings: { auctions: false } });
  await sleep(100);
  send(u1, { t: 'start' }); await until(() => u1.room.game);
  const who = (g, id) => (u1.you === id ? u1 : u2);
  let autoEnded = false; let holdOk = null; let resetOk = null; let lastAction = null;
  const tA = Date.now();
  while (Date.now() - tA < 40000 && !(autoEnded && holdOk !== null && resetOk !== null)) {
    const g = u1.room.game;
    if (g.phase === 'over') break;
    const curId = g.players[g.turn].id; const cur = who(g, curId);
    if (g.debts.length) { const d = who(g, g.debts[0].from); send(d, { t: 'act', action: botAction(g, THEME, g.debts[0].from) || { type: 'bankrupt' } }); await sleep(150); continue; }
    if (g.phase === 'roll') {
      lastAction = g.players[g.turn].inJail && g.players[g.turn].cash >= THEME.jailFine ? 'payFine' : 'roll';
      const seq = g.seq; send(cur, { t: 'act', action: { type: lastAction } }); await until(() => u1.room.game.seq !== seq, 2000); continue;
    }
    if (g.phase === 'buy') {
      const sq = THEME.squares[g.pendingBuy]; const me = g.players[g.turn];
      lastAction = me.cash >= sq.price ? 'buy' : 'decline';
      const seq = g.seq; send(cur, { t: 'act', action: { type: lastAction } }); await until(() => u1.room.game.seq !== seq, 2000); continue;
    }
    if (g.phase === 'end') {
      await until(() => u1.room.autoEndAt, 1000);
      const turnBefore = g.turnNo; const at0 = u1.room.autoEndAt;
      if (holdOk === null) {
        send(cur, { t: 'holdTurn' }); await until(() => u1.room.autoEndAt !== at0, 1000);
        const at1 = u1.room.autoEndAt;
        send(cur, { t: 'holdTurn' }); await until(() => u1.room.autoEndAt !== at1, 1000);
        const errsBefore = cur.errors.length;
        send(cur, { t: 'holdTurn' }); await until(() => cur.errors.length > errsBefore, 1000);
        holdOk = at1 - at0 >= 1300 && u1.room.autoEndAt - at1 >= 1300 && /only wait twice/.test(cur.errors.at(-1) || '');
      } else if (resetOk === null && lastAction === 'buy') {
        const sqI = Number(Object.keys(g.props).find((i) => g.props[i].owner === curId && !g.props[i].mortgaged && !g.props[i].houses));
        if (Number.isFinite(sqI)) {
          await sleep(300);
          const before = u1.room.autoEndAt;
          send(cur, { t: 'act', action: { type: 'mortgage', square: sqI } });
          await until(() => u1.room.autoEndAt !== before, 1000);
          const afterFirst = u1.room.autoEndAt;
          send(cur, { t: 'act', action: { type: 'unmortgage', square: sqI } });
          await sleep(250);
          resetOk = afterFirst > before && u1.room.autoEndAt === afterFirst;
        }
      }
      // never send endTurn here: the server must end it
      await until(() => u1.room.game.turnNo !== turnBefore || u1.room.game.phase !== 'end', 6000);
      if (u1.room.game.turnNo !== turnBefore) autoEnded = true;
      lastAction = null;
      continue;
    }
    await sleep(50);
  }
  checks.autoEndTurn = autoEnded;
  checks.autoEndHold = holdOk === true;
  checks.autoEndResetOnce = resetOk === null ? 'no purchase happened' : resetOk;

  checks.serverStillUp = (await get('/healthz')).code === 200;
} catch (e) {
  checks.exception = e.stack || e.message;
} finally {
  srv?.kill('SIGTERM');
  await sleep(200);
  fs.rmSync(STATE_DIR, { recursive: true, force: true });
}
const ok = Object.values(checks).every((v) => v === true);
console.log(JSON.stringify({ ok, ...checks }, null, 1));
process.exit(ok ? 0 : 1);
