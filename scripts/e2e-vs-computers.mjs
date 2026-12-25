// 1 human (scripted, over the real WebSocket) vs 3 computers, played to the end on a test server.
// Usage: URL=ws://127.0.0.1:8788/ws timeout 600 node scripts/e2e-vs-computers.mjs
import WebSocket from 'ws';
import THEME from '../shared/theme.js';
import { botAction } from '../shared/bot.js';

const URL = process.env.URL || 'ws://127.0.0.1:8788/ws';
const LIMIT_MS = Number(process.env.LIMIT_MS || 540000);
const ws = new WebSocket(URL);
let room = null; let you = null; let errors = 0; let actions = 0; let lastSeq = -1;
const t0 = Date.now();
const send = (o) => ws.send(JSON.stringify(o));
const done = (code) => {
  const g = room && room.game;
  const name = (id) => room.members.find((m) => m.id === id)?.name;
  console.log(JSON.stringify({
    ok: code === 0, secs: Math.round((Date.now() - t0) / 1000), humanActions: actions, errors,
    phase: g && g.phase, winner: g && name(g.winner), turns: g && g.turnNo,
    players: g && g.players.map((p) => `${p.name}${room.members.find((m) => m.id === p.id)?.bot ? ' (computer)' : ''}: ${p.bankrupt ? 'bankrupt' : p.cash}`),
    lastLog: g && g.log.slice(-4).map((l) => l.text),
  }, null, 1));
  process.exit(code);
};
ws.on('open', () => send({ t: 'create', name: 'Anant' }));
ws.on('message', (d) => {
  const m = JSON.parse(d);
  if (m.t === 'error') { errors += 1; console.log('server said:', m.message); return; }
  if (m.t === 'joined') { you = m.you; return; }
  if (m.t !== 'room') return;
  room = m;
  if (!m.game) {
    const bots = m.members.filter((x) => x.bot).length;
    if (bots < 3) { if (!m._asked) send({ t: 'addBot' }); return; }
    send({ t: 'start' });
    return;
  }
  const g = m.game;
  if (g.phase === 'over') done(0);
  if (g.seq === lastSeq) return;
  lastSeq = g.seq;
  const a = botAction(g, THEME, you, new Set(m.members.filter((x) => x.bot).map((x) => x.id)));
  if (a) { actions += 1; setTimeout(() => send({ t: 'act', action: a }), 20); }
});
setInterval(() => { if (Date.now() - t0 > LIMIT_MS) { console.log('time limit reached'); done(1); } }, 1000);
