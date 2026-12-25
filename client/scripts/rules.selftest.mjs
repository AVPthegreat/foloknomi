// Checks the client's rules against an engine: by default the CURRENT folonomy/shared/engine.js (pass another
// engine.js path, e.g. the next branch's, as the first argument).
//  1. Before the server's engine loads, the client's fallback mortgage maths (integer, rules/live.js) must give
//     what a current engine charges, including the 200 -> 220 case (not 221 from 200 * 1.1 in floating point).
//  2. After setRules(engine) (what loadRules() does with the server's /shared/engine.js), every number and check the
//     dialogs show must equal the engine's on many random game states, and "allowed" must mean the engine accepts it.
//  3. Through the engine itself: lifting the mortgage on a 400 company costs exactly what the client shows (220).
// Run (time-limited):  timeout 60 node client/scripts/rules.selftest.mjs [engine.js] [theme.js]
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const enginePath = path.resolve(process.argv[2] || path.join(here, '../../shared/engine.js'));
const themePath = path.resolve(process.argv[3] || path.join(path.dirname(enginePath), 'theme.js'));
const E = await import(pathToFileURL(enginePath).href);
const THEME = (await import(pathToFileURL(themePath).href)).default;
const L = await import(pathToFileURL(path.join(here, '../src/rules/live.js')).href);
const R = await import(pathToFileURL(path.join(here, '../src/dialogs/rules.js')).href);
console.log('engine:', enginePath, E.mortgageInterest ? '(integer mortgage maths)' : '(OLD engine: float mortgage maths)');

let checks = 0;
let bad = 0;
const same = (a, b, what) => { checks += 1; if (a !== b) { bad += 1; if (bad < 10) console.log('MISMATCH', what, a, b); } };

// ---------- 1. fallback (before the server engine loads) ----------
same(L.source, 'bundled', 'starts on the bundled fallback');
const SQ400 = { type: 'property', price: 400, house: 200 };
same(R.mortgageValue(SQ400), 200, 'fallback mortgage value of a 400 company');
same(R.unmortgageCost(SQ400), 220, 'fallback lift cost of a 400 company (200 + 20, not 221)');
same(R.mortgageInterest(SQ400), 20, 'fallback interest of a 400 company');
const intLift = (sq) => Math.floor(sq.price / 2) + Math.ceil(Math.floor(sq.price / 2) / 10);
for (const sq of THEME.squares.filter((s) => s.price)) {
  same(R.unmortgageCost(sq), intLift(sq), `fallback lift ${sq.name}`);
  if (E.mortgageInterest) same(R.unmortgageCost(sq), E.unmortgageCost(sq), `fallback vs engine lift ${sq.name}`);
}

// ---------- 2. with the engine loaded ----------
same(L.setRules(E, 'test'), true, 'setRules accepts the engine');
same(L.source, 'test', 'now on the engine');
let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
for (let n = 0; n < 300; n += 1) {
  const g = E.createGame({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }], theme: THEME, rng: rnd });
  for (const i of Object.keys(g.props)) {
    const r = rnd();
    g.props[i].owner = r < 0.5 ? 'a' : r < 0.7 ? 'b' : r < 0.8 ? 'c' : null;
    g.props[i].mortgaged = !!g.props[i].owner && rnd() < 0.15;
  }
  for (const grp of Object.keys(THEME.groups)) {
    const sqs = R.groupSquares(THEME, grp);
    if (!sqs.length || !THEME.squares[sqs[0]].house) continue;
    const owner = g.props[sqs[0]].owner;
    if (owner && sqs.every((i) => g.props[i].owner === owner && !g.props[i].mortgaged) && rnd() < 0.7) {
      const base = Math.floor(rnd() * 5);
      sqs.forEach((i, k) => { g.props[i].houses = Math.min(5, base + (k === 0 && rnd() < 0.5 ? 1 : 0)); });
    }
  }
  g.bank.houses = Math.floor(rnd() * 33);
  g.bank.hotels = Math.floor(rnd() * 13);
  g.players.forEach((p) => { p.cash = Math.floor(rnd() * 900); });
  g.phase = pick(['roll', 'end', 'buy']);
  for (const pid of ['a', 'b', 'c']) {
    same(R.netWorth(g, THEME, pid), E.netWorth(g, THEME, pid), 'netWorth');
    for (const i of Object.keys(g.props).map(Number)) {
      const sq = THEME.squares[i];
      same(R.rentFor(g, THEME, i, 7), E.rentFor(g, THEME, i, 7), `rent ${i}`);
      same(!R.buildProblem(g, THEME, pid, i), !E.buildProblem(g, THEME, pid, i), `build ${pid} ${i}`);
      same(!R.sellProblem(g, THEME, pid, i), !E.sellProblem(g, THEME, pid, i), `sell ${pid} ${i}`);
      same(!R.mortgageProblem(g, THEME, pid, i), !E.mortgageProblem(g, THEME, pid, i), `mortgage ${pid} ${i}`);
      same(!R.unmortgageProblem(g, THEME, pid, i), !E.unmortgageProblem(g, THEME, pid, i), `unmortgage ${pid} ${i}`);
      same(R.mortgageValue(sq), E.mortgageValue(sq), 'mortgageValue');
      same(R.unmortgageCost(sq), E.unmortgageCost(sq), 'unmortgageCost');
      // what the engine actually moves when the action runs
      const me = g.players.find((p) => p.id === pid);
      if (!R.buildProblem(g, THEME, pid, i)) {
        const r = E.act(g, pid, { type: 'build', square: i }, THEME);
        same(!r.error, true, 'engine accepts build');
        if (r.state) same(me.cash - r.state.players.find((p) => p.id === pid).cash, sq.house, `build cost ${i}`);
      }
      if (!R.sellProblem(g, THEME, pid, i)) {
        const r = E.act(g, pid, { type: 'sell', square: i }, THEME);
        same(!r.error, true, 'engine accepts sell');
        if (r.state) same(r.state.players.find((p) => p.id === pid).cash - me.cash, R.sellGain(g, THEME, pid, i), `sell amount shown ${i}`);
      }
      if (!R.mortgageProblem(g, THEME, pid, i)) {
        const r = E.act(g, pid, { type: 'mortgage', square: i }, THEME);
        same(!r.error, true, 'engine accepts mortgage');
        if (r.state) same(r.state.players.find((p) => p.id === pid).cash - me.cash, R.mortgageValue(sq), `mortgage value ${i}`);
      }
      if (!R.unmortgageProblem(g, THEME, pid, i)) {
        const r = E.act(g, pid, { type: 'unmortgage', square: i }, THEME);
        same(!r.error, true, 'engine accepts unmortgage');
        if (r.state) same(me.cash - r.state.players.find((p) => p.id === pid).cash, R.unmortgageCost(sq), `lift cost ${i}`);
      }
    }
  }
}

// a room snapshot (no fxList, log trimmed) runs through dryRun like the server's own state
{
  const g = E.createGame({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], theme: THEME, rng: rnd });
  const i = THEME.squares.findIndex((s) => s.type === 'property');
  for (const j of R.groupSquares(THEME, THEME.squares[i].group)) g.props[j].owner = 'a';
  const { fxList, ...snap } = g; // eslint-disable-line no-unused-vars
  const r = R.dryRun(snap, THEME, 'a', { type: 'build', square: i });
  same(r.error, undefined, 'dryRun on a snapshot builds');
  same(r.cash, -THEME.squares[i].house, 'dryRun build cost');
  same(snap.props[i].houses, 0, 'dryRun leaves the snapshot alone');
  same(!!R.dryRun(snap, THEME, 'b', { type: 'build', square: i }).error, true, 'dryRun refuses a build on a square you do not own');
}

// ---------- 3. the 200 -> 220 case through the engine ----------
{
  const i = THEME.squares.findIndex((s) => s.price === 400);
  const g = E.createGame({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], theme: THEME, rng: rnd });
  g.props[i].owner = 'a';
  g.props[i].mortgaged = true;
  g.players[0].cash = 1000;
  const r = E.act(g, 'a', { type: 'unmortgage', square: i }, THEME);
  const paid = r.state ? 1000 - r.state.players[0].cash : null;
  console.log(`${THEME.squares[i].name}: engine charges ${paid} to lift the mortgage; client shows ${R.unmortgageCost(THEME.squares[i])}`);
  same(paid, R.unmortgageCost(THEME.squares[i]), 'lift cost of the 400 company through the engine');
  if (E.mortgageInterest) same(paid, 220, 'a current engine charges 220');
}

console.log(bad ? `${bad} of ${checks} checks differ` : `client rules match the engine: ${checks} checks`);
process.exitCode = bad ? 1 : 0;
