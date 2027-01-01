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
  // v0.4.2 house rules, all ON by default (and ON for games restored from an older snapshot: see migrateGame)
  dividendDay: true, // passing or landing on Launch Day: 2% of each unmortgaged company's price
  doubleSalary: true, // landing exactly on Launch Day by a dice roll pays double salary
  bugBounty: true, // rolling 1+1: every other player pays you 500
  unicorn: true, // rolling 6+6: collect 1,500 from the bank
  takeover: true, // hostile takeover at 1.5x price (2+ of the colour, no offices on it, not mortgaged)
  marketMood: true, // every 5 full rounds: a random mood for the next round
  vcLoan: true, // take 5,000 from the bank, pay back 6,000 as 1,500 per Launch Day (v0.4.3), or early at any time
  ipo: false, // v0.4.4 (the founder via Ted): OFF and hidden; first to own 3 of a colour: 1,000 from every other player, once per colour
  // v0.4.3 fair play (catch-up rules): CCI, underdog salary and wealth tax ON by default (and for restored games),
  // rent cap and boycott OFF. See FAIR_RULES.
  cci: true, // a single rent above 5,000: 20% of it goes into the café pot (the bank if the pot is off)
  underdog: true, // the poorest player still in gets 1.5x salary
  wealthTax: true, // the richest player still in pays 5% of their net worth at Launch Day
  rentCap: false, // no single rent above 8,000
  boycott: false, // two players boycotting one company: no rent there for one full round
  keepMortgages: true, // a bankruptcy hand-over charges nothing for mortgaged companies (off = classic 10% at once)
  // v0.4.4 room switches (not house rules; OFF by default and for restored games)
  autoRaise: false, // when the debt clock ends the server sells/mortgages for a HUMAN debtor; off = it only reminds
  testMode: false, // the host may pick the next dice roll (announced to everyone); the game is not recorded
};

// The v0.4.2 house rules, for lobbies and the rules page: key, short title, one line.
export const HOUSE_RULES = [
  { key: 'dividendDay', title: 'Dividend Day', text: 'Passing or landing on Launch Day: each company you own (not mortgaged) pays you 2% of its price.' },
  { key: 'doubleSalary', title: 'Exact landing', text: 'Land exactly on Launch Day with your roll: double salary.' },
  { key: 'bugBounty', title: 'Bug bounty', text: 'Roll 1 and 1: every other player pays you 500.' },
  { key: 'unicorn', title: 'Unicorn moment', text: 'Roll 6 and 6: collect 1,500 from the bank.' },
  { key: 'takeover', title: 'Hostile takeover', text: 'Own 2+ of a colour and land on another player\'s company of it (no offices, not mortgaged): buy it at 1.5x its price. They cannot refuse. One per turn.' },
  { key: 'marketMood', title: 'Market mood', text: 'Every 5 full rounds the next round gets a mood: Bull run (rents x2), Bear market (rents x0.5) or Funding winter (no salary).' },
  { key: 'vcLoan', title: 'VC loan', text: 'Borrow 5,000, 10,000 or 15,000 from the bank and pay back 120% of it. Each time you pass or land on Launch Day at least 25% of the total is due; repay more any time with no penalty. Borrow again whenever your open loans stay at or under 15,000.' },
];
export const RULE_KEYS = HOUSE_RULES.map((r) => r.key);
// v0.4.4 (the founder via Ted, 1 Jan): the IPO rule felt unfair. Its code path stays, but it is OFF for new rooms and
// forced OFF for restored games, and it is not listed in the lobby or the rules sheet.
export const HIDDEN_RULES = [
  { key: 'ipo', title: 'IPO', text: 'First to own 3 companies of one colour: every other player pays you 1,000. Once per colour per game.' },
];
// v0.4.4 room switches shown in the lobby (room level, not house rules)
export const ROOM_SWITCHES = [
  { key: 'autoRaise', title: 'Auto-raise money when the debt clock ends', text: 'Off: when a player\'s debt clock runs out, the game only reminds them. On: the game sells offices and mortgages companies for them, then pays or declares bankruptcy. Computers always settle their own debts.' },
  { key: 'testMode', title: 'Test mode', text: 'The host picks the next dice roll. Every picked roll is announced to everyone, the board shows TEST, and the game is not recorded in history or the leaderboard.' },
];
// v0.4.3 "Fair play" rules (catch-up rules, the founder's 1 Jan list): key, title, one line, default.
export const CCI_OVER = 5000;
export const CCI_PCT = 20;
export const UNDERDOG_MULT = 1.5;
export const WEALTH_TAX_PCT = 5;
export const RENT_CAP = 8000;
export const BOYCOTT_NEED = 2;
export const FAIR_RULES = [
  { key: 'cci', on: true, title: 'CCI fair-rent rule', text: 'One rent payment above 5,000: 20% of it goes into the Coworking Café pot (the bank if the pot is off); the owner gets the rest.' },
  { key: 'underdog', on: true, title: 'Underdog salary', text: 'The poorest player (lowest net worth; everyone tied for last) gets 1.5x salary at Launch Day.' },
  { key: 'wealthTax', on: true, title: 'Wealth tax', text: 'The richest player (highest net worth) pays 5% of their net worth, to the nearest 10, each time they pass or land on Launch Day: into the café pot if it is on, else the bank.' },
  { key: 'rentCap', on: false, title: 'Rent cap', text: 'No single rent is more than 8,000.' },
  { key: 'boycott', on: false, title: 'Boycott', text: 'Once per game you may join a boycott of one company owned by someone else. When 2 players boycott the same company, it earns no rent for one full round.' },
  { key: 'keepMortgages', on: true, title: 'Keep inherited mortgages', text: 'When a player goes bankrupt to you, you pay nothing at once for their mortgaged companies: lift each now or any time later (mortgage value + 10%). Off: the classic rule, 10% interest on each at once.' },
];
export const FAIR_KEYS = FAIR_RULES.map((r) => r.key);
export const ALL_RULE_KEYS = [...RULE_KEYS, 'ipo', ...FAIR_KEYS];
const RULE_DEFAULT = Object.fromEntries([...RULE_KEYS.map((k) => [k, true]), ['ipo', false], ...FAIR_RULES.map((r) => [r.key, r.on])]);
export const BOUNTY = 500;
export const UNICORN = 1500;
export const LOAN = 5000;
export const LOAN_REPAY = 6000;
export const LOAN_INSTALMENT = 1500; // v0.4.3: the minimum per Launch Day for the 5,000 loan (25% of 6,000)
// v0.4.3 VC loan (the founder's final shape): borrow 5,000 / 10,000 / 15,000, pay back 120%; at least 25% of the total
// is due at each Launch Day; repay more any time; borrow again while the open principal stays at or under 15,000.
export const LOAN_OPTIONS = [5000, 10000, 15000];
export const LOAN_MAX = 15000;
export const LOAN_PCT = 120;
export const LOAN_MIN_PCT = 25;
export const loanRepayOf = (amount) => Math.round((amount * LOAN_PCT) / 100);
export const loanMinOf = (repay) => Math.ceil((repay * LOAN_MIN_PCT) / 100 / 10) * 10;
export const loanLeft = (p) => (p && p.loan ? (Number.isFinite(p.loan.left) ? p.loan.left : p.loan.repay || LOAN_REPAY) : 0);
// The open principal: what is left to pay back, without the 20% on top (to the nearest 10).
export const loanPrincipal = (p) => Math.round(((loanLeft(p) * 100) / LOAN_PCT) / 10) * 10;
// Can pid borrow `amount` now? Returns an error string or null.
export function loanProblem(s, pid, amount) {
  const p = player(s, pid);
  if (!ruleOn(s, 'vcLoan')) return 'VC loans are off in this game.';
  if (!p || p.bankrupt) return 'You are not in the game.';
  if (!LOAN_OPTIONS.includes(amount)) return `Pick ${LOAN_OPTIONS.map((x) => x.toLocaleString('en-IN')).join(', ')}.`;
  const open = loanPrincipal(p);
  if (open + amount > LOAN_MAX) return `Your open VC loans would be ${(open + amount).toLocaleString('en-IN')}: at most ${LOAN_MAX.toLocaleString('en-IN')} at a time. Repay some first.`;
  return null;
}
export const IPO_PAY = 1000;
export const TAKEOVER_MULT = 1.5;
export const MOOD_EVERY = 5;
export const MOODS = {
  bull: { kind: 'bull', title: 'Bull run', text: 'Every rent is doubled this round.' },
  bear: { kind: 'bear', title: 'Bear market', text: 'Every rent is halved this round.' },
  winter: { kind: 'winter', title: 'Funding winter', text: 'No salary at Launch Day this round.' },
};
// A house rule is on unless the room switched it off. A missing key (an older snapshot) means the rule's default:
// ON for the 7 listed startup rules and CCI / underdog / wealth tax, OFF for IPO (v0.4.4), rent cap and boycott.
export const ruleOn = (s, key) => {
  const v = s && s.settings ? s.settings[key] : undefined;
  return v === undefined ? RULE_DEFAULT[key] !== false : v !== false;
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
  if (input.autoRaise !== undefined) s.autoRaise = !!input.autoRaise;
  if (input.testMode !== undefined) s.testMode = !!input.testMode;
  for (const k of ALL_RULE_KEYS) if (input[k] !== undefined) s[k] = !!input[k];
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
      loan: null, // VC loan: { amount, repay, turnNo }
      boycott: null, // v0.4.3: the company this player joined a boycott of (once per game)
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
    round: 1, // full rounds (market mood every MOOD_EVERY)
    mood: null, // { kind, title, text, round }
    ipo: {}, // colour -> the player who floated it first
    takeover: null, // an open hostile-takeover offer: { pid, square, price, turnNo }
    takeoverTurn: -1, // the turnNo of the last takeover (one per turn)
    tableRoll: null, // the last Pivot / Funding Round roll: { deck, pid, total, dice, title, text, seq }
    boycotts: {}, // v0.4.3: square -> { by: [pid], until: turnNo | null } (until set = no rent through that turn)
    cci: null, // v0.4.3: the last CCI cut: { seq, turnNo, pid, owner, square, rent, cut, toPot }
    handover: null, // v0.4.3: the last bankruptcy to a player: see goBankrupt
    testPick: null, // v0.4.4 test mode: the host's pick for the next roll { dice: [a, b] }
    pickedRoll: null, // v0.4.4 test mode: { rollNo, dice } of the last roll the host picked
  };
  rollForOrder(s, rng);
  return s;
}

// A saved game from v0.4.0 / v0.4.1 (same board, theme version 4) goes on under v0.4.2: new settings default ON,
// new per-player and per-game fields are filled in, and colours somebody already holds 3 of count as floated
// (no IPO money for a set made before the rule existed). Safe to run on any game, any number of times.
export function migrateGame(state, theme) {
  const s = state;
  if (!s || typeof s !== 'object') return s;
  s.settings = s.settings && typeof s.settings === 'object' ? s.settings : {};
  for (const k of ALL_RULE_KEYS) if (s.settings[k] === undefined) s.settings[k] = RULE_DEFAULT[k];
  s.settings.ipo = false; // v0.4.4: IPO is off for every game, restored ones included
  if (s.settings.autoRaise === undefined) s.settings.autoRaise = false; // v0.4.4: a restored game never auto-sells
  if (s.settings.testMode === undefined) s.settings.testMode = false;
  if (s.testPick === undefined) s.testPick = null;
  for (const p of s.players || []) {
    if (p.loan === undefined) p.loan = null;
    if (p.boycott === undefined) p.boycott = null;
    // v0.4.3: an open v0.4.2 loan (6,000 due at once) becomes instalments: nothing of it was paid yet, so 6,000 is left
    if (p.loan && typeof p.loan === 'object') {
      if (!Number.isFinite(p.loan.left)) p.loan.left = p.loan.repay || LOAN_REPAY;
      if (!Number.isFinite(p.loan.instalment)) p.loan.instalment = loanMinOf(p.loan.repay || LOAN_REPAY);
    }
    if (!Array.isArray(p.cards)) p.cards = [];
  }
  if (!Number.isFinite(s.round)) {
    const alive = (s.players || []).filter((p) => !p.bankrupt).length || 1;
    s.round = 1 + Math.floor((s.turnNo || 0) / alive);
  }
  if (s.mood === undefined) s.mood = null;
  if (s.takeover === undefined) s.takeover = null;
  if (!Number.isFinite(s.takeoverTurn)) s.takeoverTurn = -1;
  if (s.tableRoll === undefined) s.tableRoll = null;
  if (!s.boycotts || typeof s.boycotts !== 'object') s.boycotts = {};
  if (s.cci === undefined) s.cci = null;
  if (s.handover === undefined) s.handover = null;
  if (!s.decks || typeof s.decks !== 'object') s.decks = {};
  for (const d of ['pivot', 'funding']) if (!Array.isArray(s.decks[d])) s.decks[d] = (theme.cards?.[d] || []).map((_, i) => i);
  if (!s.ipo || typeof s.ipo !== 'object') {
    s.ipo = {};
    if (s.props) {
      for (const g of Object.keys(theme.groups || {})) {
        const sqs = groupSquares(theme, g);
        if (!sqs.length || theme.squares[sqs[0]].type !== 'property') continue;
        const holder = (s.players || []).find((p) => !p.bankrupt && sqs.filter((i) => s.props[i] && s.props[i].owner === p.id).length >= ipoNeed(theme, g));
        if (holder) s.ipo[g] = holder.id;
      }
    }
  }
  return s;
}
const ipoNeed = (theme, g) => Math.min(3, groupSquares(theme, g).length);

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
  return capRent(s, moodRent(s, baseRentFor(s, theme, idx, diceTotal, opts)));
}
// v0.4.3 rent cap (off by default): no single rent above RENT_CAP.
export function capRent(s, rent) {
  return ruleOn(s, 'rentCap') && rent > RENT_CAP ? RENT_CAP : rent;
}
// v0.4.3 boycott: is this square boycotted now (no rent)?
export function boycotted(s, idx) {
  const b = ruleOn(s, 'boycott') && s.boycotts ? s.boycotts[idx] : null;
  return !!(b && b.until != null && (s.turnNo || 0) <= b.until);
}
// v0.4.3: the poorest and richest players still in, by net worth (ties: all tied). Nobody, when everyone is tied.
export function wealthRanks(s, theme) {
  const alive = s.players.filter((p) => !p.bankrupt);
  const w = new Map(alive.map((p) => [p.id, netWorth(s, theme, p.id)]));
  const vals = [...w.values()];
  const lo = Math.min(...vals); const hi = Math.max(...vals);
  if (alive.length < 2 || lo === hi) return { poorest: [], richest: [], worth: w };
  return { poorest: alive.filter((p) => w.get(p.id) === lo).map((p) => p.id), richest: alive.filter((p) => w.get(p.id) === hi).map((p) => p.id), worth: w };
}
// v0.4.3: can pid join a boycott of idx now? Returns an error string or null.
export function boycottProblem(s, theme, pid, idx) {
  const p = player(s, pid);
  const sq = theme.squares[idx];
  const pr = s.props[idx];
  if (!ruleOn(s, 'boycott')) return 'Boycotts are off in this game.';
  if (s.phase === 'auction') return 'Wait for the auction to finish.';
  if (!p || p.bankrupt) return 'You are not in the game.';
  if (p.boycott != null) return `You have already joined a boycott this game (of ${theme.squares[p.boycott]?.name || 'a company'}). One per player.`;
  if (!sq || sq.type !== 'property' || !pr) return 'Only companies can be boycotted.';
  if (!pr.owner) return 'Nobody owns this company yet.';
  if (pr.owner === pid) return 'You cannot boycott your own company.';
  const b = s.boycotts && s.boycotts[idx];
  if (b && b.until != null) return `${sq.name} is already boycotted this round.`;
  return null;
}
export const wealthTaxOf = (worth) => (worth > 0 ? Math.round((worth * WEALTH_TAX_PCT) / 100 / 10) * 10 : 0);
export const cciCut = (rent) => Math.round((rent * CCI_PCT) / 100 / 10) * 10;
// Market mood on rent: Bull run doubles, Bear market halves (to the nearest 10, at least 10).
export function moodRent(s, rent) {
  if (!rent || !s.mood || !ruleOn(s, 'marketMood')) return rent;
  if (s.mood.kind === 'bull') return rent * 2;
  if (s.mood.kind === 'bear') return Math.max(10, Math.round(rent / 20) * 10);
  return rent;
}
function baseRentFor(s, theme, idx, diceTotal, opts = {}) {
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
  let w = p.cash - loanLeft(p); // what is left of a VC loan counts against you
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
    else if (s.settings.jackpot && !NO_POT.has(reason)) s.jackpot += amount;
    fx(s, { kind: 'money', from: pid, to, amount });
  } else {
    s.debts.push({ from: pid, to, amount, reason });
    log(s, `${p.name} owes ${fmt(theme, amount)}${to ? ` to ${player(s, to).name}` : ''} and must raise money.`, 'warn');
  }
}
// Money paid to the bank for these never goes into the café pot.
const NO_POT = new Set(['build', 'loan']);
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
  const wrapped = i <= s.turn; // back to the first seat still in: a full round is over
  s.turn = i;
  s.turnNo = (s.turnNo || 0) + 1;
  s.phase = 'roll';
  s.doubles = 0;
  s.rollAgain = false;
  s.pendingBuy = null;
  s.takeover = null;
  if (wrapped) newRound(s, theme);
  endBoycotts(s, theme);
  log(s, `${s.players[i].name}'s turn.`, 'turn');
}

// v0.4.3: a boycott lasts one full round (through turn `until`), then the company earns rent again.
function endBoycotts(s, theme) {
  for (const [k, b] of Object.entries(s.boycotts || {})) {
    if (b.until == null || (s.turnNo || 0) <= b.until) continue;
    delete s.boycotts[k];
    log(s, `The boycott of ${theme.squares[k].name} is over: it earns rent again.`, 'info');
  }
}

// A new round: the last round's mood ends; after every MOOD_EVERY full rounds the new round gets a random mood.
function newRound(s, theme) {
  s.round = (Number.isFinite(s.round) ? s.round : 1) + 1;
  if (s.mood && s.mood.round < s.round) {
    log(s, `${s.mood.title} is over. The market is back to normal.`, 'mood');
    s.mood = null;
  }
  if (ruleOn(s, 'marketMood') && (s.round - 1) % MOOD_EVERY === 0) {
    const kinds = Object.keys(MOODS);
    const m = MOODS[kinds[Math.min(kinds.length - 1, Math.floor(RNG() * kinds.length))]];
    s.mood = { ...m, round: s.round };
    fx(s, { kind: 'mood', mood: m.kind, title: m.title, text: m.text });
    log(s, `Market mood for round ${s.round}: ${m.title}. ${m.text}`, 'mood');
  }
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
function moveBy(s, theme, p, steps, opts = {}) {
  const from = p.pos;
  const to = (((from + steps) % 40) + 40) % 40;
  p.pos = to;
  fx(s, { kind: 'move', pid: p.id, from, to, steps });
  if (steps > 0 && from + steps >= 40) launchDay(s, theme, p, to === 0 && !!opts.dice);
}

// Passing or landing on Launch Day: salary (double for an exact landing by the dice; none in a Funding winter),
// then Dividend Day, then the VC loan is paid back.
function launchDay(s, theme, p, exact) {
  const start = theme.squares[0].name;
  // v0.4.3 fair play: who is poorest / richest is decided as you arrive, before any money moves
  const ranks = ruleOn(s, 'underdog') || ruleOn(s, 'wealthTax') ? wealthRanks(s, theme) : null;
  const underdog = !!ranks && ruleOn(s, 'underdog') && ranks.poorest.includes(p.id);
  const bonus = underdog ? Math.round((theme.salary * (UNDERDOG_MULT - 1)) / 10) * 10 : 0;
  const under = bonus ? ` Underdog salary (lowest net worth): +${fmt(theme, bonus)}, 1.5x.` : '';
  if (s.mood && s.mood.kind === 'winter' && ruleOn(s, 'marketMood')) {
    log(s, `Funding winter: no salary for ${p.name} at ${start}.`, 'bad');
  } else if (exact && ruleOn(s, 'doubleSalary')) {
    pay(s, p.id, theme.salary * 2 + bonus);
    log(s, `${p.name} lands exactly on ${start}: double salary, ${fmt(theme, theme.salary * 2)}.${under}`, 'good');
  } else {
    pay(s, p.id, theme.salary + bonus);
    log(s, `${p.name} passes ${start} and collects ${fmt(theme, theme.salary + bonus)}.${under}`, 'good');
  }
  if (ruleOn(s, 'dividendDay')) {
    let total = 0; let n = 0;
    theme.squares.forEach((sq, i) => {
      const pr = s.props[i];
      if (sq.type !== 'property' || !pr || pr.owner !== p.id || pr.mortgaged) return;
      total += Math.round((sq.price * 2) / 100 / 10) * 10; n += 1;
    });
    if (total > 0) {
      pay(s, p.id, total);
      log(s, `Dividend Day: ${p.name} collects ${fmt(theme, total)} from ${n} ${n === 1 ? 'company' : 'companies'}.`, 'good');
    }
  }
  if (ranks && ruleOn(s, 'wealthTax') && ranks.richest.includes(p.id)) {
    const worth = ranks.worth.get(p.id);
    const tax = wealthTaxOf(worth);
    if (tax > 0) {
      log(s, `Wealth tax: ${p.name} is the richest player (net worth ${fmt(theme, worth)}) and pays ${WEALTH_TAX_PCT}%, ${fmt(theme, tax)}, ${s.settings.jackpot ? 'into the café pot' : 'to the bank'}.`, 'bad');
      charge(s, theme, p.id, tax, null, 'wealthTax');
    }
  }
  if (p.loan) {
    // v0.4.3: the minimum instalment per Launch Day (25% of the total to repay, or what is left)
    const left = loanLeft(p);
    const due = Math.min(left, p.loan.instalment || LOAN_INSTALMENT);
    const rest = left - due;
    if (rest > 0) p.loan.left = rest; else p.loan = null;
    log(s, `${p.name} pays a VC loan instalment: ${fmt(theme, due)}${rest > 0 ? ` (${fmt(theme, rest)} left)` : '. The loan is paid off'}.`, 'bad');
    if (due > 0) charge(s, theme, p.id, due, null, 'loan');
  }
}
function moveTo(s, theme, p, to) {
  const steps = (to - p.pos + 40) % 40;
  moveBy(s, theme, p, steps === 0 ? 40 : steps);
}

// IPO: the first player to hold 3 companies of a colour gets IPO_PAY from every other player, once per colour.
function checkIpo(s, theme) {
  if (!ruleOn(s, 'ipo') || s.phase === 'over') return;
  s.ipo = s.ipo || {};
  for (const g of Object.keys(theme.groups)) {
    if (s.ipo[g]) continue;
    const sqs = groupSquares(theme, g);
    if (!sqs.length || theme.squares[sqs[0]].type !== 'property') continue;
    const who = activePlayers(s).find((p) => sqs.filter((i) => s.props[i].owner === p.id).length >= ipoNeed(theme, g));
    if (!who) continue;
    s.ipo[g] = who.id;
    fx(s, { kind: 'ipo', pid: who.id, group: g });
    log(s, `IPO! ${who.name} is the first to own ${ipoNeed(theme, g)} ${theme.groups[g].name} companies: every other player pays ${fmt(theme, IPO_PAY)}.`, 'good');
    for (const o of activePlayers(s)) if (o.id !== who.id) charge(s, theme, o.id, IPO_PAY, who.id, 'ipo');
  }
}

// Can pid take over idx now? Returns an error string or null.
export function takeoverProblem(s, theme, pid, idx) {
  const sq = theme.squares[idx];
  const pr = s.props[idx];
  if (!ruleOn(s, 'takeover')) return 'Hostile takeovers are off in this game.';
  if (!sq || sq.type !== 'property' || !pr) return 'Only companies can be taken over.';
  if (!pr.owner || pr.owner === pid) return 'Another player must own it.';
  if (pr.mortgaged) return 'A mortgaged company cannot be taken over.';
  if (pr.houses > 0) return 'A company with offices cannot be taken over.';
  if (ownedInGroup(s, theme, pid, sq.group).length < 2) return `You need 2 ${theme.groups[sq.group].name} companies first.`;
  if (s.takeoverTurn === s.turnNo) return 'One takeover per turn.';
  return null;
}
export const takeoverPrice = (sq) => Math.round((sq.price * TAKEOVER_MULT) / 10) * 10;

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
    checkIpo(s, theme);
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
      const owner = player(s, pr.owner);
      if (boycotted(s, idx)) {
        log(s, `${sq.name} is boycotted this round, so ${p.name} pays no rent to ${owner.name}.`, 'info');
      } else {
        const full = moodRent(s, baseRentFor(s, theme, idx, total, opts));
        const rent = capRent(s, full);
        const moodNote = s.mood && ruleOn(s, 'marketMood') && s.mood.kind !== 'winter' ? ` (${s.mood.title})` : '';
        const capNote = rent < full ? ` (rent cap: ${fmt(theme, full)} capped at ${fmt(theme, RENT_CAP)})` : '';
        log(s, `${p.name} pays ${fmt(theme, rent)} rent to ${owner.name} for ${sq.name}${moodNote}${capNote}.`, 'bad');
        if (ruleOn(s, 'cci') && rent > CCI_OVER) {
          // v0.4.3 CCI fair-rent rule: 20% of a big rent goes to the café pot (the bank if the pot is off)
          const cut = cciCut(rent);
          const toPot = !!s.settings.jackpot;
          charge(s, theme, p.id, rent - cut, owner.id, 'rent');
          charge(s, theme, p.id, cut, null, 'cci');
          s.cci = { seq: s.seq + 1, turnNo: s.turnNo || 0, pid: p.id, owner: owner.id, square: idx, rent, cut, toPot };
          fx(s, { kind: 'cci', pid: p.id, owner: owner.id, square: idx, rent, cut, toPot });
          log(s, `CCI fair-rent rule: ${fmt(theme, cut)} of that rent (${CCI_PCT}%) goes ${toPot ? 'into the café pot' : 'to the bank'}; ${owner.name} gets ${fmt(theme, rent - cut)}.`, 'cci');
        } else {
          charge(s, theme, p.id, rent, owner.id, 'rent');
        }
      }
      // Hostile takeover: the lander may now buy it from the owner at 1.5x (they cannot refuse).
      if (!takeoverProblem(s, theme, p.id, idx)) {
        s.takeover = { pid: p.id, square: idx, price: takeoverPrice(sq), turnNo: s.turnNo || 0 };
        log(s, `Hostile takeover: ${p.name} may buy ${sq.name} from ${owner.name} for ${fmt(theme, s.takeover.price)} this turn.`, 'info');
      }
      break;
    }
    case 'tax':
      log(s, `${p.name} pays ${fmt(theme, sq.amount)} for ${sq.name}.`, 'bad');
      charge(s, theme, p.id, sq.amount, null, 'tax');
      break;
    case 'card':
      drawCard(s, theme, p, sq.deck, rng, opts.viaRoll ? diceTotal : 0);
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

// Pivot / Funding Round. With a roll table in the theme (v0.4.2), the dice total that brought you here (2..12)
// picks the row; arriving without a roll (moved by a card), you roll two dice for it. Otherwise the old deck.
function drawCard(s, theme, p, deckId, rng, rollTotal = 0) {
  const table = theme.rollTables && theme.rollTables[deckId];
  if (Array.isArray(table) && table.length) {
    let total = rollTotal;
    let dice = null;
    if (!(total >= 2 && total <= 12)) { dice = rollDice(rng); total = dice[0] + dice[1]; }
    const row = table.find((r) => r.roll === total) || table[0];
    const name = theme.decks[deckId].name;
    s.tableRoll = { deck: deckId, pid: p.id, total, dice, title: row.title, text: row.text, seq: s.seq + 1 };
    fx(s, { kind: 'card', deck: deckId, card: null, roll: total, dice, pid: p.id, title: row.title, text: row.text });
    log(s, `${p.name} draws ${name} with ${dice ? `a fresh roll of ${dice[0]} and ${dice[1]} (${total})` : `a roll of ${total}`}: ${row.title}. ${row.text}`, 'card');
    applyCard(s, theme, p, deckId, row, rng);
    return;
  }
  const deck = s.decks[deckId];
  if (!deck.length) { afterLanding(s); return; }
  const ci = deck.shift();
  const card = theme.cards[deckId][ci];
  if (card.kind !== 'jailFree') deck.push(ci);
  fx(s, { kind: 'card', deck: deckId, card: ci, pid: p.id, text: card.text });
  log(s, `${p.name} draws ${theme.decks[deckId].name}: ${card.text}`, 'card');
  applyCard(s, theme, p, deckId, card, rng);
}
// A held Hotfix card goes back to its deck (old decks only; roll tables have no deck to return to).
function returnCard(s, theme, deckId) {
  if (theme.rollTables && theme.rollTables[deckId]) return;
  const i = theme.cards[deckId].findIndex((c) => c.kind === 'jailFree');
  if (i >= 0 && s.decks[deckId]) s.decks[deckId].push(i);
}
function applyCard(s, theme, p, deckId, card, rng) {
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

// Snake eyes (1+1): bug bounty, every other player pays BOUNTY (debts allowed). Double 6: unicorn, UNICORN from the bank.
function rollBonus(s, theme, p, d) {
  if (d[0] === 1 && d[1] === 1 && ruleOn(s, 'bugBounty')) {
    fx(s, { kind: 'bonus', bonus: 'bounty', pid: p.id, amount: BOUNTY });
    log(s, `Snake eyes! Bug bounty: every other player pays ${p.name} ${fmt(theme, BOUNTY)}.`, 'good');
    for (const o of activePlayers(s)) if (o.id !== p.id) charge(s, theme, o.id, BOUNTY, p.id, 'bounty');
  } else if (d[0] === 6 && d[1] === 6 && ruleOn(s, 'unicorn')) {
    fx(s, { kind: 'bonus', bonus: 'unicorn', pid: p.id, amount: UNICORN });
    log(s, `Double 6! Unicorn moment: ${p.name} collects ${fmt(theme, UNICORN)} from the bank.`, 'good');
    pay(s, p.id, UNICORN);
  }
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
  p.loan = null; // the bank writes the loan off
  if (s.takeover && s.takeover.pid === pid) s.takeover = null;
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
    const debtsBefore = s.debts.filter((d) => d.from === creditor.id).length;
    for (const i of owned) {
      s.props[i].owner = creditor.id;
      // Classic rule (keepMortgages off): the receiver of a mortgaged property pays 10% interest at once.
      // v0.4.3 default (keepMortgages on): nothing is charged; the receiver lifts each mortgage now or later at the normal cost.
      if (s.props[i].mortgaged && !ruleOn(s, 'keepMortgages')) charge(s, theme, creditor.id, mortgageInterest(theme.squares[i]), null, 'interest');
    }
    creditor.cards.push(...p.cards);
    log(s, `${p.name} is bankrupt. ${creditor.name} takes ${fmt(theme, cash)} and ${owned.length} properties.`, 'bad');
    // v0.4.3: what the receiver got, for the hand-over card (the money rules above are unchanged)
    const mortgaged = owned.filter((i) => s.props[i].mortgaged).map((i) => ({ square: i, interest: mortgageInterest(theme.squares[i]), lift: unmortgageCost(theme.squares[i]) }));
    const keep = ruleOn(s, 'keepMortgages');
    const interest = keep ? 0 : mortgaged.reduce((n, m) => n + m.interest, 0);
    const owes = s.debts.filter((d) => d.from === creditor.id).length > debtsBefore;
    s.handover = {
      seq: s.seq + 1, turnNo: s.turnNo || 0, from: p.id, fromName: p.name, to: creditor.id, toName: creditor.name,
      cash, squares: owned.slice(), mortgaged, keep, interest, interestPaid: interest > 0 && !owes,
    };
    if (mortgaged.length) {
      const nc = `${owned.length} ${owned.length === 1 ? 'company' : 'companies'}`;
      log(s, keep
        ? `${creditor.name} gets ${nc} from ${p.name} (${mortgaged.length} mortgaged): nothing to pay now. Each stays mortgaged until lifted (mortgage value + 10%), now or any time.`
        : `${creditor.name} gets ${nc} from ${p.name} (${mortgaged.length} mortgaged): 10% interest on each mortgage, ${fmt(theme, interest)}, is ${owes ? 'owed' : 'paid'} now. Lift a mortgage now or at any time.`, 'info');
    }
    checkIpo(s, theme);
  } else {
    for (const i of owned) { s.props[i].owner = null; s.props[i].mortgaged = false; }
    for (const d of p.cards) returnCard(s, theme, d);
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
// v0.4.4: a player still bidding in the running auction may sell offices and mortgage to raise money for a bid
export function inAuction(s, pid) { return !!(s && s.phase === 'auction' && s.auction && s.auction.active.includes(pid)); }
export const TEST_DIE = (n) => Number.isInteger(n) && n >= 1 && n <= 6;

// ---------- the one entry point ----------
// The rng of the action being applied (act is synchronous), for helpers deep in the rules (market mood).
let RNG = Math.random;
export function act(state, pid, action, theme, rng = Math.random) {
  const s = structuredClone(state);
  s.fxList = [];
  RNG = rng;
  try {
    apply(s, pid, action || {}, theme, rng);
    return { state: s };
  } catch (e) {
    if (e instanceof GameError) return { error: e.message };
    throw e;
  } finally {
    RNG = Math.random;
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
      const picked = s.settings.testMode && s.testPick ? s.testPick.dice.slice() : null;
      const d = picked || rollDice(rng);
      s.testPick = null;
      s.dice = d;
      s.rollNo = (s.rollNo || 0) + 1;
      s.pickedRoll = picked ? { rollNo: s.rollNo, dice: d } : null;
      const isDouble = d[0] === d[1];
      s.takeover = null; // an open takeover offer lapses once you roll on
      fx(s, { kind: 'dice', dice: d, pid: p.id });
      log(s, `${p.name} rolls ${d[0]} and ${d[1]}${isDouble ? ', a double' : ''}${picked ? ' (test mode: host picked)' : ''}.`, 'roll');
      rollBonus(s, theme, p, d);
      if (p.inJail) {
        if (isDouble) {
          p.inJail = false; p.jailTries = 0;
          log(s, `${p.name} rolls out of the ${theme.squares[10].name}.`, 'good');
          s.rollAgain = false;
          moveBy(s, theme, p, d[0] + d[1], { dice: true });
          landOn(s, theme, p, d[0] + d[1], { viaRoll: true }, rng);
          return;
        }
        p.jailTries += 1;
        if (p.jailTries >= 3) {
          log(s, `Third try failed. ${p.name} pays the ${fmt(theme, theme.jailFine)} ${feeName(theme)} and moves.`, 'bad');
          charge(s, theme, p.id, theme.jailFine, null, 'fine');
          p.inJail = false; p.jailTries = 0;
          s.rollAgain = false;
          moveBy(s, theme, p, d[0] + d[1], { dice: true });
          landOn(s, theme, p, d[0] + d[1], { viaRoll: true }, rng);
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
      moveBy(s, theme, p, d[0] + d[1], { dice: true });
      landOn(s, theme, p, d[0] + d[1], { viaRoll: true }, rng);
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
      returnCard(s, theme, deckId);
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
      checkIpo(s, theme);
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
    case 'pickDice': {
      // v0.4.4 test mode: the server checks that the HOST asked; the engine checks the rest. Announced to everyone.
      if (!system) fail('Only the host can pick the dice.');
      if (!s.settings.testMode) fail('Test mode is off in this game.');
      const dice = Array.isArray(a.dice) ? a.dice.map(Number) : [];
      if (dice.length !== 2 || !dice.every(TEST_DIE)) fail('Pick two dice from 1 to 6.');
      s.testPick = { dice };
      log(s, `Test mode: host picked ${dice[0]}+${dice[1]} for the next roll.`, 'warn');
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
      if (s.phase === 'auction' && !inAuction(s, p.id)) fail('Wait for the auction to finish.');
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
      if (s.phase === 'auction' && !inAuction(s, p.id)) fail('Wait for the auction to finish.');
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
      else if (s.settings.jackpot && !NO_POT.has(d.reason)) s.jackpot += d.amount;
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
      checkIpo(s, theme);
      return;
    }
    case 'takeover': {
      const o = s.takeover;
      if (!myTurn || !o || o.pid !== p.id || o.turnNo !== (s.turnNo || 0)) fail('There is no takeover you can make right now.');
      if (blockedByDebt(s)) fail('Debts must be settled first.');
      if (s.phase !== 'end' && s.phase !== 'roll') fail('Finish this step first.');
      const why = takeoverProblem(s, theme, p.id, o.square);
      if (why) { s.takeover = null; fail(why); }
      const sq = theme.squares[o.square];
      const price = takeoverPrice(sq);
      if (p.cash < price) fail(`You need ${fmt(theme, price)} in cash to take over ${sq.name}.`);
      const owner = player(s, s.props[o.square].owner);
      p.cash -= price;
      owner.cash += price;
      s.props[o.square].owner = p.id;
      s.takeover = null;
      s.takeoverTurn = s.turnNo || 0;
      s.trades = s.trades.filter((x) => {
        try { sanitizeAssets(s, theme, x.from, x.give); sanitizeAssets(s, theme, x.to, x.get); return true; } catch { return false; }
      });
      fx(s, { kind: 'money', from: p.id, to: owner.id, amount: price });
      fx(s, { kind: 'takeover', pid: p.id, from: owner.id, square: o.square, amount: price });
      log(s, `Hostile takeover! ${p.name} buys ${sq.name} from ${owner.name} for ${fmt(theme, price)}.`, 'trade');
      checkIpo(s, theme);
      return;
    }
    case 'boycott': {
      // v0.4.3 boycott (off by default): once per game, join a boycott of another player's company; two joiners = no rent there for one full round
      const why = boycottProblem(s, theme, p.id, sqI);
      if (why) fail(why);
      const sq = theme.squares[sqI];
      const pr = s.props[sqI];
      s.boycotts = s.boycotts || {};
      const b = s.boycotts[sqI] || { by: [], until: null };
      b.by = b.by.filter((id) => { const q = player(s, id); return q && !q.bankrupt && id !== pr.owner; });
      b.by.push(p.id);
      p.boycott = sqI;
      if (b.by.length >= BOYCOTT_NEED) {
        b.until = (s.turnNo || 0) + activePlayers(s).length;
        fx(s, { kind: 'boycott', square: sqI, by: b.by.slice(), owner: pr.owner });
        log(s, `Boycott! ${b.by.map((id) => player(s, id).name).join(' and ')} boycott ${sq.name}: it earns ${player(s, pr.owner).name} no rent for one full round.`, 'bad');
      } else {
        log(s, `${p.name} calls for a boycott of ${sq.name}. If one more player joins, it earns no rent for one full round.`, 'info');
      }
      s.boycotts[sqI] = b;
      return;
    }
    case 'takeLoan': {
      const amount = a.amount === undefined || a.amount === null ? LOAN : Math.floor(Number(a.amount));
      const why = loanProblem(s, p.id, amount);
      if (why) fail(why);
      const more = loanRepayOf(amount);
      if (p.loan) {
        // borrowing more while a loan is open: one loan, bigger; the minimum is 25% of the new total
        p.loan.left = loanLeft(p) + more;
        p.loan.repay = (p.loan.repay || 0) + more;
        p.loan.amount = (p.loan.amount || 0) + amount;
        p.loan.instalment = loanMinOf(p.loan.repay);
      } else {
        p.loan = { amount, repay: more, left: more, instalment: loanMinOf(more), turnNo: s.turnNo || 0 };
      }
      pay(s, p.id, amount);
      log(s, `${p.name} takes a ${fmt(theme, amount)} VC loan (pays back ${fmt(theme, more)}; now ${fmt(theme, p.loan.left)} to repay, at least ${fmt(theme, p.loan.instalment)} at each ${theme.squares[0].name}).`, 'info');
      return;
    }
    case 'repayLoan': {
      // v0.4.3: pay back any part or all of what is left, any time (not during an auction), no penalty; to the bank, never the pot
      if (!p.loan) fail('You have no VC loan to repay.');
      if (s.phase === 'auction') fail('Wait for the auction to finish.');
      if (s.debts.some((d) => d.from === p.id)) fail('Pay what you owe first.');
      const left = loanLeft(p);
      const amt = a.amount === undefined || a.amount === null ? left : Math.floor(Number(a.amount));
      if (!Number.isFinite(amt) || amt <= 0) fail('Pick an amount to repay.');
      const paid = Math.min(amt, left);
      if (p.cash < paid) fail(`You need ${fmt(theme, paid)} in cash to repay that.`);
      p.cash -= paid;
      const rest = left - paid;
      if (rest > 0) p.loan.left = rest; else p.loan = null;
      fx(s, { kind: 'money', from: p.id, to: null, amount: paid });
      log(s, `${p.name} repays ${fmt(theme, paid)} of the VC loan${rest > 0 ? ` (${fmt(theme, rest)} left)` : '. The loan is paid off'}.`, 'info');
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
