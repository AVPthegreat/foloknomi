// Plays a short game through a running site: node scripts/cloudflare-check.mjs https://host [CODE TOKEN]
// With CODE and TOKEN it only checks that a saved seat can be taken back (after a restart).
import WebSocket from 'ws';
const [base, code, token] = process.argv.slice(2);
const wsUrl = `${base.replace(/^http/, 'ws')}/ws`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function client() {
  const c = { all: [], room: null, joined: null };
  c.ws = new WebSocket(wsUrl, { headers: { origin: base } });
  c.ws.on('message', (d) => { const m = JSON.parse(d); c.all.push(m); if (m.t === 'ping') c.ws.send('{"t":"pong"}'); if (m.t === 'room') c.room = m; if (m.t === 'joined') c.joined = m; });
  c.send = (o) => c.ws.send(JSON.stringify(o));
  c.until = async (f, what, ms = 20000) => { const t = Date.now(); while (!f(c)) { if (Date.now() - t > ms) throw new Error(`timed out: ${what}`); await wait(25); } };
  c.open = () => new Promise((r, j) => { c.ws.on('open', r); c.ws.on('error', j); });
  return c;
}
const ok = (what) => console.log('ok', what);
for (const [p, want] of [['/', 200], ['/r/ABCD', 200], ['/healthz', 200], ['/api/me', 200], ['/api/nope', 404], ['/api/leaderboard', 200]]) {
  const r = await fetch(base + p); if (r.status !== want) throw new Error(`${p} answered ${r.status}`); ok(`${p} ${r.status}`);
}
const a = client(); await a.open();
if (code) {
  a.send({ t: 'resume', code, token }); await a.until((c) => c.room, 'resume');
  ok(`seat taken back in ${code}: ${a.room.game.log.length} events, phase ${a.room.game.phase}`);
  a.send({ t: 'endGame' }); await a.until((c) => c.room.game.phase === 'over', 'end'); ok('game ended and recorded');
  a.ws.close(); process.exit(0);
}
a.send({ t: 'create', name: 'Asha' }); await a.until((c) => c.room, 'create');
const b = client(); await b.open(); b.send({ t: 'join', code: a.joined.code, name: 'Bilal' }); await b.until((c) => c.room, 'join');
a.send({ t: 'addBot' }); await a.until((c) => c.room.members.length === 3, 'bot'); ok('two people and a computer');
b.send({ t: 'chat', text: 'hi' }); await a.until((c) => c.room.chat.some((x) => x.text === 'hi'), 'chat'); ok('chat arrives');
const t0 = Date.now(); b.send({ t: 'chat', text: 'time' }); await b.until((c) => c.room.chat.some((x) => x.text === 'time'), 'echo'); ok(`round trip ${Date.now() - t0} ms`);
a.send({ t: 'start' }); await a.until((c) => c.room.game, 'start');
const end = Date.now() + 45000; let sent = -1;
while (Date.now() < end && new Set(a.room.game.log.map((l) => l.text).filter((x) => /rolls/.test(x)).map((x) => x.split(' ')[0])).size < 3) {
  const g = a.room.game; const me = [a, b].find((c) => c.joined.you === g.players[g.turn].id);
  if (me && sent !== g.seq) { sent = g.seq; if (g.phase === 'roll') me.send({ t: 'act', action: { type: 'roll' } }); else if (g.phase === 'buy') me.send({ t: 'act', action: { type: 'buy' } }); }
  await wait(100);
}
const names = new Set(a.room.game.log.map((l) => l.text).filter((x) => /rolls/.test(x)).map((x) => x.split(' ')[0]));
if (names.size < 3) throw new Error(`only ${[...names]} rolled`);
ok(`everyone rolled (${[...names].join(', ')}); turns end by themselves`);
await wait(1500);
console.log(`SEAT ${a.joined.code} ${a.joined.token}`);
a.ws.close(); b.ws.close(); process.exit(0);
