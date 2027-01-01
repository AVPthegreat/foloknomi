// Folonomy rules engine. Pure: act(state, playerId, action, rng) returns a NEW state or an error.
// The server owns the only real copy of the state; the client only renders it.

export const MAX_PLAYERS = 8;
export const BANK_HOUSES = 32;
export const BANK_HOTELS = 12;
export const HOTEL = 5;

export class GameError extends Error {}
const fail = (msg) => { throw new GameError(msg); };

export const DEFAULT_SETTINGS = {
  startingCash: 1500, // a theme's own default wins (defaultSettings)
  jackpot: false, // tax and fees go to the café pot; landing there collects it (a theme may switch it on by default)
  auctions: true, // a declined property goes to auction
  turnTimer: 90, // seconds, 0 = off (the server enforces it). On by default so one absent player cannot freeze a game.
  autoEndTurn: true, // the server ends a human's turn a few seconds after their landing is fully resolved
};

export const MIN_STARTING_CASH = 500;
export const MAX_STARTING_CASH = 100000;

// The room defaults for a theme: its recommended starting cash and its café pot default.
export function defaultSettings(theme) {
  const s = { ...DEFAULT_SETTINGS };
  if (theme && Number.isFinite(theme.startingCash)) s.startingCash = theme.startingCash;
  if (theme && theme.cafePot !== undefined) s.jackpot = !!theme.cafePot;
  return s;
}

export function cleanSettings(input = {}, base = DEFAULT_SETTINGS) {
  const s = { ...base };
  if (input.startingCash !== undefined) {
    const v = Math.round(Number(input.startingCash));
    if (Number.isFinite(v)) s.startingCash = Math.min(MAX_STARTING_CASH, Math.max(MIN_STARTING_CASH, v));
  }
  if (input.jackpot !== undefined) s.jackpot = !!input.jackpot;
  if (input.auctions !== undefined) s.auctions = !!input.auctions;
  if (input.autoEndTurn !== undefined) s.autoEndTurn = !!input.autoEndTurn;
  if (input.turnTimer !== undefined) {
    const v = Math.round(Number(input.turnTimer));
    if (Number.isFinite(v)) s.turnTimer = v <= 0 ? 0 : Math.min(300, Math.max(15, v));
  }
  return s;
}

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function createGame({ players, settings = {}, theme, rng = Math.random }) {
  if (!Array.isArray(players) || players.length < 2) fail('At least two players are needed.');
  if (players.length > MAX_PLAYERS) fail(`At most ${MAX_PLAYERS} players can play.`);
  const st = cleanSettings(settings, defaultSettings(theme));
  const props = {};
  theme.squares.forEach((sq, i) => {
    if (sq.price) props[i] = { owner: null, houses: 0, mortgaged: false };
  });
  const s = {
    v: 1,
    themeVersion: theme.version || 0, // the server closes a saved game made on another board version
    settings: st,
    players: players.map((p, i) => ({
      id: p.id,
      name: p.name,
      seat: i, // join order; play order is decided by the opening roll (s.order)
      color: theme.playerColors[i % theme.playerColors.length],
      token: theme.tokens[i % theme.tokens.length],
      cash: st.startingCash,
      pos: 0,
      inJail: false,
      jailTries: 0,
      cards: [], // decks of held get-out cards
      bankrupt: false,
    })),
    props,
    bank: { houses: BANK_HOUSES, hotels: BANK_HOTELS },
    decks: {
      pivot: shuffle(theme.cards.pivot.map((_, i) => i), rng),
      funding: shuffle(theme.cards.funding.map((_, i) => i), rng),
    },
    turn: 0,
    phase: 'roll', // roll | buy | auction | end | over
    doubles: 0,
    rollAgain: false,
    dice: null,
    pendingBuy: null,
    auction: null,
    auctionQueue: [],
    resume: null,
    debts: [],
    trades: [],
    declined: [], // recent declined offers {from, to, key, turnNo}: lets computers avoid repeating them
    turnNo: 0,
    jackpot: 0,
    winner: null,
    seq: 0,
    log: [],
    fx: null, // last visual event: {seq, kind, ...}
  };
  rollForOrder(s, rng);
  return s;
}

// Turn order by roll: everyone rolls two dice, highest first; players who tie roll again among themselves
// (after 20 tied rounds, which only a broken rng can cause, seat order decides). Logs one 'order' line.
function rollForOrder(s, rng) {
  const rolls = new Map(s.players.map((p) => [p.id, []]));
  const rank = (group, round) => {
    if (group.length < 2 || round >= 20) return group;
    for (const p of group) { const d = rollDice(rng); rolls.get(p.id).push(d[0] + d[1]); }
    const byTotal = new Map();
    for (const p of group) {
      const t = rolls.get(p.id)[rolls.get(p.id).length - 1];
      if (!byTotal.has(t)) byTotal.set(t, []);
      byTotal.get(t).push(p);
    }
    return [...byTotal.keys()].sort((x, y) => y - x).flatMap((t) => rank(byTotal.get(t), round + 1));
  };
  s.players = rank(s.players.slice(), 0);
  s.order = s.players.map((p) => p.id);
  const part = (p) => `${p.name} ${rolls.get(p.id).join(' then ')}`;
  log(s, `Turn order by roll: ${s.players.map(part).join(', ')}.`, 'order');
}

// ---------- helpers ----------
export const player = (s, id) => s.players.find((p) => p.id === id);
export const current = (s) => s.players[s.turn];
const fmt = (theme, n) => `${theme.currency}${Number(n).toLocaleString('en-IN')}`;
const feeName = (theme) => theme.jailFeeName || 'fine';

function log(s, text, kind = 'info') {
  s.seq += 1;
  s.log.push({ seq: s.seq, text, kind });
  if (s.log.length > 200) s.log.splice(0, s.log.length - 200);
}
function fx(s, data) {
  s.seq += 1;
  s.fx = { seq: s.seq, ...data };
  s.fxList = s.fxList || [];
  s.fxList.push(s.fx);
}

export function groupSquares(theme, group) {
  const out = [];
  theme.squares.forEach((sq, i) => { if (sq.group === group) out.push(i); });
  return out;
}
// How many companies of a colour make a "set": theme.setThreshold (3 in the tech theme), or the whole colour.
export function setNeed(theme, group) {
  const n = groupSquares(theme, group).length;
  return theme.setThreshold ? Math.min(theme.setThreshold, n) : n;
}
// The squares of a colour this player owns.
export function ownedInGroup(s, theme, pid, group) {
  return groupSquares(theme, group).filter((i) => s.props[i].owner === pid);
}
// Owning enough of a colour (setNeed): base rent doubles on your companies of it and you may build on them.
export function ownsSet(s, theme, pid, group) {
  return ownedInGroup(s, theme, pid, group).length >= setNeed(theme, group);
}
// For the client's build dialog: every colour where this player holds a set, with their own squares of it and
// whether building is open there now (none of them mortgaged). Build evenly across `squares`.
export function buildableGroups(s, theme, pid) {
  const out = [];
  for (const g of Object.keys(theme.groups)) {
    const all = groupSquares(theme, g);
    if (!all.length || theme.squares[all[0]].type !== 'property' || !ownsSet(s, theme, pid, g)) continue;
    const squares = ownedInGroup(s, theme, pid, g);
    out.push({ group: g, need: setNeed(theme, g), squares, mortgaged: squares.some((i) => s.props[i].mortgaged) });
  }
  return out;
}
function countOwned(s, theme, pid, type) {
  let n = 0;
  theme.squares.forEach((sq, i) => { if (sq.type === type && s.props[i].owner === pid) n += 1; });
  return n;
}

export function rentFor(s, theme, idx, diceTotal, opts = {}) {
  const sq = theme.squares[idx];
  const pr = s.props[idx];
  if (!pr || pr.owner === null || pr.mortgaged) return 0;
  if (sq.type === 'property') {
    if (pr.houses > 0) return sq.rent[pr.houses];
    return ownsSet(s, theme, pr.owner, sq.group) ? sq.rent[0] * 2 : sq.rent[0];
  }
  if (sq.type === 'station') {
    const n = countOwned(s, theme, pr.owner, 'station');
    const table = theme.stationRent || [25, 50, 100, 200];
    const base = table[Math.min(n, table.length) - 1];
    return opts.double ? base * 2 : base;
  }
  if (sq.type === 'utility') {
    const n = countOwned(s, theme, pr.owner, 'utility');
    const [one, both] = theme.utilityMult || [4, 10];
    const mult = opts.tenX ? both : n >= 2 ? both : one;
    return diceTotal * mult;
  }
  return 0;
}

export const mortgageValue = (sq) => Math.floor(sq.price / 2);
// Integer maths on purpose: 200 * 1.1 is 220.00000000000003 in floating point, which would round up to 221.
export const mortgageInterest = (sq) => Math.ceil(mortgageValue(sq) / 10);
export const unmortgageCost = (sq) => mortgageValue(sq) + mortgageInterest(sq);

export function netWorth(s, theme, pid) {
  const p = player(s, pid);
  let w = p.cash;
  theme.squares.forEach((sq, i) => {
    const pr = s.props[i];
    if (!pr || pr.owner !== pid) return;
    w += pr.mortgaged ? 0 : mortgageValue(sq);
    if (pr.houses) w += Math.floor((pr.houses * sq.house) / 2);
  });
  return w;
}

// Final places once a game is over: 1 = the winner, then the players still in by net worth (seat order on a
// tie), then the bankrupt players, last out first. Bankrupt players finish with a net worth of 0.
export function finalStandings(s, theme) {
  const rows = s.players.map((p, i) => ({
    id: p.id, seat: p.seat ?? i, bankrupt: !!p.bankrupt, outNo: p.outNo || 0, netWorth: p.bankrupt ? 0 : netWorth(s, theme, p.id),
  }));
  rows.sort((a, b) => {
    if (a.id === s.winner) return -1;
    if (b.id === s.winner) return 1;
    if (a.bankrupt !== b.bankrupt) return a.bankrupt ? 1 : -1;
    if (!a.bankrupt) return b.netWorth - a.netWorth || a.seat - b.seat;
    return b.outNo - a.outNo || a.seat - b.seat;
  });
  return rows.map((r, i) => ({ id: r.id, place: i + 1, netWorth: r.netWorth, bankrupt: r.bankrupt }));
}

// Money owed to the bank or to a player. If cash is short, a debt is queued and the debtor
// must raise money (sell buildings, mortgage) or declare bankruptcy before play goes on.
function charge(s, theme, pid, amount, to = null, reason = '') {
  if (amount <= 0) return;
  const p = player(s, pid);
  if (p.cash >= amount && !s.debts.some((d) => d.from === pid)) {
    p.cash -= amount;
    if (to) player(s, to).cash += amount;
    else if (s.settings.jackpot && reason !== 'build') s.jackpot += amount;
    fx(s, { kind: 'money', from: pid, to, amount });
  } else {
    s.debts.push({ from: pid, to, amount, reason });
    log(s, `${p.name} owes ${fmt(theme, amount)}${to ? ` to ${player(s, to).name}` : ''} and must raise money.`, 'warn');
  }
}
function pay(s, pid, amount) {
  player(s, pid).cash += amount;
  fx(s, { kind: 'money', from: null, to: pid, amount });
}

function activePlayers(s) { return s.players.filter((p) => !p.bankrupt); }

function nextTurn(s, theme) {
  if (s.phase === 'over') return;
  const n = s.players.length;
  let i = s.turn;
  for (let k = 0; k < n; k++) {
    i = (i + 1) % n;
    if (!s.players[i].bankrupt) break;
  }
  s.turn = i;
  s.turnNo = (s.turnNo || 0) + 1;
  s.phase = 'roll';
  s.doubles = 0;
  s.rollAgain = false;
  s.pendingBuy = null;
  log(s, `${s.players[i].name}'s turn.`, 'turn');
}

function sendToJail(s, theme, p) {
  p.pos = 10;
  p.inJail = true;
  p.jailTries = 0;
  s.doubles = 0;
  s.rollAgain = false;
  fx(s, { kind: 'jail', pid: p.id });
  log(s, `${p.name} goes to the ${theme.squares[10].name}.`, 'bad');
}

// Two fresh dice from the injected rng every time (the server passes crypto.randomInt); nothing is cached.
export function rollDice(rng) {
  return [1 + Math.floor(rng() * 6), 1 + Math.floor(rng() * 6)];
}

// Move a player forwards by steps (or backwards when steps < 0); pays salary on passing Start.
function moveBy(s, theme, p, steps) {
  const from = p.pos;
  const to = (((from + steps) % 40) + 40) % 40;
  if (steps > 0 && from + steps >= 40) {
    pay(s, p.id, theme.salary);
    log(s, `${p.name} passes ${theme.squares[0].name} and collects ${fmt(theme, theme.salary)}.`, 'good');
  }
  p.pos = to;
  fx(s, { kind: 'move', pid: p.id, from, to, steps });
}
function moveTo(s, theme, p, to) {
  const steps = (to - p.pos + 40) % 40;
  moveBy(s, theme, p, steps === 0 ? 40 : steps);
}

function afterLanding(s) {
  if (s.phase === 'over') return;
  if (s.phase === 'buy' || s.phase === 'auction') return;
  s.phase = s.rollAgain && !current(s).inJail ? 'roll' : 'end';
}

function startAuction(s, theme, idx, resumePhase) {
  s.auction = {
    square: idx,
    high: 0,
    bidder: null,
    active: activePlayers(s).map((p) => p.id),
  };
  s.resume = resumePhase;
  s.phase = 'auction';
  log(s, `${theme.squares[idx].name} goes to auction.`, 'info');
}

function finishAuction(s, theme) {
  const a = s.auction;
  const sq = theme.squares[a.square];
  if (a.bidder) {
    const p = player(s, a.bidder);
    p.cash -= a.high;
    s.props[a.square].owner = p.id;
    fx(s, { kind: 'money', from: p.id, to: null, amount: a.high });
    log(s, `${p.name} wins ${sq.name} at auction for ${fmt(theme, a.high)}.`, 'good');
  } else {
    log(s, `No bids. ${sq.name} stays with the bank.`, 'info');
  }
  s.auction = null;
  if (s.auctionQueue.length) {
    startAuction(s, theme, s.auctionQueue.shift(), s.resume);
    return;
  }
  const r = s.resume;
  s.resume = null;
  if (r === 'next') { s.phase = 'end'; nextTurn(s, theme); } else s.phase = r || 'end';
}

function landOn(s, theme, p, diceTotal, opts = {}, rng = Math.random) {
  const idx = p.pos;
  const sq = theme.squares[idx];
  switch (sq.type) {
    case 'property':
    case 'station':
    case 'utility': {
      const pr = s.props[idx];
      if (pr.owner === null) {
        s.pendingBuy = idx;
        s.phase = 'buy';
        return;
      }
      if (pr.owner === p.id) { log(s, `${p.name} lands on their own ${sq.name}.`); break; }
      if (pr.mortgaged) { log(s, `${sq.name} is mortgaged, so no rent.`); break; }
      let total = diceTotal;
      if (sq.type === 'utility' && opts.tenX) {
        const d = rollDice(rng);
        total = d[0] + d[1];
        s.dice = d;
        fx(s, { kind: 'dice', dice: d });
      }
      const rent = rentFor(s, theme, idx, total, opts);
      const owner = player(s, pr.owner);
      log(s, `${p.name} pays ${fmt(theme, rent)} rent to ${owner.name} for ${sq.name}.`, 'bad');
      charge(s, theme, p.id, rent, owner.id, 'rent');
      break;
    }
    case 'tax':
      log(s, `${p.name} pays ${fmt(theme, sq.amount)} for ${sq.name}.`, 'bad');
      charge(s, theme, p.id, sq.amount, null, 'tax');
      break;
    case 'card':
      drawCard(s, theme, p, sq.deck, rng);
      return;
    case 'gotojail':
      sendToJail(s, theme, p);
      s.phase = 'end';
      return;
    case 'rest':
      if (s.settings.jackpot && s.jackpot > 0) {
        log(s, `${p.name} takes the ${fmt(theme, s.jackpot)} pot at ${sq.name}.`, 'good');
        pay(s, p.id, s.jackpot);
        s.jackpot = 0;
      }
      break;
    default:
      break;
  }
  afterLanding(s);
}

function drawCard(s, theme, p, deckId, rng) {
  const deck = s.decks[deckId];
  if (!deck.length) { afterLanding(s); return; }
  const ci = deck.shift();
  const card = theme.cards[deckId][ci];
  if (card.kind !== 'jailFree') deck.push(ci);
  fx(s, { kind: 'card', deck: deckId, card: ci, pid: p.id, text: card.text });
  log(s, `${p.name} draws ${theme.decks[deckId].name}: ${card.text}`, 'card');
  switch (card.kind) {
    case 'move': moveTo(s, theme, p, card.to); landOn(s, theme, p, s.dice ? s.dice[0] + s.dice[1] : 0, {}, rng); return;
    case 'moveBy': moveBy(s, theme, p, card.by); landOn(s, theme, p, s.dice ? s.dice[0] + s.dice[1] : 0, {}, rng); return;
    case 'nearest': {
      let i = p.pos;
      do { i = (i + 1) % 40; } while (theme.squares[i].type !== card.target);
      moveTo(s, theme, p, i);
      landOn(s, theme, p, 0, card.target === 'station' ? { double: true } : { tenX: true }, rng);
      return;
    }
    case 'collect': pay(s, p.id, card.amount); break;
    case 'pay': charge(s, theme, p.id, card.amount, null, 'card'); break;
    case 'payPercent': {
      const due = Math.round((p.cash * card.percent) / 100 / 10) * 10;
      if (due > 0) { log(s, `${p.name} pays ${fmt(theme, due)} (${card.percent}% of their cash).`, 'bad'); charge(s, theme, p.id, due, null, 'card'); } else log(s, `${p.name} has no cash to tax.`);
      break;
    }
    case 'payEach':
      for (const o of activePlayers(s)) if (o.id !== p.id) charge(s, theme, p.id, card.amount, o.id, 'card');
      break;
    case 'collectEach':
      for (const o of activePlayers(s)) if (o.id !== p.id) charge(s, theme, o.id, card.amount, p.id, 'card');
      break;
    case 'repairs': {
      let cost = 0;
      Object.entries(s.props).forEach(([, pr]) => {
        if (pr.owner !== p.id) return;
        if (pr.houses === HOTEL) cost += card.hotel; else cost += pr.houses * card.house;
      });
      if (cost) charge(s, theme, p.id, cost, null, 'card');
      else log(s, `${p.name} has no buildings, so nothing to pay.`);
      break;
    }
    case 'jailFree': p.cards.push(deckId); break;
    case 'gotojail': sendToJail(s, theme, p); s.phase = 'end'; return;
    default: break;
  }
  afterLanding(s);
}

function checkWinner(s, theme) {
  const alive = activePlayers(s);
  if (alive.length === 0) {
    // Everyone is out (only possible through removals): the game ends with no winner.
    s.phase = 'over';
    s.winner = null;
    s.auction = null; s.auctionQueue = []; s.debts = []; s.trades = [];
    log(s, 'Every player is out, so the game ends with no winner.', 'warn');
    return true;
  }
  if (alive.length === 1) {
    s.phase = 'over';
    s.winner = alive[0].id;
    s.auction = null;
    s.auctionQueue = [];
    s.debts = [];
    s.trades = [];
    fx(s, { kind: 'win', pid: alive[0].id });
    log(s, `${alive[0].name} wins Folonomy.`, 'good');
    return true;
  }
  return false;
}

function goBankrupt(s, theme, pid) {
  const p = player(s, pid);
  // The estate goes to the first PLAYER this player owes (F7); debts to the bank alone send it to the bank.
  const debt = s.debts.find((d) => d.from === pid && d.to) || null;
  const creditor = debt ? player(s, debt.to) : null;
  const wasCurrent = current(s).id === pid;
  // Buildings go back to the bank at half price; that cash joins the estate.
  let cash = p.cash;
  const owned = [];
  theme.squares.forEach((sq, i) => {
    const pr = s.props[i];
    if (!pr || pr.owner !== pid) return;
    if (pr.houses === HOTEL) { s.bank.hotels += 1; cash += Math.floor((sq.house * 5) / 2); }
    else if (pr.houses) { s.bank.houses += pr.houses; cash += Math.floor((sq.house * pr.houses) / 2); }
    pr.houses = 0;
    owned.push(i);
  });
  p.cash = 0;
  p.bankrupt = true;
  s.outCount = (s.outCount || 0) + 1;
  p.outNo = s.outCount; // order of going out: 1 = first (used for final places)
  s.debts = s.debts.filter((d) => d.from !== pid);
  // Debts owed TO the bankrupt player are cancelled too.
  s.debts = s.debts.filter((d) => d.to !== pid);
  s.trades = s.trades.filter((t) => t.from !== pid && t.to !== pid);
  if (s.auction) {
    s.auction.active = s.auction.active.filter((x) => x !== pid);
    if (s.auction.bidder === pid) { s.auction.bidder = null; s.auction.high = 0; }
  }
  if (creditor) {
    creditor.cash += cash;
    for (const i of owned) {
      s.props[i].owner = creditor.id;
      // Classic rule: the receiver of a mortgaged property pays 10% interest at once.
      if (s.props[i].mortgaged) charge(s, theme, creditor.id, mortgageInterest(theme.squares[i]), null, 'interest');
    }
    creditor.cards.push(...p.cards);
    log(s, `${p.name} is bankrupt. ${creditor.name} takes ${fmt(theme, cash)} and ${owned.length} properties.`, 'bad');
  } else {
    for (const i of owned) { s.props[i].owner = null; s.props[i].mortgaged = false; }
    for (const d of p.cards) s.decks[d].push(theme.cards[d].findIndex((c) => c.kind === 'jailFree'));
    log(s, `${p.name} is bankrupt to the bank. Their properties return to the bank.`, 'bad');
  }
  p.cards = [];
  fx(s, { kind: 'bankrupt', pid });
  if (checkWinner(s, theme)) return;
  if (wasCurrent && s.phase === 'auction') s.resume = 'next'; // the turn moves on once the running auction ends
  if (!creditor && s.settings.auctions && owned.length) {
    const resume = wasCurrent ? 'next' : s.phase === 'auction' ? s.resume : s.phase;
    if (s.phase === 'auction') s.auctionQueue.push(...owned);
    else { s.auctionQueue = owned.slice(1); startAuction(s, theme, owned[0], resume); }
    return;
  }
  if (wasCurrent && s.phase !== 'auction') { s.phase = 'end'; nextTurn(s, theme); }
}

// Everything a player could still raise: cash + selling every building + mortgaging every free property.
export function liquidationValue(s, theme, pid) {
  const p = player(s, pid);
  let v = p.cash;
  theme.squares.forEach((sq, i) => {
    const pr = s.props[i];
    if (!pr || pr.owner !== pid) return;
    if (pr.houses) v += Math.floor((sq.house * pr.houses) / 2);
    if (!pr.mortgaged) v += mortgageValue(sq);
  });
  return v;
}

// Can this player build one more level on idx? Returns an error string or null.
export function buildProblem(s, theme, pid, idx) {
  const sq = theme.squares[idx];
  const pr = s.props[idx];
  if (!sq || sq.type !== 'property') return 'Only company squares can have buildings.';
  if (pr.owner !== pid) return 'You do not own this.';
  if (!ownsSet(s, theme, pid, sq.group)) {
    const need = setNeed(theme, sq.group);
    return need < groupSquares(theme, sq.group).length
      ? `You need ${need} ${theme.groups[sq.group].name} companies to build here.`
      : 'You need the whole colour set first.';
  }
  const set = ownedInGroup(s, theme, pid, sq.group); // build evenly across what YOU own of this colour
  if (set.some((i) => s.props[i].mortgaged)) return `Unmortgage your ${theme.groups[sq.group].name} companies first.`;
  if (pr.houses >= HOTEL) return 'This already has a hotel.';
  const min = Math.min(...set.map((i) => s.props[i].houses));
  if (pr.houses > min) return 'Build evenly: add to the emptier properties in this set first.';
  if (pr.houses === 4 && s.bank.hotels < 1) return `The bank has no HQs left (all ${BANK_HOTELS} are on the board). Wait until someone sells one.`;
  if (pr.houses < 4 && s.bank.houses < 1) return `The bank has no offices left (all ${BANK_HOUSES} are on the board). Wait until someone sells or upgrades to an HQ.`;
  if (player(s, pid).cash < sq.house) return 'Not enough cash.';
  return null;
}
export function sellProblem(s, theme, pid, idx) {
  const sq = theme.squares[idx];
  const pr = s.props[idx];
  if (!sq || sq.type !== 'property' || pr.owner !== pid) return 'You do not own this.';
  if (pr.houses === 0) return 'There is nothing built here.';
  const set = ownedInGroup(s, theme, pid, sq.group);
  const max = Math.max(...set.map((i) => s.props[i].houses));
  if (pr.houses < max) return 'Sell evenly: sell from the fuller properties in this set first.';
  return null;
}
export function mortgageProblem(s, theme, pid, idx) {
  const sq = theme.squares[idx];
  const pr = s.props[idx];
  if (!pr || pr.owner !== pid) return 'You do not own this.';
  if (pr.mortgaged) return 'Already mortgaged.';
  if (sq.type === 'property' && ownedInGroup(s, theme, pid, sq.group).some((i) => s.props[i].houses > 0)) return `Sell the buildings on your ${theme.groups[sq.group].name} companies first.`;
  return null;
}
export function unmortgageProblem(s, theme, pid, idx) {
  const sq = theme.squares[idx];
  const pr = s.props[idx];
  if (!pr || pr.owner !== pid) return 'You do not own this.';
  if (!pr.mortgaged) return 'It is not mortgaged.';
  if (player(s, pid).cash < unmortgageCost(sq)) return 'Not enough cash.';
  return null;
}

function sanitizeAssets(s, theme, pid, input) {
  const a = input && typeof input === 'object' ? input : {};
  const p = player(s, pid);
  const cash = Math.max(0, Math.floor(Number(a.cash) || 0));
  if (cash > p.cash) fail(`${p.name} does not have that much cash.`);
  const props = [...new Set((Array.isArray(a.props) ? a.props : []).map(Number))];
  for (const i of props) {
    const sq = theme.squares[i];
    if (!sq || !s.props[i] || s.props[i].owner !== pid) fail(`${p.name} does not own that.`);
    if (sq.type === 'property' && ownedInGroup(s, theme, pid, sq.group).some((j) => s.props[j].houses > 0)) fail(`Sell the buildings on ${p.name}'s ${theme.groups[sq.group].name} companies before trading one.`);
  }
  const cards = Math.max(0, Math.floor(Number(a.cards) || 0));
  if (cards > p.cards.length) fail(`${p.name} does not hold that many get-out cards.`);
  return { cash, props, cards };
}

export function tradeKey(t) {
  return `${[...(t.give.props || [])].sort((x, y) => x - y).join(',')}|${[...(t.get.props || [])].sort((x, y) => x - y).join(',')}`;
}

function blockedByDebt(s) { return s.debts.length > 0; }

// ---------- the one entry point ----------
export function act(state, pid, action, theme, rng = Math.random) {
  const s = structuredClone(state);
  s.fxList = [];
  try {
    apply(s, pid, action || {}, theme, rng);
    return { state: s };
  } catch (e) {
    if (e instanceof GameError) return { error: e.message };
    throw e;
  }
}

function apply(s, pid, a, theme, rng) {
  if (s.phase === 'over') fail('The game is over.');
  const system = pid === '__system__';
  const p = system ? null : player(s, pid);
  if (!system && !p) fail('You are not playing in this game.');
  if (p && p.bankrupt) fail('You are out of the game.');
  const me = current(s);
  const myTurn = p && me.id === p.id;
  const sqI = Number(a.square);

  switch (a.type) {
    case 'roll': {
      if (!myTurn) fail('It is not your turn.');
      if (blockedByDebt(s)) fail('Debts must be settled first.');
      if (s.phase !== 'roll') fail('You cannot roll right now.');
      const d = rollDice(rng);
      s.dice = d;
      s.rollNo = (s.rollNo || 0) + 1;
      const isDouble = d[0] === d[1];
      fx(s, { kind: 'dice', dice: d, pid: p.id });
      log(s, `${p.name} rolls ${d[0]} and ${d[1]}${isDouble ? ', a double' : ''}.`, 'roll');
      if (p.inJail) {
        if (isDouble) {
          p.inJail = false; p.jailTries = 0;
          log(s, `${p.name} rolls out of the ${theme.squares[10].name}.`, 'good');
          s.rollAgain = false;
          moveBy(s, theme, p, d[0] + d[1]);
          landOn(s, theme, p, d[0] + d[1], {}, rng);
          return;
        }
        p.jailTries += 1;
        if (p.jailTries >= 3) {
          log(s, `Third try failed. ${p.name} pays the ${fmt(theme, theme.jailFine)} ${feeName(theme)} and moves.`, 'bad');
          charge(s, theme, p.id, theme.jailFine, null, 'fine');
          p.inJail = false; p.jailTries = 0;
          s.rollAgain = false;
          moveBy(s, theme, p, d[0] + d[1]);
          landOn(s, theme, p, d[0] + d[1], {}, rng);
          return;
        }
        s.phase = 'end';
        return;
      }
      if (isDouble) {
        s.doubles += 1;
        if (s.doubles >= 3) {
          log(s, `Three doubles in a row. ${p.name} is sent to the ${theme.squares[10].name}.`, 'bad');
          sendToJail(s, theme, p);
          s.phase = 'end';
          return;
        }
        s.rollAgain = true;
      } else {
        s.rollAgain = false;
      }
      moveBy(s, theme, p, d[0] + d[1]);
      landOn(s, theme, p, d[0] + d[1], {}, rng);
      return;
    }
    case 'payFine': {
      if (!myTurn || s.phase !== 'roll' || !p.inJail) fail(`You can only pay the ${feeName(theme)} on your turn, before rolling, while in the ${theme.squares[10].name}.`);
      if (blockedByDebt(s)) fail('Debts must be settled first.');
      if (p.cash < theme.jailFine) fail(`Not enough cash for the ${feeName(theme)}.`);
      p.cash -= theme.jailFine;
      if (s.settings.jackpot) s.jackpot += theme.jailFine;
      p.inJail = false; p.jailTries = 0;
      fx(s, { kind: 'money', from: p.id, to: null, amount: theme.jailFine });
      log(s, `${p.name} pays the ${fmt(theme, theme.jailFine)} ${feeName(theme)} and leaves the ${theme.squares[10].name}.`);
      return;
    }
    case 'useCard': {
      if (!myTurn || s.phase !== 'roll' || !p.inJail) fail(`You can only use the card on your turn, before rolling, while in the ${theme.squares[10].name}.`);
      if (!p.cards.length) fail('You have no get-out card.');
      const deckId = p.cards.shift();
      s.decks[deckId].push(theme.cards[deckId].findIndex((c) => c.kind === 'jailFree'));
      p.inJail = false; p.jailTries = 0;
      log(s, `${p.name} uses a get-out card.`);
      return;
    }
    case 'buy': {
      if (!myTurn || s.phase !== 'buy') fail('Nothing to buy right now.');
      if (blockedByDebt(s)) fail('Debts must be settled first.');
      const idx = s.pendingBuy;
      const sq = theme.squares[idx];
      if (p.cash < sq.price) fail('Not enough cash. Raise money or let it go to auction.');
      p.cash -= sq.price;
      s.props[idx].owner = p.id;
      s.pendingBuy = null;
      fx(s, { kind: 'money', from: p.id, to: null, amount: sq.price });
      log(s, `${p.name} buys ${sq.name} for ${fmt(theme, sq.price)}.`, 'good');
      s.phase = 'landed';
      afterLanding(s);
      return;
    }
    case 'decline': {
      if (!myTurn || s.phase !== 'buy') fail('Nothing to decline right now.');
      if (blockedByDebt(s)) fail('Debts must be settled first.');
      const idx = s.pendingBuy;
      s.pendingBuy = null;
      const resume = s.rollAgain && !p.inJail ? 'roll' : 'end';
      if (s.settings.auctions) startAuction(s, theme, idx, resume);
      else { log(s, `${p.name} passes on ${theme.squares[idx].name}.`); s.phase = resume; }
      return;
    }
    case 'bid': {
      if (s.phase !== 'auction' || !s.auction) fail('No auction is running.');
      if (!s.auction.active.includes(p.id)) fail('You have left this auction.');
      const amt = Math.floor(Number(a.amount));
      if (!Number.isFinite(amt) || amt <= s.auction.high) fail(`Bid more than ${fmt(theme, s.auction.high)}.`);
      if (amt > p.cash) fail('You cannot bid more cash than you have.');
      s.auction.high = amt;
      s.auction.bidder = p.id;
      s.auction.bidSeq = (s.auction.bidSeq || 0) + 1;
      log(s, `${p.name} bids ${fmt(theme, amt)}.`, 'bid');
      return;
    }
    case 'auctionPass': {
      if (s.phase !== 'auction' || !s.auction) fail('No auction is running.');
      if (!s.auction.active.includes(p.id)) fail('You have already left.');
      if (s.auction.bidder === p.id) fail('You are the top bidder.');
      s.auction.active = s.auction.active.filter((x) => x !== p.id);
      log(s, `${p.name} drops out of the auction.`);
      const a2 = s.auction;
      if (a2.active.length === 0 || (a2.active.length === 1 && a2.bidder === a2.active[0])) finishAuction(s, theme);
      return;
    }
    case 'auctionClose': {
      if (!system) fail('Only the room clock closes auctions.');
      if (s.phase !== 'auction') fail('No auction is running.');
      finishAuction(s, theme);
      return;
    }
    case 'endTurn': {
      if (!myTurn) fail('It is not your turn.');
      if (blockedByDebt(s)) fail('Debts must be settled first.');
      if (s.phase !== 'end') fail(s.phase === 'roll' ? 'Roll first.' : 'Finish this step first.');
      nextTurn(s, theme);
      return;
    }
    case 'endEarly': {
      if (!system) fail('Only the host can end the game early.');
      const ranked = activePlayers(s).map((x) => ({ id: x.id, w: netWorth(s, theme, x.id), seat: x.seat ?? 0 })).sort((x, y) => y.w - x.w || x.seat - y.seat);
      s.phase = 'over';
      s.winner = ranked[0].id;
      s.auction = null; s.auctionQueue = []; s.debts = []; s.trades = [];
      s.endedEarly = true;
      s.endedBy = a.reason === 'vote' ? 'vote' : 'host';
      fx(s, { kind: 'win', pid: ranked[0].id });
      const why = s.endedBy === 'vote' ? 'Everyone agreed to end the game.' : 'The host ended the game.';
      log(s, `${why} ${player(s, ranked[0].id).name} wins with a net worth of ${fmt(theme, ranked[0].w)}.`, 'good');
      return;
    }
    case 'timeout': {
      if (!system) fail('Only the room clock can time out a turn.');
      if (s.debts.length) return; // never auto-bankrupt anyone
      const cur = current(s);
      if (s.phase === 'roll') apply(s, cur.id, { type: 'roll' }, theme, rng);
      else if (s.phase === 'buy') apply(s, cur.id, { type: 'decline' }, theme, rng);
      else if (s.phase === 'end') apply(s, cur.id, { type: 'endTurn' }, theme, rng);
      return;
    }
    case 'build': {
      if (s.phase === 'auction') fail('Wait for the auction to finish.');
      const why = buildProblem(s, theme, p.id, sqI);
      if (why) fail(why);
      const pr = s.props[sqI];
      const sq = theme.squares[sqI];
      if (pr.houses === 4) { s.bank.houses += 4; s.bank.hotels -= 1; } else s.bank.houses -= 1;
      pr.houses += 1;
      p.cash -= sq.house;
      fx(s, { kind: 'build', square: sqI, pid: p.id });
      log(s, `${p.name} builds ${pr.houses === HOTEL ? 'a hotel' : 'a house'} on ${sq.name}.`, 'good');
      return;
    }
    case 'sell': {
      if (s.phase === 'auction') fail('Wait for the auction to finish.');
      const why = sellProblem(s, theme, p.id, sqI);
      if (why) fail(why);
      const pr = s.props[sqI];
      const sq = theme.squares[sqI];
      let levels = 1;
      if (pr.houses === HOTEL) {
        // A hotel turns back into 4 houses; if the bank has fewer, it gives back what it has and
        // buys the rest at half price too (so nobody is stuck holding a hotel they cannot sell).
        const back = Math.min(4, s.bank.houses);
        s.bank.hotels += 1;
        s.bank.houses -= back;
        levels = 5 - back;
        pr.houses = back;
      } else {
        s.bank.houses += 1;
        pr.houses -= 1;
      }
      const got = Math.floor((sq.house * levels) / 2);
      p.cash += got;
      log(s, `${p.name} sells ${levels > 1 ? `a hotel (${levels} levels)` : 'a building'} on ${sq.name} for ${fmt(theme, got)}.`);
      return;
    }
    case 'mortgage': {
      if (s.phase === 'auction') fail('Wait for the auction to finish.');
      const why = mortgageProblem(s, theme, p.id, sqI);
      if (why) fail(why);
      const sq = theme.squares[sqI];
      s.props[sqI].mortgaged = true;
      p.cash += mortgageValue(sq);
      log(s, `${p.name} mortgages ${sq.name} for ${fmt(theme, mortgageValue(sq))}.`);
      return;
    }
    case 'unmortgage': {
      if (s.phase === 'auction') fail('Wait for the auction to finish.');
      const why = unmortgageProblem(s, theme, p.id, sqI);
      if (why) fail(why);
      const sq = theme.squares[sqI];
      s.props[sqI].mortgaged = false;
      p.cash -= unmortgageCost(sq);
      log(s, `${p.name} pays ${fmt(theme, unmortgageCost(sq))} to lift the mortgage on ${sq.name}.`);
      return;
    }
    case 'payDebt': {
      const d = s.debts[0];
      if (!d || d.from !== p.id) fail('You have no debt to pay right now.');
      if (p.cash < d.amount) fail(`You need ${fmt(theme, d.amount - p.cash)} more. Sell buildings or mortgage.`);
      p.cash -= d.amount;
      if (d.to) player(s, d.to).cash += d.amount;
      else if (s.settings.jackpot) s.jackpot += d.amount;
      s.debts.shift();
      fx(s, { kind: 'money', from: p.id, to: d.to, amount: d.amount });
      log(s, `${p.name} pays ${fmt(theme, d.amount)}${d.to ? ` to ${player(s, d.to).name}` : ''}.`);
      return;
    }
    case 'bankrupt': {
      const d = s.debts.find((x) => x.from === p.id);
      if (!d) fail('You can only declare bankruptcy when you owe more than you can pay.');
      // F8: no bankruptcy while selling and mortgaging could still cover what you owe.
      const owed = s.debts.filter((x) => x.from === p.id).reduce((n, x) => n + x.amount, 0);
      const canRaise = liquidationValue(s, theme, p.id);
      if (canRaise >= owed) fail(`You can still raise ${fmt(theme, canRaise)} by selling buildings and mortgaging, which covers the ${fmt(theme, owed)} you owe. Raise it, then pay.`);
      goBankrupt(s, theme, p.id);
      return;
    }
    case 'resign': {
      // Any player, any time. Owing a player: they take everything (as a bankruptcy to them); else the bank does.
      log(s, `${p.name} resigned.`, 'bad');
      goBankrupt(s, theme, p.id);
      return;
    }
    case 'forfeit': {
      // The host removes an absent player: everything goes back to the bank.
      if (!system) fail('Only the host can remove a player.');
      const q = player(s, a.pid);
      if (!q || q.bankrupt) fail('That player is not in the game.');
      s.debts = s.debts.filter((x) => x.from !== q.id);
      s.debts.unshift({ from: q.id, to: null, amount: 0, reason: 'forfeit' });
      log(s, `${q.name} leaves the game.`, 'bad');
      goBankrupt(s, theme, q.id);
      return;
    }
    case 'proposeTrade': {
      if (s.phase === 'auction') fail('Wait for the auction to finish.');
      const other = player(s, a.to);
      if (!other || other.bankrupt || other.id === p.id) fail('Pick another player still in the game.');
      if (s.trades.length >= 8) fail('Too many open offers. Wait for some to be answered.');
      if (s.trades.some((t) => t.from === p.id)) fail('You already have an open offer. Cancel it first.');
      const give = sanitizeAssets(s, theme, p.id, a.give);
      const get = sanitizeAssets(s, theme, other.id, a.get);
      if (!give.cash && !give.props.length && !give.cards && !get.cash && !get.props.length && !get.cards) fail('The offer is empty.');
      s.tradeSeq = (s.tradeSeq || 0) + 1;
      s.trades.push({ id: s.tradeSeq, from: p.id, to: other.id, give, get });
      log(s, `${p.name} sends ${other.name} a trade offer.`, 'trade');
      return;
    }
    case 'cancelTrade':
    case 'declineTrade':
    case 'acceptTrade': {
      const t = s.trades.find((x) => x.id === Number(a.id));
      if (!t) fail('That offer is no longer open.');
      if (a.type === 'cancelTrade' && t.from !== p.id) fail('Only the sender can cancel.');
      if (a.type !== 'cancelTrade' && t.to !== p.id) fail('This offer is not for you.');
      if (a.type !== 'acceptTrade') {
        s.trades = s.trades.filter((x) => x.id !== t.id);
        if (a.type === 'declineTrade') {
          s.declined = (s.declined || []).concat({ from: t.from, to: t.to, key: tradeKey(t), turnNo: s.turnNo || 0 }).slice(-30);
        }
        log(s, `${player(s, t.to).name} ${a.type === 'cancelTrade' ? 'sees the offer withdrawn' : 'declines the offer'}.`, 'trade');
        return;
      }
      if (s.phase === 'auction') fail('Wait for the auction to finish.');
      // Re-check everything at acceptance time: assets may have changed.
      const give = sanitizeAssets(s, theme, t.from, t.give);
      const get = sanitizeAssets(s, theme, t.to, t.get);
      const A = player(s, t.from);
      const B = player(s, t.to);
      const fee = (props) => props.reduce((n, i) => n + (s.props[i].mortgaged ? mortgageInterest(theme.squares[i]) : 0), 0);
      const feeA = fee(get.props);
      const feeB = fee(give.props);
      if (A.cash - give.cash + get.cash < feeA) fail(`${A.name} cannot cover the 10% interest on mortgaged properties.`);
      if (B.cash - get.cash + give.cash < feeB) fail(`${B.name} cannot cover the 10% interest on mortgaged properties.`);
      A.cash += get.cash - give.cash - feeA;
      B.cash += give.cash - get.cash - feeB;
      for (const i of give.props) s.props[i].owner = B.id;
      for (const i of get.props) s.props[i].owner = A.id;
      for (let k = 0; k < give.cards; k++) B.cards.push(A.cards.shift());
      for (let k = 0; k < get.cards; k++) A.cards.push(B.cards.shift());
      s.trades = s.trades.filter((x) => x.id !== t.id);
      // Offers that relied on assets that just moved are dropped.
      s.trades = s.trades.filter((x) => {
        try { sanitizeAssets(s, theme, x.from, x.give); sanitizeAssets(s, theme, x.to, x.get); return true; } catch { return false; }
      });
      fx(s, { kind: 'trade', a: A.id, b: B.id });
      log(s, `${B.name} accepts ${A.name}'s trade.`, 'trade');
      return;
    }
    default:
      fail('Unknown action.');
  }
}

// What the current player can do now (for the UI). The server still checks every action.
export function whoMustAct(s) {
  if (s.phase === 'over') return null;
  if (s.debts.length) return s.debts[0].from;
  if (s.phase === 'auction') return null;
  return current(s).id;
}
