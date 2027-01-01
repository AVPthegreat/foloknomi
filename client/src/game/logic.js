// Game view logic: pure functions from the server's game state to what the screen shows. No React, no sockets.
// Components render what these return; the server stays the judge of every move.
import { words, W } from '../words.js';
import { sellGain } from '../dialogs/rules.js';
import {
  THEME, money, netWorth, rentFor, JAIL_NAME, squareSummary, buildProblem, sellProblem, mortgageProblem, unmortgageProblem, mortgageValue, unmortgageCost,
} from '../theme.js';

export const SHORTCUTS = { roll: 'r', buy: 'b', decline: 'a', endTurn: 'e', payFine: 'p', payDebt: 'p', useCard: 'c' };

export const lastSeq = (g) => (g.log.length ? g.log[g.log.length - 1].seq : 0);
export const playerById = (g, id) => g.players.find((p) => p.id === id) || null;

export function nextPlayer(g) {
  const n = g.players.length;
  for (let k = 1; k <= n; k++) { const p = g.players[(g.turn + k) % n]; if (!p.bankrupt) return p; }
  return null;
}

// Is it on you to do something right now (your turn, your debt, an auction you are in)?
export function mustAct(g, you) {
  const me = playerById(g, you);
  if (!me || me.bankrupt || g.phase === 'over') return false;
  if (g.debts[0]) return g.debts[0].from === you;
  if (g.phase === 'auction') return !!g.auction?.active.includes(you);
  return g.players[g.turn].id === you;
}

// ---------- the board ----------
export function boardView(g, shownPos) {
  const owners = {};
  const buildings = {};
  const mortgaged = [];
  for (const [i, pr] of Object.entries(g.props)) {
    if (pr.owner) { const p = playerById(g, pr.owner); if (p) owners[i] = { color: p.color, name: p.name }; }
    if (pr.houses) buildings[i] = pr.houses;
    if (pr.mortgaged) mortgaged.push(Number(i));
  }
  const tokens = g.players.filter((p) => !p.bankrupt).map((p) => ({ id: p.id, name: p.name, color: p.color, position: shownPos[p.id] ?? p.pos }));
  return { owners, buildings, mortgaged, tokens };
}

export function panelPlayers(g, you, members) {
  const online = Object.fromEntries(members.map((m) => [m.id, m]));
  return g.players.map((p) => {
    const worth = money(netWorth(g, THEME, p.id));
    const cards = p.cards.length ? ` · ${p.cards.length} get-out card${p.cards.length > 1 ? 's' : ''}` : '';
    return {
      id: p.id, name: p.name, color: p.color, cash: p.cash, bankrupt: p.bankrupt, inJail: p.inJail, isYou: p.id === you,
      offline: online[p.id] ? !online[p.id].online : false,
      properties: Object.entries(g.props).filter(([, pr]) => pr.owner === p.id).map(([i]) => Number(i)),
      meta: online[p.id]?.bot ? `Computer · worth ${worth}` : `Worth ${worth}${cards}`,
    };
  });
}

export function standings(g) {
  const score = (p) => (p.bankrupt ? -1 : netWorth(g, THEME, p.id));
  return [...g.players].sort((a, b) => score(b) - score(a)).map((p) => ({ ...p, worth: p.bankrupt ? null : netWorth(g, THEME, p.id) }));
}

// ---------- the centre: what the mover landed on ----------
export { squareSummary };

export function buyNote(g, i) {
  const sq = THEME.squares[i];
  if (sq.type === 'property') {
    const group = THEME.groups[sq.group];
    const set = THEME.squares.map((s, k) => [s, k]).filter(([s]) => s.group === sq.group);
    const mine = set.filter(([, k]) => g.props[k].owner === g.players[g.turn].id).length;
    return `Rent ${money(sq.rent[0])}, doubled with the full ${group.name} set (you have ${mine} of ${set.length}).`;
  }
  if (sq.type === 'station') return `Rent ${money(25)} to ${money(200)}, more for each cloud you own.`;
  if (sq.type === 'utility') return 'Rent is 4 times the dice, or 10 times with both infra squares.';
  return '';
}

// ---------- headlines from the engine's log lines ----------
const esc = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const squareIndex = (name) => THEME.squares.findIndex((s) => s.name === name);
const amountIn = (text) => {
  const m = new RegExp(`${esc(THEME.currency)}\\s?(\\d[\\d,]*)`).exec(text);
  return m ? Number(m[1].replace(/,/g, '')) : null;
};
const byName = (g, name) => g.players.find((p) => p.name === name);

// Buys and auction wins become a "buy moment" (the company's mark, big); rent and tax a short line.
export function headlineFor(l, g) {
  const amt = `(${esc(THEME.currency)}\\s?[\\d,]+)`;
  let m;
  if ((m = new RegExp(`^(.+?) buys (.+) for ${amt}\\.$`).exec(l.text))) {
    return { id: `l${l.seq}`, kind: 'buy', who: m[1], square: squareIndex(m[2]), name: m[2], amount: m[3], verb: 'bought', color: byName(g, m[1])?.color };
  }
  if ((m = new RegExp(`^(.+?) wins (.+) at auction for ${amt}\\.$`).exec(l.text))) {
    return { id: `l${l.seq}`, kind: 'buy', who: m[1], square: squareIndex(m[2]), name: m[2], amount: m[3], verb: 'won', color: byName(g, m[1])?.color };
  }
  if ((m = new RegExp(`^(.+?) pays ${amt} rent to (.+?) for (.+)\\.$`).exec(l.text))) {
    return { id: `l${l.seq}`, kind: 'rent', eyebrow: `Rent · ${m[4]}`, main: `${m[1]} paid ${m[3]} ${m[2]}`, color: byName(g, m[3])?.color };
  }
  if ((m = new RegExp(`^(.+?) pays ${amt} for (.+)\\.$`).exec(l.text)) && byName(g, m[1])) {
    return { id: `l${l.seq}`, kind: 'tax', eyebrow: m[3], main: `${m[1]} paid ${m[2]}`, color: byName(g, m[1])?.color };
  }
  return null;
}

// ---------- my money: only the lines that moved your own cash ----------
export function myMoney(g, me) {
  if (!me) return [];
  const n = esc(me.name);
  const out = new RegExp(`(^|\\. )${n} (pays|buys|wins) `);
  const inn = new RegExp(`(^|\\. )${n} (passes|collects|sells|mortgages|receives|gets) `);
  const toMe = new RegExp(` to ${n}( for |\\.|$)`);
  const drew = new RegExp(`^${n} draws `);
  const rows = [];
  for (const l of g.log) {
    const amount = amountIn(l.text);
    const card = drew.test(l.text);
    let sign = 0;
    if (card) sign = 0;
    else if (amount == null) continue;
    else if (out.test(l.text)) sign = -1;
    else if (inn.test(l.text)) sign = 1;
    else if (toMe.test(l.text) && / pays /.test(l.text)) sign = 1;
    else continue;
    const text = card
      ? l.text.replace(drew, 'You drew ')
      : l.text.replace(new RegExp(`(^|\\. )${n} (\\w+)`), (x, a, v) => `${a}You ${v.endsWith('sses') ? v.slice(0, -2) : v.replace(/s$/, '')}`)
        .replace(' fine and moves.', ' fine and move.').replace(toMe, (x) => x.replace(me.name, 'you'));
    rows.push({ seq: l.seq, sign, amount: card ? null : amount, text });
  }
  rows.reverse();
  const got = rows.filter((r) => r.sign > 0).reduce((a, r) => a + r.amount, 0);
  const paid = rows.filter((r) => r.sign < 0).reduce((a, r) => a + r.amount, 0);
  return { rows, got, paid };
}

// ---------- the action panel: what you can do now, as plain descriptors ----------
// A descriptor: { key, icon, label, hint, primary?, disabled?, reason?, action? (sent as act), open? (a dialog) }
export function actionModel(g, room, you) {
  const me = playerById(g, you);
  const cur = g.players[g.turn];
  if (!me) return { kind: 'watch', note: 'You are watching this game. Chat is open to you.' };
  if (g.phase === 'over') return { kind: 'over' };
  if (me.bankrupt) return { kind: 'out', note: 'You are out of this game. Stay and watch the finish.' };

  const owns = Object.values(g.props).some((pr) => pr.owner === you);
  const others = g.players.filter((p) => !p.bankrupt && p.id !== you);
  const debt = g.debts[0];
  const auction = g.phase === 'auction';
  const reasons = THEME.squares.map((sq, i) => (sq.type === 'property' && g.props[i].owner === you ? buildProblem(g, THEME, you, i) : 'no'));
  const canBuild = reasons.some((r) => !r);
  const stockOut = !canBuild && reasons.some((r) => r && /bank has no (houses|hotels|offices|HQs)/i.test(r));
  const hasBuildings = Object.values(g.props).some((pr) => pr.owner === you && pr.houses > 0);
  const shortage = g.bank.houses < 1 ? words('The bank has no houses left.') : words('The bank has no hotels left.');
  const build = {
    key: 'build', icon: 'build', label: 'Build',
    hint: canBuild ? `Add ${W.offices} to a colour set` : stockOut ? (g.bank.houses < 1 ? `Bank is out of ${W.offices}` : `Bank is out of ${W.hqs}`) : hasBuildings ? `Sell ${W.offices} for cash` : (THEME.setThreshold ? `Needs ${THEME.setThreshold} of one colour` : 'Needs a full colour set'),
    disabled: (!canBuild && !hasBuildings) || auction, reason: auction ? 'Wait for the auction' : stockOut ? shortage : (THEME.setThreshold ? `Own ${THEME.setThreshold} companies of one colour first` : 'Own a full colour set first'), open: 'build',
  };
  const manage = { key: 'mortgage', icon: 'mortgage', label: 'Mortgage', hint: 'Borrow half the price', disabled: !owns || auction, reason: auction ? 'Wait for the auction' : 'You own nothing yet', open: 'mortgage' };
  const trade = { key: 'trade', icon: 'trade', label: 'Trade', hint: 'Swap with a player', disabled: !others.length || auction, reason: auction ? 'Wait for the auction' : 'Nobody to trade with', open: 'trade' };
  const extra = [build, manage, trade];

  if (debt && debt.from === you) {
    const to = debt.to ? playerById(g, debt.to)?.name : 'the bank';
    const short = debt.amount - me.cash;
    return {
      kind: 'turn', title: `You owe ${money(debt.amount)} to ${to}`,
      note: short > 0 ? `You have ${money(me.cash)}. Raise ${money(short)} more by selling offices or mortgaging, then pay.` : `You have ${money(me.cash)}. You can pay now.`,
      main: [
        { key: 'payDebt', icon: 'buy', label: `Pay ${money(debt.amount)}`, hint: `Settle up with ${to} and play on`, primary: true, disabled: short > 0, reason: `You need ${money(short)} more first`, action: { type: 'payDebt' } },
        { key: 'debt', icon: 'mortgage', label: 'Raise money', hint: 'Sell offices, mortgage, or declare bankruptcy', primary: short > 0, open: 'debt' },
      ],
      extra: [trade],
    };
  }
  if (debt) {
    const who = playerById(g, debt.from);
    return { kind: 'turn', title: `Waiting for ${who?.name}`, note: `${who?.name} owes ${money(debt.amount)} and must raise money before play goes on.`, main: [], extra };
  }
  if (auction && g.auction) return { kind: 'auction' };
  if (cur.id !== you) {
    const verb = g.phase === 'buy' ? `deciding on ${THEME.squares[g.pendingBuy]?.name}` : g.phase === 'end' ? 'finishing the turn' : 'about to roll';
    return { kind: 'turn', note: `${cur.name} is ${verb}. You can build, mortgage or trade meanwhile.`, main: [], extra };
  }
  if (g.phase === 'roll' && me.inJail) {
    const main = [
      { key: 'roll', icon: 'dice', label: 'Roll for a double', hint: 'A double frees you and moves you', primary: true, action: { type: 'roll' } },
      { key: 'payFine', icon: 'buy', label: `Pay ${money(THEME.jailFine)}`, hint: 'Leave now, then roll as normal', disabled: me.cash < THEME.jailFine, reason: `You need ${money(THEME.jailFine)}`, action: { type: 'payFine' } },
    ];
    if (me.cards.length) main.push({ key: 'useCard', icon: 'go', label: 'Use get-out card', hint: 'Leave free, then roll as normal', action: { type: 'useCard' } });
    return { kind: 'turn', title: `You are on ${JAIL_NAME}`, note: `Try ${me.jailTries + 1} of 3. A double gets you out. After the third miss you pay ${money(THEME.jailFine)} and move.`, main, extra };
  }
  if (g.phase === 'roll') {
    return { kind: 'turn', main: [{ key: 'roll', icon: 'dice', label: g.rollAgain ? 'Roll again' : 'Roll the dice', hint: g.rollAgain ? 'You rolled a double, so you go again' : 'Move ahead by the total of two dice', primary: true, action: { type: 'roll' } }], extra };
  }
  if (g.phase === 'buy') {
    const sq = THEME.squares[g.pendingBuy];
    const short = sq.price - me.cash;
    const main = [
      { key: 'buy', icon: 'buy', label: `Buy for ${money(sq.price)}`, hint: 'It is yours, and others pay you rent here', primary: true, disabled: short > 0, reason: `You need ${money(short)} more: mortgage or sell first`, action: { type: 'buy' } },
      g.settings.auctions
        ? { key: 'decline', icon: 'auction', label: 'Auction it', hint: 'Skip it: everyone bids, the highest bid wins', action: { type: 'decline' } }
        : { key: 'decline', icon: 'end', label: 'Skip it', hint: 'It stays with the bank', action: { type: 'decline' } },
    ];
    if (short > 0 && owns) main.splice(1, 0, { ...manage, label: 'Raise money', hint: 'Mortgage something to afford it' });
    return { kind: 'turn', title: `${sq.name} is for sale`, note: buyNote(g, g.pendingBuy), main, extra, square: g.pendingBuy };
  }
  if (g.phase === 'end') {
    const next = nextPlayer(g);
    if (room.autoEndAt) return { kind: 'autoend', autoAt: room.autoEndAt, next: next?.name || null, extra };
    return { kind: 'turn', main: [{ key: 'endTurn', icon: 'end', label: 'End turn', hint: next ? `Pass the dice to ${next.name}` : 'Pass the dice', primary: true, action: { type: 'endTurn' } }], extra };
  }
  return { kind: 'turn', main: [], extra };
}

// ---------- the auction ----------
export function auctionView(g, you) {
  const a = g.auction;
  const me = playerById(g, you);
  const sq = THEME.squares[a.square];
  const leader = a.bidder ? playerById(g, a.bidder) : null;
  const top = a.bidder === you;
  const steps = [...new Set([1, 10, 50].map((k) => a.high + k))].map((v, k) => ({
    key: `bid${v}`, icon: k === 0 ? 'auction' : null, label: `Bid ${money(v)}`, hint: `Top bid + ${money(v - a.high)}`, primary: k === 0 && !top,
    disabled: !me || v > me.cash || top, reason: top ? 'You are the top bidder' : 'More than your cash', amount: v,
  }));
  return { square: a.square, sq, high: a.high, leader, top, inIt: a.active.includes(you), steps, cash: me ? me.cash : 0 };
}

// ---------- trade offers that involve you ----------
export function describeSide(side) {
  const parts = [];
  if (side.cash) parts.push(money(side.cash));
  side.props.forEach((i) => parts.push(THEME.squares[i].name));
  if (side.cards) parts.push(`${side.cards} get-out card${side.cards > 1 ? 's' : ''}`);
  return parts.join(', ') || 'nothing';
}
export function offersView(g, you) {
  const name = (id) => playerById(g, id)?.name || 'someone';
  return {
    incoming: g.trades.filter((t) => t.to === you).map((t) => ({ id: t.id, who: name(t.from), get: describeSide(t.give), give: describeSide(t.get) })),
    outgoing: g.trades.filter((t) => t.from === you).map((t) => ({ id: t.id, who: name(t.to), give: describeSide(t.give), get: describeSide(t.get) })),
  };
}

// ---------- a square's own actions (in its detail sheet) ----------
export function squareActions(g, i, you) {
  const sq = THEME.squares[i];
  const pr = g.props[i];
  const me = playerById(g, you);
  if (!pr || !me || pr.owner !== you || g.phase === 'over') {
    if (pr && pr.owner && pr.owner !== you && sq.type !== 'utility') return { note: `Rent here now: ${money(rentFor(g, THEME, i, 7))}`, items: [] };
    return null;
  }
  const items = [];
  if (sq.type === 'property') {
    items.push({ k: 'build', label: pr.houses === 4 ? `Build HQ ${money(sq.house)}` : `Build office ${money(sq.house)}`, why: words(buildProblem(g, THEME, you, i)) });
    if (pr.houses) items.push({ k: 'sell', label: `${pr.houses === 5 ? `Sell ${W.hq}` : 'Sell one'} +${money(sellGain(g, THEME, you, i))}`, why: words(sellProblem(g, THEME, you, i)) });
  }
  if (!pr.mortgaged) items.push({ k: 'mortgage', label: `Mortgage +${money(mortgageValue(sq))}`, why: words(mortgageProblem(g, THEME, you, i)) });
  else items.push({ k: 'unmortgage', label: `Lift mortgage ${money(unmortgageCost(sq))}`, why: words(unmortgageProblem(g, THEME, you, i)) });
  return { items, why: items.find((x) => x.why)?.why || null };
}
