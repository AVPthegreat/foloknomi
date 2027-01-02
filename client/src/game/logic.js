// Game view logic: pure functions from the server's game state to what the screen shows. No React, no sockets.
// Components render what these return; the server stays the judge of every move.
import { words, W } from '../words.js';
import { sellGain } from '../dialogs/rules.js';
import { LOAN, LOAN_MAX, LOAN_INSTALMENT, loanLeft, takeoverPrice, boycottProblem, boycotted, investProblem, sellShareProblem, sharePrice, shareSellValue, sharesIn, dividendPerShare, SHARES_MAX, debtTo, debtWhy } from '../../../shared/engine.js';
import { shareholdersText, investRows } from './investData.js';
import {
  THEME, SQUARES, ownedInGroup, ownsSet, setNeed, money, netWorth, rentFor, JAIL_NAME, squareSummary, buildProblem, sellProblem, mortgageProblem, unmortgageProblem, mortgageValue, unmortgageCost,
} from '../theme.js';

export const SHORTCUTS = { roll: 'r', buy: 'b', decline: 'a', endTurn: 'e', payFine: 'p', payDebt: 'p', useCard: 'c' };

export const playerById = (g, id) => g.players.find((p) => p.id === id) || null;

export function nextPlayer(g) {
  const n = g.players.length;
  // resting players are passed over once, as in the engine
  for (let k = 1; k <= 2 * n; k++) { const p = g.players[(g.turn + k) % n]; if (!p.bankrupt && (!p.skipNext || k > n)) return p; }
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
// What a character looks like between events: locked in, resting, thinking about a ticket, ready to roll…
export function moodOf(g, p) {
  if (g.phase === 'over') return p.id === g.winner ? 'win' : p.bankrupt ? 'out' : 'idle';
  if (p.bankrupt) return 'out';
  if (g.debts[0]?.from === p.id) return 'sad';
  if (p.inJail) return 'jail';
  if (p.skipNext) return 'rest';
  if (g.phase === 'auction') return g.auction?.active.includes(p.id) ? 'think' : 'idle';
  if (g.players[g.turn].id !== p.id) return 'idle';
  return g.phase === 'buy' ? 'think' : g.phase === 'roll' ? 'turn' : 'idle';
}
export function boardView(g, shownPos, moods = {}) {
  const owners = {};
  const buildings = {};
  const mortgaged = [];
  for (const [i, pr] of Object.entries(g.props)) {
    if (pr.owner) { const p = playerById(g, pr.owner); if (p) owners[i] = { color: p.color, name: p.name }; }
    if (pr.houses) buildings[i] = pr.houses;
    if (pr.mortgaged) mortgaged.push(Number(i));
  }
  const tokens = g.players.filter((p) => !p.bankrupt).map((p) => ({ id: p.id, name: p.name, color: p.color, avatar: p.avatar, mood: moods[p.id] || moodOf(g, p), position: shownPos[p.id] ?? p.pos }));
  return { owners, buildings, mortgaged, tokens };
}

export function panelPlayers(g, you, members, moods = {}) {
  const online = Object.fromEntries(members.map((m) => [m.id, m]));
  return g.players.map((p) => {
    const worth = money(netWorth(g, THEME, p.id));
    const cards = p.cards.length ? ` · ${p.cards.length} get-out card${p.cards.length > 1 ? 's' : ''}` : '';
    return {
      id: p.id, name: p.name, color: p.color, avatar: p.avatar, mood: moods[p.id] || moodOf(g, p), cash: p.cash, bankrupt: p.bankrupt, inJail: p.inJail, resting: !!p.skipNext, isYou: p.id === you,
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
    const mine = ownedInGroup(g, THEME, g.players[g.turn].id, sq.group).length;
    const need = setNeed(THEME, sq.group);
    return mine >= need ? `You already build on ${group.name}.` : mine === need - 1 ? `Your third ${group.name}: double rent, and you can build.` : `Your ${mine ? 'second' : 'first'} ${group.name}. With ${need} the rent doubles and you can build.`;
  }
  if (sq.type === 'station') return `No colour, no building. Rent ${money(THEME.stationRent[0])} to ${money(THEME.stationRent.at(-1))}, more for each cloud you own.`;
  if (sq.type === 'utility') return `No colour, no building. Rent is ${THEME.utilityTimes[0]} times the dice, or ${THEME.utilityTimes[1]} times with both.`;
  return '';
}

// ---------- reading the engine's log lines ----------
const esc = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const amountIn = (text) => {
  const m = new RegExp(`${esc(THEME.currency)}\\s?(\\d[\\d,]*)`).exec(text);
  return m ? Number(m[1].replace(/,/g, '')) : null;
};

// ---------- my money: only the lines that moved your own cash ----------
export function myMoney(g, me) {
  if (!me) return [];
  const n = esc(me.name);
  const out = new RegExp(`(^|\\. )${n} (pays|buys|wins) `);
  const inn = new RegExp(`(^|\\. )${n} (passes|collects|sells|mortgages|receives|gets) `);
  const toMe = new RegExp(` to ${n}( for |\\.|$)`);
  const drew = new RegExp(`^${n} draws `);
  const paidMe = new RegExp(`, paid to ${n}[ .(]`); // v0.4.6: a share bought in your company
  const divMe = new RegExp(`^Dividend: ${n} gets `);
  const divOn = /^Dividend: (.+) gets .* from the rent on (.+) \(\d+ shares?\)\.$/;
  const rows = [];
  for (const l of g.log) {
    const amount = amountIn(l.text);
    const card = drew.test(l.text);
    let sign = 0;
    if (card) sign = 0;
    else if (amount == null) continue;
    else if (divMe.test(l.text)) sign = 1;
    else if (divOn.test(l.text)) {
      // a dividend out of your rent (the company is yours now): shown as money out
      const m = divOn.exec(l.text);
      const i = THEME.squares.findIndex((q) => q.name === m[2]);
      if (i < 0 || g.props[i]?.owner !== me.id) continue;
      rows.push({ seq: l.seq, sign: -1, amount, text: `Dividend to ${m[1]} from your rent on ${m[2]}.` });
      continue;
    }
    else if (paidMe.test(l.text)) sign = 1;
    else if (out.test(l.text)) sign = -1;
    else if (inn.test(l.text)) sign = 1;
    else if (toMe.test(l.text) && / pays /.test(l.text)) sign = 1;
    else continue;
    const text = card
      ? l.text.replace(drew, 'You drew ')
      : l.text.replace(new RegExp(`(^|\\. )${n} (\\w+)`), (x, a, v) => `${a}You ${v.endsWith('sses') ? v.slice(0, -2) : v.replace(/s$/, '')}`)
        .replace(' fine and moves.', ' fine and move.').replace(toMe, (x) => x.replace(me.name, 'you'))
        .replace(divMe, 'Dividend: you get ');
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
  const rulesOn = (k) => !g.settings || g.settings[k] !== false;
  // v0.4.2: VC loan (any time, one at a time) and an open hostile takeover (yours, this turn)
  // v0.4.3: with a loan open, the same slot repays it (all of it, or as much as your cash covers), no penalty
  const left = me ? loanLeft(me) : 0;
  const owesNow = !!debt && debt.from === you;
  const loan = me && !me.bankrupt && (left > 0 || rulesOn('vcLoan')) ? {
    key: 'loan', icon: 'wallet', label: left > 0 ? `VC loan · ${money(left)} left` : 'VC loan',
    hint: left > 0 ? `At least ${money(me.loan.instalment || LOAN_INSTALMENT)} per round · repay or borrow more` : `Borrow ${money(LOAN)} to ${money(LOAN_MAX)}, pay back 120%`,
    disabled: auction || (owesNow && left > 0 && !rulesOn('vcLoan')), reason: 'Wait for the auction', open: 'loan',
  } : null;
  const tk = g.takeover && g.takeover.pid === you && g.takeover.turnNo === (g.turnNo || 0) && !debt && (g.phase === 'end' || g.phase === 'roll') ? g.takeover : null;
  const takeover = tk ? (() => {
    const sq = THEME.squares[tk.square];
    const price = takeoverPrice(sq);
    const owner = playerById(g, g.props[tk.square]?.owner);
    return { key: 'takeover', icon: 'trade', label: `Take over ${sq.name} · ${money(price)}`, hint: `Hostile takeover: ${owner ? owner.name : 'the owner'} gets the money and cannot refuse`, primary: true,
      disabled: me.cash < price, reason: `You need ${money(price - me.cash)} more in cash`, action: { type: 'takeover' } };
  })() : null;
  // v0.4.6 invest: open the Invest dialog (companies you can buy shares in, your shares); buying works on your own turn only
  const canInvestSoon = g.settings?.invest === true && me && !me.bankrupt ? investRows(g, you) : [];
  const holds = (g.shares || []).some((x) => x.holder === you);
  const investable = canInvestSoon.filter((r) => !r.why).length;
  const invest = g.settings?.invest === true && (canInvestSoon.length || holds) ? {
    key: 'invest', icon: 'wallet', label: 'Invest', hint: investable ? `Buy shares in ${investable} ${investable === 1 ? 'company' : 'companies'}` : holds ? 'Your shares · sell one back' : 'Shares in other players\' companies',
    disabled: auction, reason: 'Wait for the auction', open: 'invest',
  } : null;
  const extra = [takeover, build, manage, trade, loan, invest].filter(Boolean);

  if (debt && debt.from === you) {
    const to = debtTo(g, debt);
    const short = debt.amount - me.cash;
    const why = debtWhy(debt);
    return {
      kind: 'turn', title: `You owe ${money(debt.amount)} to ${to}`,
      note: (why ? `For ${why}. ` : '') + (short > 0 ? `You have ${money(me.cash)}. Raise ${money(short)} more by selling offices or mortgaging, then pay.` : `You have ${money(me.cash)}. You can pay now.`),
      main: [
        { key: 'payDebt', icon: 'buy', label: `Pay ${money(debt.amount)}`, hint: `Settle up with ${to} and play on`, primary: true, disabled: short > 0, reason: `You need ${money(short)} more first`, action: { type: 'payDebt' } },
        { key: 'debt', icon: 'mortgage', label: 'Raise money', hint: 'Sell offices, mortgage, or declare bankruptcy', primary: short > 0, open: 'debt' },
      ],
      extra: [trade, loan].filter(Boolean),
    };
  }
  if (debt) {
    const who = playerById(g, debt.from);
    const why = debtWhy(debt);
    return { kind: 'turn', title: `Waiting for ${who?.name}`, note: `${who?.name} owes ${money(debt.amount)} to ${debtTo(g, debt)}${why ? ` for ${why}` : ''} and must raise money before play goes on.`, main: [], extra };
  }
  if (auction && g.auction) return { kind: 'auction' };
  if (cur.id !== you) {
    const verb = g.phase === 'buy' ? `deciding on ${THEME.squares[g.pendingBuy]?.name}` : g.phase === 'end' ? 'finishing the turn' : 'about to roll';
    return { kind: 'turn', note: `${cur.name} is ${verb}.`, main: [], extra };
  }
  if (g.phase === 'roll' && me.inJail) {
    const main = [
      { key: 'roll', icon: 'dice', label: 'Roll for a double', hint: 'A double frees you and moves you', primary: true, action: { type: 'roll' } },
      { key: 'payFine', icon: 'buy', label: `Pay ${money(THEME.jailFine)}`, hint: 'Leave now, then roll as normal', disabled: me.cash < THEME.jailFine, reason: `You need ${money(THEME.jailFine)}`, action: { type: 'payFine' } },
    ];
    if (me.cards.length) main.push({ key: 'useCard', icon: 'go', label: 'Use get-out card', hint: 'Leave free, then roll as normal', action: { type: 'useCard' } });
    return { kind: 'turn', title: `You are locked in the ${JAIL_NAME}`, note: `Try ${me.jailTries + 1} of 3. A double gets you out. After the third miss you pay ${money(THEME.jailFine)} and move.`, main, extra };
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
    return { kind: 'turn', title: `${sq.name} is for sale`, note: buyNote(g, g.pendingBuy), main, extra, square: g.pendingBuy, centre: true };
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
  const holders = pr && sq.type === 'property' ? shareholdersText(g, i) : null;
  // v0.4.6 invest: Invest (another player's built company) and Sell one (a share you hold), on the company's sheet
  const shareItems = [];
  if (pr && me && !me.bankrupt && g.phase !== 'over' && sq.type === 'property' && g.settings?.invest === true && pr.owner && pr.owner !== you) {
    shareItems.push({ k: 'invest', label: `Invest ${money(sharePrice(g, THEME, i))}`, why: words(investProblem(g, THEME, you, i) || '') || null });
  }
  const mine = pr && me ? sharesIn(g, i).filter((x) => x.holder === you) : [];
  if (mine.length && g.phase !== 'over' && !me.bankrupt) shareItems.push({ k: 'sellShare', label: `Sell a share +${money(shareSellValue(mine[mine.length - 1]))}`, why: words(sellShareProblem(g, THEME, you, i) || '') || null });
  if (!pr || !me || pr.owner !== you || g.phase === 'over') {
    if (pr && pr.owner && pr.owner !== you && sq.type !== 'utility') {
      const base = boycotted(g, i) ? 'Boycotted this round: no rent here.' : `Rent here now: ${money(rentFor(g, THEME, i, 7))}`;
      // 2 Jan (founder 11633): the card must say what a share pays, not only what it costs
      const rentNow = boycotted(g, i) ? 0 : rentFor(g, THEME, i, 7);
      const inv0 = shareItems.find((x) => x.k === 'invest');
      const per = dividendPerShare(rentNow);
      const pays = inv0 ? ` · Invest: 1 share ${money(sharePrice(g, THEME, i))} (paid to the owner), you get ${per ? money(per) : 'nothing yet'} every time rent is paid here (2%)${per ? '' : ': it needs an office or HQ and rent of 500+'} · up to ${SHARES_MAX} shares · sell one back for ${money(Math.floor(sharePrice(g, THEME, i) / 2))}` : '';
      const note = (holders ? `${base} · ${holders}${mine.length ? ` (you hold ${mine.length})` : ''}` : base) + pays;
      if (shareItems.length) {
        const inv = shareItems.find((x) => x.k === 'invest');
        return { note, items: shareItems, why: inv && inv.why ? inv.why : shareItems.find((x) => x.why)?.why || null };
      }
      // v0.4.3 boycott (when the room has it on): join a boycott of another player's company, once per game
      if (me && !me.bankrupt && g.phase !== 'over' && sq.type === 'property' && g.settings?.boycott === true && !boycotted(g, i)) {
        const called = g.boycotts?.[i]?.by?.length || 0;
        const why = boycottProblem(g, THEME, you, i);
        return { note, items: [{ k: 'boycott', label: called ? 'Join the boycott' : 'Boycott', why: why ? words(why) : null }], why: why ? words(why) : (called ? 'One more player is enough: join, and it earns no rent for one full round.' : 'Once per game. When a second player joins, it earns no rent for one full round.') };
      }
      return { note, items: [] };
    }
    return null;
  }
  const items = [];
  if (sq.type === 'property') {
    items.push(...shareItems);
    items.push({ k: 'build', label: pr.houses === 4 ? `Build HQ ${money(sq.house)}` : `Build office ${money(sq.house)}`, why: words(buildProblem(g, THEME, you, i)) });
    if (pr.houses) items.push({ k: 'sell', label: `${pr.houses === 5 ? `Sell ${W.hq}` : 'Sell one'} +${money(sellGain(g, THEME, you, i))}`, why: words(sellProblem(g, THEME, you, i)) });
  }
  if (!pr.mortgaged) items.push({ k: 'mortgage', label: `Mortgage +${money(mortgageValue(sq))}`, why: words(mortgageProblem(g, THEME, you, i)) });
  else items.push({ k: 'unmortgage', label: `Lift mortgage ${money(unmortgageCost(sq))}`, why: words(unmortgageProblem(g, THEME, you, i)) });
  return { items, note: holders, why: items.find((x) => x.why && x.k !== 'sellShare')?.why || null };
}

// v0.4.3: "Repay now" for an open VC loan: everything left, or as much as your cash covers (to 10).
export function repayModel(me, left, auction = false, owes = false) {
  const amount = Math.min(left, Math.floor(me.cash / 10) * 10);
  return {
    key: 'repayLoan', icon: 'wallet', label: amount >= left ? `Repay loan ${money(left)}` : `Repay ${money(amount)} of the loan`,
    hint: `VC loan: ${money(left)} left, ${money((me.loan && me.loan.instalment) || LOAN_INSTALMENT)} per round`,
    disabled: auction || owes || amount <= 0, reason: auction ? 'Wait for the auction' : owes ? 'Pay what you owe first' : 'No cash to repay with',
    action: { type: 'repayLoan', amount }, amount,
  };
}

// ---------- your tickets, by colour: how close each colour is to building, and what each ticket earns ----------
export function ticketsOf(g, pid) {
  const cell = (i) => {
    const sq = THEME.squares[i];
    const pr = g.props[i];
    const rent = pr.mortgaged ? 'Mortgaged' : sq.type === 'utility'
      ? `${THEME.utilityTimes[Math.min(THEME.utilityTimes.length, countType(g, pid, 'utility')) - 1]}× dice` : money(rentFor(g, THEME, i, 7));
    return { i, name: sq.name, band: SQUARES[i].color || SQUARES[i].band, houses: pr.houses, mortgaged: pr.mortgaged, rent };
  };
  const rows = [];
  for (const [id, group] of Object.entries(THEME.groups)) {
    const type = id === 'station' || id === 'utility' ? id : null;
    const list = type
      ? THEME.squares.map((sq, i) => i).filter((i) => THEME.squares[i].type === type && g.props[i].owner === pid)
      : ownedInGroup(g, THEME, pid, id);
    if (!list.length) continue;
    const need = type ? 0 : setNeed(THEME, id);
    rows.push({ id, name: group.name, color: group.color, need, have: list.length, ready: !type && ownsSet(g, THEME, pid, id), tickets: list.map(cell) });
  }
  return rows;
}
const countType = (g, pid, type) => THEME.squares.filter((sq, i) => sq.type === type && g.props[i].owner === pid).length;
