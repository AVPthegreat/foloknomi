// Average length of full computer games (4 computers, N seeds). Usage: node scripts/game-length.mjs [games=20] [players=4]
import BASE from "../shared/theme.js";
const THEME = structuredClone(BASE);
// Tuning only: FOLO_LADDER=3,6,9,12,15 rebuilds office rents from the base rent.
if (process.env.FOLO_LADDER) { const L = process.env.FOLO_LADDER.split(",").map(Number); for (const q of THEME.squares) if (q.type === "property") q.rent = [q.rent[0], ...L.map((m) => q.rent[0] * m)]; }
import { createGame, act, whoMustAct, netWorth, FAIR_KEYS } from '../shared/engine.js';
// v0.4.3: FOLO_FAIR=0 switches the Fair play rules off (the "before" numbers); FOLO_FAIR=all switches all 5 on.
// v0.4.5: FOLO_MONEY=0 switches player loans and the limited bank off (unlimited bank, as v0.4.4).
const MONEY = process.env.FOLO_MONEY === '0' ? { playerLoans: false, limitedBank: false } : {};
const FAIR = process.env.FOLO_FAIR === '0' ? Object.fromEntries(FAIR_KEYS.map((k) => [k, false])) : process.env.FOLO_FAIR === 'all' ? Object.fromEntries(FAIR_KEYS.map((k) => [k, true])) : {};
import { botAction, botFallback } from '../shared/bot.js';

function seeded(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
const games = Number(process.argv[2] || 20);
const n = Number(process.argv[3] || 4);
const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].slice(0, n);
const LEAD_AT = Number(process.env.FOLO_LEAD_AT || 60);
let leaderKept = 0; let leaderGames = 0;
let vcLoans = 0; let playerLoans = 0; let bankBrokeGames = 0; let bonds = 0; let ious = 0; let interestOnly = 0; let defaults = 0; let moneyBreaks = 0;
let sharesBought = 0; let sharesSold = 0; let dividends = 0; let dividendMoney = 0; let gamesWithShares = 0;
const moneyOf = (g) => g.players.reduce((n, p) => n + p.cash, 0) + (g.jackpot || 0) + (Number.isFinite(g.bank.reserve) ? g.bank.reserve : 0);
const turns = []; let unfinished = 0; const stuck = []; let refusedAll = 0; let builds = 0;
for (let seed = 1; seed <= games; seed++) {
  const rng = seeded(seed * 7919);
  let s = createGame({ players: ids.map((id) => ({ id, name: id })), settings: { ...FAIR, ...MONEY }, theme: THEME, rng });
  let steps = 0; let leader = null; let broke = false; let invested = false;
  const money0 = moneyOf(s);
  const all = new Set(ids);
  while (s.phase !== 'over' && steps < (Number(process.env.FOLO_MAX_STEPS) || 60000)) {
    steps += 1;
    if (leader === null && (s.turnNo || 0) >= LEAD_AT) {
      const alive = s.players.filter((p) => !p.bankrupt);
      leader = alive.reduce((a, b) => (netWorth(s, THEME, b.id) > netWorth(s, THEME, a.id) ? b : a)).id;
    }
    let moved = false;
    for (const p of s.players) {
      const a = botAction(s, THEME, p.id, all);
      if (!a) continue;
      const r = act(s, p.id, a, THEME, rng);
      if (r.error) { refusedAll += 1; if (process.env.FOLO_DEBUG) console.error('refused', a, r.error); const fb = botFallback(s, p.id); const r2 = fb && act(s, p.id, fb, THEME, rng); if (r2 && !r2.error) s = r2.state; } else {
        s = r.state; if (a.type === 'build') builds += 1;
        if (a.type === 'takeLoan') vcLoans += 1; if (a.type === 'buyBond') bonds += 1; if (a.type === 'loanInterestOnly') interestOnly += 1;
        if (a.type === 'invest') { sharesBought += 1; invested = true; } if (a.type === 'sellShare') sharesSold += 1;
        for (const f of s.fxList || []) { if (f.kind === 'loan' && f.what === 'signed') playerLoans += 1; if (f.kind === 'loan' && (f.what === 'default' || f.what === 'seized')) defaults += 1; if (f.kind === 'bank' && f.what === 'iou') { ious += 1; broke = true; } if (f.kind === 'dividend') { dividends += 1; dividendMoney += f.amount; } }
        if (Number.isFinite(s.bank.reserve) && moneyOf(s) !== money0) moneyBreaks += 1;
      }
      moved = true; break;
    }
    if (!moved) {
      if (s.phase === 'auction') s = act(s, '__system__', { type: 'auctionClose' }, THEME, rng).state;
      else throw new Error(`stalled ${s.phase}`);
    }
  }
  if (s.phase !== "over") { unfinished += 1; stuck.push(s.players.filter((p) => !p.bankrupt).map((p) => p.cash + ":" + Object.values(s.props).filter((x) => x.owner === p.id).length + ":" + Object.values(s.props).filter((x) => x.owner === p.id).reduce((n, x) => n + x.houses, 0)).join(" ")); }
  turns.push(s.turnNo || 0);
  if (broke) bankBrokeGames += 1;
  if (invested) gamesWithShares += 1;
  if (leader !== null && s.phase === 'over') { leaderGames += 1; if (s.winner === leader) leaderKept += 1; }
}
turns.sort((x, y) => x - y);
const avg = Math.round(turns.reduce((a, b) => a + b, 0) / turns.length);
console.log(JSON.stringify({ games, players: n, avgTurns: avg, median: turns[Math.floor(turns.length / 2)], min: turns[0], max: turns[turns.length - 1], unfinished, refused: refusedAll, buildsPerGame: Math.round(builds / games), leaderAtTurn: LEAD_AT, stalemates: turns.filter((t) => t >= 1500).length, leaderStillWins: `${leaderKept}/${leaderGames}`, vcLoans, playerLoans, interestOnly, defaults, bankBrokeGames, ious, bonds, moneyBreaks, sharesBought, sharesSold, gamesWithShares, dividends, dividendMoney, ...(process.env.FOLO_DEBUG ? { stuck } : {}) }));
