// Computer players ("Normal"). Pure: botAction(state, theme, pid) returns ONE action for this player to take now,
// or null if it has nothing to do. The server calls it again after every change, so a turn is a chain of
// small steps (raise money, pay, roll, buy, build, end turn) and a computer never stalls.
import {
  whoMustAct, groupSquares, ownsSet, setNeed, ownedInGroup, buildProblem, sellProblem, mortgageProblem, unmortgageProblem,
  mortgageValue, mortgageInterest, unmortgageCost, HOTEL, tradeKey, takeoverProblem, takeoverPrice, ruleOn, LOAN, LOAN_REPAY, netWorth,
  rentFor, boycotted, loanLeft,
} from './engine.js';

export const BOT_NAMES = ['Byte', 'Kernel', 'Cache', 'Pixel', 'Router', 'Socket', 'Lambda'];

const me = (s, pid) => s.players.find((p) => p.id === pid);
const owned = (s, pid) => Object.keys(s.props).map(Number).filter((i) => s.props[i].owner === pid);
const unownedCount = (s) => Object.values(s.props).filter((p) => p.owner === null).length;

// Money scale of the theme: 1 for the classic 200-salary board, 10 for the tech board's 2,000 salary.
const unit = (theme) => (theme.salary || 200) / 200;

// How much cash to keep in hand. Early on property is cheap insurance; later, rents with houses can hurt.
export function reserve(s, theme) {
  const left = unownedCount(s);
  const built = Object.values(s.props).some((p) => p.houses > 0);
  if (built) return 300 * unit(theme);
  if (left > 14) return 150 * unit(theme);
  return 220 * unit(theme);
}

// How many of idx's colour pid owns, not counting idx itself.
const othersOwned = (s, theme, pid, idx) => ownedInGroup(s, theme, pid, theme.squares[idx].group).filter((i) => i !== idx).length;
// Would owning idx give pid a set (setNeed companies of its colour) they do not have yet?
function completesSet(s, theme, pid, idx) {
  const sq = theme.squares[idx];
  if (sq.type !== 'property') return false;
  return othersOwned(s, theme, pid, idx) === setNeed(theme, sq.group) - 1;
}
// Does idx stop someone else from reaching a set (they are one company short and idx is one they could get)?
function blocksOther(s, theme, pid, idx) {
  const sq = theme.squares[idx];
  if (sq.type !== 'property') return false;
  const need = setNeed(theme, sq.group);
  return s.players.some((o) => o.id !== pid && !o.bankrupt && othersOwned(s, theme, o.id, idx) === need - 1);
}

function maxBid(s, theme, pid, idx) {
  const p = me(s, pid);
  const sq = theme.squares[idx];
  let want = sq.price;
  if (completesSet(s, theme, pid, idx)) want = Math.round(sq.price * 1.6);
  else if (blocksOther(s, theme, pid, idx)) want = Math.round(sq.price * 1.25);
  else if (sq.type === 'station' && owned(s, pid).some((i) => theme.squares[i].type === 'station')) want = Math.round(sq.price * 1.15);
  const keep = Math.round(reserve(s, theme) * 0.6);
  return Math.max(0, Math.min(want, p.cash - keep));
}

// Value of a bundle to whoever receives it (for trades).
function bundleValue(s, theme, receiver, side) {
  let v = side.cash || 0;
  v += (side.cards || 0) * 50 * unit(theme);
  for (const i of side.props || []) {
    const sq = theme.squares[i];
    let val = s.props[i].mortgaged ? mortgageValue(sq) - mortgageInterest(sq) : sq.price;
    if (completesSet(s, theme, receiver, i)) val *= 1.8;
    v += val;
  }
  return v;
}

// Accept a trade only if it is roughly fair for us and does not hand anyone a full set.
export function judgeTrade(s, theme, pid, t, proposerIsHuman = true) {
  const proposer = t.from;
  const getV = bundleValue(s, theme, pid, t.give);
  // what we give away, valued from the proposer's side
  const giveV = bundleValue(s, theme, proposer, t.get);
  const gets = t.get.props || [];
  const gives = t.give.props || [];
  for (const i of gets) {
    const sq = theme.squares[i];
    if (sq.type !== 'property') continue;
    const need = setNeed(theme, sq.group);
    const count = (who, plus, minus) => ownedInGroup(s, theme, who, sq.group).filter((j) => !minus.includes(j)).length
      + plus.filter((j) => theme.squares[j].group === sq.group).length;
    // hands the proposer a set they did not have?
    if (proposerIsHuman && !ownsSet(s, theme, proposer, sq.group) && count(proposer, gets, gives) >= need) return false;
    // breaks one of our own sets?
    if (ownsSet(s, theme, pid, sq.group) && count(pid, gives, gets) < need) return false;
  }
  const p = me(s, pid);
  if ((t.get.cash || 0) > p.cash - 50 * unit(theme)) return false;
  // a deal that completes one of OUR sets is worth taking at a slightly lower price
  const completesOurs = (t.give.props || []).some((i) => completesSet(s, theme, pid, i));
  return getV > 0 && getV >= giveV * (completesOurs ? 0.9 : 1.1);
}

// Pick the building to sell or property to mortgage that hurts least.
function raiseMoneyStep(s, theme, pid) {
  const mine = owned(s, pid);
  const inFullSet = (i) => theme.squares[i].type === 'property' && ownsSet(s, theme, pid, theme.squares[i].group);
  const byPrice = (a, b) => theme.squares[a].price - theme.squares[b].price;
  // 1. Mortgage loose properties (not part of a full set) first: they earn the least.
  const loose = mine.filter((i) => !inFullSet(i) && !mortgageProblem(s, theme, pid, i)).sort(byPrice);
  if (loose.length) return { type: 'mortgage', square: loose[0] };
  // 2. Sell buildings evenly, cheapest houses first.
  const sellable = mine.filter((i) => !sellProblem(s, theme, pid, i))
    .sort((a, b) => theme.squares[a].house - theme.squares[b].house);
  if (sellable.length) return { type: 'sell', square: sellable[0] };
  // 3. Mortgage what is left.
  const rest = mine.filter((i) => !mortgageProblem(s, theme, pid, i)).sort(byPrice);
  if (rest.length) return { type: 'mortgage', square: rest[0] };
  return null;
}

function buildStep(s, theme, pid) {
  const p = me(s, pid);
  const keep = reserve(s, theme);
  const options = owned(s, pid)
    .filter((i) => theme.squares[i].type === 'property' && !buildProblem(s, theme, pid, i) && p.cash - theme.squares[i].house >= keep)
    // prefer the dearer sets and the emptier squares
    .sort((a, b) => s.props[a].houses - s.props[b].houses || theme.squares[b].price - theme.squares[a].price);
  // stop at 3 houses unless rich (the third house is the big jump in rent)
  const pick = options.find((i) => s.props[i].houses < 3 || p.cash > keep + 500 * unit(theme));
  return pick === undefined ? null : { type: 'build', square: pick };
}

function unmortgageStep(s, theme, pid) {
  const p = me(s, pid);
  const keep = reserve(s, theme) * 2;
  const m = owned(s, pid).filter((i) => s.props[i].mortgaged && !unmortgageProblem(s, theme, pid, i) && p.cash - unmortgageCost(theme.squares[i]) >= keep)
    .sort((a, b) => {
      const sa = theme.squares[a]; const sb = theme.squares[b];
      const ia = sa.type === 'property' && ownsSet(s, theme, pid, sa.group) ? 0 : 1;
      const ib = sb.type === 'property' && ownsSet(s, theme, pid, sb.group) ? 0 : 1;
      return ia - ib;
    });
  return m.length ? { type: 'unmortgage', square: m[0] } : null;
}

// Offer a trade that gets us a set (setNeed companies of a colour): a swap if it gets them one too, else cash.
// Only asks a player who has enough of the colour to sell, has no buildings on it and would not lose a set.
// Never repeats an offer the same player declined in the last few rounds.
export function tradeIdea(s, theme, pid) {
  if (s.trades.some((t) => t.from === pid)) return null;
  const p = me(s, pid);
  const keep = reserve(s, theme);
  const groups = Object.keys(theme.groups).filter((g) => groupSquares(theme, g).length && theme.squares[groupSquares(theme, g)[0]].type === 'property');
  const recentNo = (to, key) => (s.declined || []).some((d) => d.from === pid && d.to === to && d.key === key && (s.turnNo || 0) - d.turnNo < 6 * s.players.length);
  const byPrice = (a, b) => theme.squares[a].price - theme.squares[b].price;
  const canGive = (who, g) => !ownsSet(s, theme, who, g) && !ownedInGroup(s, theme, who, g).some((i) => s.props[i].houses > 0);
  const ideas = [];
  for (const g of groups) {
    if (ownsSet(s, theme, pid, g)) continue;
    const mine = ownedInGroup(s, theme, pid, g);
    const short = setNeed(theme, g) - mine.length;
    if (!mine.length || short > 2) continue;
    for (const o of s.players) {
      if (o.id === pid || o.bankrupt || !canGive(o.id, g)) continue;
      const theirs = ownedInGroup(s, theme, o.id, g).sort(byPrice);
      if (theirs.length < short) continue;
      const missing = theirs.slice(0, short);
      const price = missing.reduce((n, i) => n + theme.squares[i].price, 0);
      // a swap that gets them a set too
      let swap = null;
      for (const h of groups) {
        if (h === g || ownsSet(s, theme, o.id, h) || !canGive(pid, h)) continue;
        const theyShort = setNeed(theme, h) - ownedInGroup(s, theme, o.id, h).length;
        const mineH = ownedInGroup(s, theme, pid, h).sort(byPrice);
        if (ownedInGroup(s, theme, o.id, h).length && theyShort <= 2 && mineH.length >= theyShort) { swap = mineH.slice(0, theyShort); break; }
      }
      if (swap) {
        const giveV = swap.reduce((n, i) => n + theme.squares[i].price, 0);
        const cash = Math.max(0, Math.min(p.cash - keep, Math.round(((price - giveV) * 1.8) / 10) * 10));
        ideas.push({ to: o.id, give: { cash, props: swap, cards: 0 }, get: { cash: 0, props: missing, cards: 0 }, score: 2 });
        continue;
      }
      const mult = short === 1 ? 2.1 : 1.5;
      const cash = Math.round((price * mult) / 10) * 10;
      if (p.cash - cash >= keep) ideas.push({ to: o.id, give: { cash, props: [], cards: 0 }, get: { cash: 0, props: missing, cards: 0 }, score: 1 });
    }
  }
  const fresh = ideas.filter((t) => !recentNo(t.to, tradeKey(t))).sort((a, b) => b.score - a.score);
  if (!fresh.length) return null;
  const t = fresh[0];
  return { type: 'proposeTrade', to: t.to, give: t.give, get: t.get };
}

function loanHelps(s, theme, pid, owed) {
  const p = me(s, pid);
  if (p.loan || !ruleOn(s, 'vcLoan') || p.cash + LOAN < owed) return false;
  const loose = owned(s, pid).some((i) => !mortgageProblem(s, theme, pid, i) && !(theme.squares[i].type === 'property' && ownsSet(s, theme, pid, theme.squares[i].group)));
  if (loose) return false;
  // worth it only if what we keep (a set, offices) is worth more than the 1,000 interest: we hold a set
  return owned(s, pid).some((i) => theme.squares[i].type === 'property' && ownsSet(s, theme, pid, theme.squares[i].group)) && p.cash + LOAN - owed >= LOAN_REPAY / 4;
}

// Take over the company we landed on when it is sensible: it gives us a set or adds to one, and we keep a reserve.
function takeoverStep(s, theme, pid) {
  const o = s.takeover;
  if (!o || o.pid !== pid || o.turnNo !== (s.turnNo || 0) || takeoverProblem(s, theme, pid, o.square)) return null;
  const p = me(s, pid);
  const price = takeoverPrice(theme.squares[o.square]);
  return p.cash - price >= reserve(s, theme) * 1.5 ? { type: 'takeover' } : null;
}

// v0.4.3 boycott (when the room has it on): join a boycott someone already called on the leader's company, else call one
// on the leader's dearest-rent company. Never when we are the leader ourselves. Once per game (the engine enforces it).
function boycottStep(s, theme, pid) {
  const p = me(s, pid);
  if (!ruleOn(s, 'boycott') || p.boycott != null) return null;
  const alive = s.players.filter((x) => !x.bankrupt);
  if (alive.length < 3) return null;
  const w = new Map(alive.map((x) => [x.id, netWorth(s, theme, x.id)]));
  const leader = alive.reduce((a, b) => (w.get(b.id) > w.get(a.id) ? b : a));
  if (leader.id === pid) return null;
  const theirs = Object.keys(s.props).map(Number).filter((i) => s.props[i].owner === leader.id && theme.squares[i].type === 'property' && !boycotted(s, i));
  if (!theirs.length) return null;
  const called = theirs.find((i) => s.boycotts && s.boycotts[i] && s.boycotts[i].until == null && s.boycotts[i].by.some((id) => id !== pid));
  if (called !== undefined) return { type: 'boycott', square: called };
  const best = theirs.map((i) => [i, rentFor(s, theme, i, 7)]).sort((a, b) => b[1] - a[1])[0];
  return best && best[1] >= 1000 * unit(theme) / 10 ? { type: 'boycott', square: best[0] } : null;
}

// A game that has run STALEMATE_TURNS turns is a stalemate (bank out of offices, rents that cancel out): the poorest
// computer concedes at the end of its turn, so every game ends. Real games never get near this many turns.
export const STALEMATE_TURNS = 1500;
function concedes(s, theme, pid) {
  if ((s.turnNo || 0) < STALEMATE_TURNS) return false;
  const alive = s.players.filter((p) => !p.bankrupt);
  if (alive.length < 2) return false;
  const w = (id) => netWorth(s, theme, id);
  const mine = w(pid);
  return alive.every((p) => p.id === pid || w(p.id) >= mine);
}

export function botAction(s, theme, pid, bots = null) {
  if (!s || s.phase === 'over') return null;
  const p = me(s, pid);
  if (!p || p.bankrupt) return null;

  // Debts come first, and only the first debtor may act.
  if (s.debts.length) {
    const d = s.debts[0];
    if (d.from !== pid) return null;
    if (p.cash >= d.amount) return { type: 'payDebt' };
    // A VC loan instead of breaking up a set: only when it covers the debt and nothing loose is left to mortgage.
    if (loanHelps(s, theme, pid, d.amount)) return { type: 'takeLoan' };
    return raiseMoneyStep(s, theme, pid) || { type: 'bankrupt' };
  }

  if (s.phase === 'auction' && s.auction) {
    const a = s.auction;
    if (!a.active.includes(pid) || a.bidder === pid) return null;
    const cap = maxBid(s, theme, pid, a.square);
    const step = Math.max(5, Math.round(theme.squares[a.square].price * 0.05 / 5) * 5);
    const next = a.high + step;
    if (next <= cap) return { type: 'bid', amount: next };
    if (a.high + 1 <= cap && a.high + 1 > a.high) return { type: 'bid', amount: a.high + 1 };
    return { type: 'auctionPass' };
  }

  // Answer offers made to us.
  const offer = s.trades.find((t) => t.to === pid);
  if (offer) {
    const proposerIsHuman = bots ? !bots.has(offer.from) : true;
    return { type: judgeTrade(s, theme, pid, offer, proposerIsHuman) ? 'acceptTrade' : 'declineTrade', id: offer.id };
  }

  if (whoMustAct(s) !== pid) return null;

  if (s.phase === 'roll') {
    const tk = takeoverStep(s, theme, pid);
    if (tk) return tk;
    if (p.inJail) {
      const early = unownedCount(s) > 8;
      if (early && p.cards.length) return { type: 'useCard' };
      if (early && p.cash >= theme.jailFine + reserve(s, theme)) return { type: 'payFine' };
    }
    return { type: 'roll' };
  }
  if (s.phase === 'buy') {
    const idx = s.pendingBuy;
    const sq = theme.squares[idx];
    const after = p.cash - sq.price;
    const keep = completesSet(s, theme, pid, idx) || blocksOther(s, theme, pid, idx) ? 50 : reserve(s, theme);
    if (after >= keep) return { type: 'buy' };
    // short of cash for a set-completing square: mortgage a loose property first
    if (completesSet(s, theme, pid, idx) && after < 0) {
      const loose = owned(s, pid).find((i) => !mortgageProblem(s, theme, pid, i) && !(theme.squares[i].type === 'property' && ownsSet(s, theme, pid, theme.squares[i].group)) && theme.squares[i].group !== sq.group);
      if (loose !== undefined && p.cash + mortgageValue(theme.squares[loose]) >= sq.price) return { type: 'mortgage', square: loose };
    }
    return { type: 'decline' };
  }
  if (s.phase === 'end') {
    if (concedes(s, theme, pid)) return { type: 'resign' };
    const left = loanLeft(p); // v0.4.3: repay the VC loan early once it leaves a healthy reserve
    if (left > 0 && p.cash - left >= reserve(s, theme) * 3) return { type: 'repayLoan' };
    return takeoverStep(s, theme, pid) || unmortgageStep(s, theme, pid) || buildStep(s, theme, pid) || boycottStep(s, theme, pid) || tradeIdea(s, theme, pid) || { type: 'endTurn' };
  }
  return null;
}

// If a computer's chosen action is refused (should not happen), this keeps the game moving.
export function botFallback(s, pid) {
  if (s.debts.length && s.debts[0].from === pid) return { type: 'bankrupt' };
  if (s.phase === 'auction' && s.auction && s.auction.active.includes(pid) && s.auction.bidder !== pid) return { type: 'auctionPass' };
  const t = s.trades.find((x) => x.to === pid);
  if (t) return { type: 'declineTrade', id: t.id };
  if (whoMustAct(s) === pid) {
    if (s.phase === 'roll') return { type: 'roll' };
    if (s.phase === 'buy') return { type: 'decline' };
    if (s.phase === 'end') return { type: 'endTurn' };
  }
  return null;
}

export { HOTEL };
