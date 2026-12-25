// Drives N bots through a real game over WebSocket until someone wins or a step limit.
import WebSocket from 'ws';
const URL = process.env.URL || 'ws://127.0.0.1:8787/ws';
const N = Number(process.env.N || 3);
const STEPS = Number(process.env.STEPS || 4000);
const bots = [];
let code = null; let last = null; let steps = 0; let errors = 0;
function mk(name) {
  return new Promise((res) => {
    const ws = new WebSocket(URL);
    const b = { ws, name, you: null };
    ws.on('open', () => res(b));
    ws.on('message', (d) => {
      const m = JSON.parse(d);
      if (m.t === 'joined') { b.you = m.you; code = m.code; }
      if (m.t === 'room') { last = m; b.room = m; }
      if (m.t === 'error') { errors++; if (process.env.V) console.log(name, 'ERR', m.message); }
    });
    bots.push(b);
  });
}
const send = (b, o) => b.ws.send(JSON.stringify(o));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const host = await mk('Asha');
send(host, { t: 'create', name: 'Asha' });
await wait(200);
for (let i = 1; i < N; i++) { const b = await mk(['Bilal', 'Chitra', 'Dev', 'Esha', 'Farah', 'Gopal', 'Hina'][i - 1]); send(b, { t: 'join', name: b.name, code }); await wait(50); }
await wait(200);
send(host, { t: 'start' });
await wait(300);
const T0 = Date.now();
while (steps < STEPS && Date.now() - T0 < 60000) {
  const g = last && last.game; if (!g) { await wait(50); continue; }
  if (g.phase === 'over') break;
  steps++;
  let actor; let action;
  if (g.debts.length) {
    const d = g.debts[0]; actor = bots.find((b) => b.you === d.from);
    const p = g.players.find((x) => x.id === d.from);
    if (p.cash >= d.amount) action = { type: 'payDebt' };
    else {
      const mine = Object.entries(g.props).filter(([, pr]) => pr.owner === p.id);
      const built = mine.filter(([, pr]) => pr.houses > 0).sort((a, b) => b[1].houses - a[1].houses)[0];
      const unm = mine.filter(([, pr]) => !pr.mortgaged && !pr.houses)[0];
      if (built) action = { type: 'sell', square: Number(built[0]) };
      else if (unm) action = { type: 'mortgage', square: Number(unm[0]) };
      else action = { type: 'bankrupt' };
    }
  } else if (g.phase === 'auction') {
    const a = g.auction; const id = a.active.find((x) => x !== a.bidder);
    actor = bots.find((b) => b.you === id);
    const p = g.players.find((x) => x.id === id);
    action = (a.high < 120 && p.cash > a.high + 20) ? { type: 'bid', amount: a.high + 10 } : { type: 'auctionPass' };
  } else {
    const cur = g.players[g.turn]; actor = bots.find((b) => b.you === cur.id);
    if (g.phase === 'roll') action = { type: 'roll' };
    else if (g.phase === 'buy') action = (steps % 5) ? { type: 'buy' } : { type: 'decline' };
    else if (g.phase === 'end') {
      // try building on any full set
      const sets = Object.entries(g.props).filter(([, pr]) => pr.owner === cur.id && !pr.mortgaged);
      if (cur.cash > 400 && sets.length && steps % 2) action = { type: 'build', square: Number(sets[steps % sets.length][0]) };
      else action = { type: 'endTurn' };
    }
  }
  if (!actor || !action) { if (process.env.V) console.log("stall", g.phase, g.debts.length); await wait(30); continue; }
  const seq = g.seq;
  send(actor, { t: 'act', action });
  await wait(8);
  for (let k = 0; k < 50 && last.game && last.game.seq === seq; k++) await wait(5);
}
const g = last.game;
console.log(JSON.stringify({ code, steps, errors, phase: g.phase, winner: g.winner && g.players.find((p) => p.id === g.winner).name, players: g.players.map((p) => [p.name, p.cash, p.bankrupt]), houses: g.bank }));
process.exit(0);
