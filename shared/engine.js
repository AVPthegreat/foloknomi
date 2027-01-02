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
  // v0.4.5 loans and the bank (MONEY_RULES). New rooms: all ON. Restored games: the VC limit and interest-only ON,
  // player loans and the limited bank OFF (see migrateGame), so a saved game plays on as before.
  vcCap: true, // open VC loans at most 30% of net worth (at least 5,000 while net worth allows, at most 15,000)
  interestOnly: true, // a VC borrower may pay only the interest share at a Launch Day, at most 2 rounds in a row
  playerLoans: true, // loans between players: ask the table, offers at each lender's own flat %, pick the cheapest
  limitedBank: true, // the bank starts with a visible reserve; when it runs out it pays IOUs and sells bank bonds
  // v0.4.6 invest in companies (INVEST_RULES; the founder, Telegram 2 Jan 2027 17:57-17:59, "like an IPO in real life").
  // New rooms ON; restored games OFF (see migrateGame).
  invest: true, // buy shares (10% of a company's value, to its owner) in another player's built company; 2% of its rent per share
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
// v0.4.5 "Loans and bank" switches (the founder, Telegram 1 Jan 2027: 11503, 11506, 11525, 11535-11539).
export const MONEY_RULES = [
  { key: 'vcCap', on: true, title: 'VC loan limit by net worth', text: 'Your open VC loans (what you borrowed, without the 20%) may be at most 30% of your net worth: never less than 5,000 while your net worth is 5,000 or more, never more than 15,000.' },
  { key: 'interestOnly', on: true, title: 'Interest-only rounds', text: 'Before you reach Launch Day you may choose to pay only the interest share of your VC instalment (a sixth of it) instead of the 25% minimum. What you owe stays the same. At most 2 rounds in a row; then the minimum is due.' },
  { key: 'playerLoans', on: true, title: 'Loans between players', text: 'Ask the table for 500 to 20,000 for 1 to 4 rounds. Other players offer their own flat interest; you see the offers side by side, the cheapest marked, and pick one or counter (twice). About 90 seconds, and it never holds up the game. You may pledge one or more of your companies (not mortgaged, no offices on the colour). Repay at each Launch Day, any time, by rent the lender owes you, or inside a trade. Two missed payments in a row = default: every pledged company you still own goes to the lender, else the rest becomes a debt.' },
  { key: 'limitedBank', on: true, title: 'Limited bank', text: 'The bank starts with 5,000 per player (at least 15,000) after paying everyone, shown on the Bank chip. When it runs out it pays salaries and winnings in IOUs, paid first when money comes back, and players can buy bank bonds (8% a round for up to 4 rounds, repaid when the bank recovers). Mortgages and office sales are always paid.' },
];
export const MONEY_KEYS = MONEY_RULES.map((r) => r.key);
// v0.4.6 "Investing" (replaces the old IPO, which stays off): shares in another player's company.
export const INVEST_PCT = 10; // a share costs 10% of the company's value (price + its offices/HQ), to the nearest 10
export const DIVIDEND_PCT = 2; // each share earns 2% of every rent the company collects (down to 10; at least 10 from a rent of 500)
export const DIVIDEND_MIN_RENT = 500;
export const SHARES_MAX = 2; // per investor per company
export const INVEST_RULES = [
  { key: 'invest', on: true, title: 'Invest in companies', text: 'Any time (on any player\'s turn), buy shares in another player\'s company that has at least 1 office or an HQ (not mortgaged): a share costs 10% of the company\'s value (its price + its offices/HQ), to the nearest 10, paid to the owner at once. Each share earns you 2% of every rent that company collects (to the 10 below; at least 10 from a rent of 500), paid out of the owner\'s rent, after CCI, the rent cap, boycotts and market mood. At most 2 shares per company each. Sell a share back to the bank any time for half what you paid (not while the bank is broke). Shares stay when the company changes owner and pause while it has no offices or is mortgaged. Net worth counts them at half what you paid.' },
];
export const INVEST_KEYS = INVEST_RULES.map((r) => r.key);
export const ALL_RULE_KEYS = [...RULE_KEYS, 'ipo', ...FAIR_KEYS, ...MONEY_KEYS, ...INVEST_KEYS];
const RULE_DEFAULT = Object.fromEntries([...RULE_KEYS.map((k) => [k, true]), ['ipo', false], ...FAIR_RULES.map((r) => [r.key, r.on]), ...MONEY_RULES.map((r) => [r.key, r.on]), ...INVEST_RULES.map((r) => [r.key, r.on])]);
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
// v0.4.5 (vcCap): the most a player may have open as VC principal: 30% of net worth, at least 5,000 while net worth
// is 5,000 or more, never above 15,000 (to the thousand, rounded down).
export const VC_CAP_PCT = 30;
export const VC_CAP_FLOOR = 5000;
export function vcCapOf(s, theme, pid) {
  if (!theme || !ruleOn(s, 'vcCap')) return LOAN_MAX;
  const nw = netWorth(s, theme, pid);
  const raw = Math.floor((Math.max(0, nw) * VC_CAP_PCT) / 100 / 1000) * 1000;
  return Math.min(LOAN_MAX, Math.max(nw >= VC_CAP_FLOOR ? VC_CAP_FLOOR : 0, raw));
}
// What pid may still borrow from the VC (cap minus the open principal).
export const vcRoomOf = (s, theme, pid) => Math.max(0, vcCapOf(s, theme, pid) - loanPrincipal(player(s, pid)));
// v0.4.5 (interestOnly): the interest share of this round's VC instalment (20 of every 120), to 10.
export function vcInterestOf(p) {
  if (!p || !p.loan) return 0;
  const due = Math.min(loanLeft(p), p.loan.instalment || LOAN_INSTALMENT);
  return Math.max(10, Math.round((due * (LOAN_PCT - 100)) / LOAN_PCT / 10) * 10);
}
export const VC_IO_MAX = 2; // interest-only rounds in a row
// Can pid borrow `amount` now? Returns an error string or null. Pass the theme to check the net-worth limit.
export function loanProblem(s, pid, amount, theme = null) {
  const p = player(s, pid);
  if (!ruleOn(s, 'vcLoan')) return 'VC loans are off in this game.';
  if (!p || p.bankrupt) return 'You are not in the game.';
  if (!LOAN_OPTIONS.includes(amount)) return `Pick ${LOAN_OPTIONS.map((x) => x.toLocaleString('en-IN')).join(', ')}.`;
  const open = loanPrincipal(p);
  if (open + amount > LOAN_MAX) return `Your open VC loans would be ${(open + amount).toLocaleString('en-IN')}: at most ${LOAN_MAX.toLocaleString('en-IN')} at a time. Repay some first.`;
  if (theme && ruleOn(s, 'vcCap')) {
    const cap = vcCapOf(s, theme, pid);
    if (open + amount > cap) {
      return cap <= open
        ? `Your VC limit is ${cap.toLocaleString('en-IN')} (30% of your net worth) and you have ${open.toLocaleString('en-IN')} open. Repay some first.`
        : `You can borrow up to ${(cap - open).toLocaleString('en-IN')} more now (limit ${cap.toLocaleString('en-IN')}: 30% of your net worth).`;
    }
  }
  if (limitedBank(s) && s.bank.reserve - amount < (s.bank.safety || 0)) return `The bank is short of money (${Math.max(0, s.bank.reserve).toLocaleString('en-IN')} in reserve), so it cannot lend ${amount.toLocaleString('en-IN')} now.`;
  return null;
}

// ---------- v0.4.5 the limited bank (rule 10) ----------
export const BANK_PER_PLAYER_SALARIES = 2.5; // 5,000 per player on the 2,000-salary board
export const BANK_MIN_SALARIES = 7.5; // at least 15,000
export const BANK_SAFETY_PCT = 25;
export const BOND_RATE = 8; // % of the bond a round (simple interest), at most BOND_ROUNDS rounds
export const BOND_ROUNDS = 4;
export const BOND_STEP = 1000;
export const limitedBank = (s) => !!(s && s.bank && Number.isFinite(s.bank.reserve));
export const bankOwes = (s) => ((s && s.bank && s.bank.ious) || []).reduce((n, x) => n + x.amount, 0);
// Broke: the reserve is empty, or the bank still owes IOUs. Taxes then go to the bank, not the café pot.
export const bankBroke = (s) => limitedBank(s) && (s.bank.reserve <= 0 || bankOwes(s) > 0);
export function bankStartOf(theme, nPlayers) {
  const sal = (theme && theme.salary) || 200;
  const reserve = Math.max(Math.round(sal * BANK_MIN_SALARIES), Math.round(sal * BANK_PER_PLAYER_SALARIES) * nPlayers);
  return { reserve, start: reserve, safety: Math.round((reserve * BANK_SAFETY_PCT) / 100), ious: [], bonds: [], iouSeq: 0, bondSeq: 0, brokeSince: null, sale: null };
}
// For the UI: the Bank chip and sheet.
export function bankView(s) {
  if (!limitedBank(s)) return { limited: false };
  const b = s.bank;
  const owes = bankOwes(s);
  const state = b.reserve <= 0 || owes > 0 ? 'broke' : b.reserve < (b.safety || 0) ? 'low' : 'ok';
  return {
    limited: true, reserve: b.reserve, start: b.start || 0, safety: b.safety || 0, owes, state,
    ious: (b.ious || []).slice(), bonds: (b.bonds || []).slice(), sale: b.sale && b.sale.left > 0 ? { ...b.sale } : null,
  };
}
export const bondsHeld = (s, pid) => ((s && s.bank && s.bank.bonds) || []).filter((x) => x.holder === pid).reduce((n, x) => n + x.principal + x.accrued, 0);
export const iousHeld = (s, pid) => ((s && s.bank && s.bank.ious) || []).filter((x) => x.to === pid).reduce((n, x) => n + x.amount, 0);
export function bondProblem(s, pid, amount) {
  const p = player(s, pid);
  if (!limitedBank(s)) return 'The bank is unlimited in this game.';
  const sale = s.bank.sale;
  if (!sale || sale.left <= 0) return 'The bank is not selling bonds right now.';
  if (!p || p.bankrupt) return 'You are not in the game.';
  if (!Number.isInteger(amount) || amount < BOND_STEP || amount % BOND_STEP) return `Bonds come in steps of ${BOND_STEP.toLocaleString('en-IN')}.`;
  if (amount > sale.left) return `The bank is selling only ${sale.left.toLocaleString('en-IN')} more.`;
  if (p.cash < amount) return 'Not enough cash.';
  if ((s.debts || []).some((d) => d.from === pid)) return 'Pay what you owe first.';
  if (s.phase === 'auction') return 'Wait for the auction to finish.';
  return null;
}

// ---------- v0.4.5 loans between players ----------
export const PLOAN_MIN = 500;
export const PLOAN_MAX = 20000;
export const PLOAN_STEP = 100;
export const PLOAN_RATE_MAX = 30;
export const PLOAN_ROUNDS_MAX = 4;
export const PLOAN_OWED_MAX = 2; // player loans a borrower may owe at once
export const PLOAN_OUT_MAX = 3; // loans a lender may have out
export const PLOAN_ASKS_MAX = 3; // open requests on the table
export const PLOAN_REVISIONS = 3;
export const PLOAN_COUNTERS = 2;
export const PLOAN_LATE_PCT = 10;
// Flat interest, written as the total to pay back: 5,000 at 6% = 5,300; instalment = total / rounds, rounded up to 10.
export function ploanTerms(amount, rate, rounds) {
  const interest = Math.round((amount * rate) / 100 / 10) * 10;
  const total = amount + interest;
  const instalment = Math.ceil(total / Math.max(1, rounds) / 10) * 10;
  return { amount, rate, rounds, interest, total, instalment };
}
export const loansOwed = (s, pid) => ((s && s.loans) || []).filter((l) => l.borrower === pid);
export const loansOut = (s, pid) => ((s && s.loans) || []).filter((l) => l.lender === pid);
// v0.4.7: an ask, offer or loan pledges any number of companies: `collaterals: number[]` (empty = no pledge). Saves from
// v0.4.5/v0.4.6 carry one `collateral` (a square or null): migrateGame converts them, and every reader goes through
// pledgesOf, which also understands the old field, so an unconverted object still reads right.
export function pledgesOf(x) {
  if (!x || typeof x !== 'object') return [];
  if (Array.isArray(x.collaterals)) return x.collaterals;
  const c = x.collateral;
  return c === null || c === undefined || c === '' || !Number.isInteger(Number(c)) ? [] : [Number(c)];
}
// The pledged companies' names for text: "Zomato, Google" ('' for none).
export const pledgeNames = (theme, idxs) => (idxs || []).map((i) => (theme.squares[i] ? theme.squares[i].name : '?')).join(', ');
// Turn a loanAsk action's pledge fields into a list: `collaterals` (array), or the v0.4.5 single `collateral`.
// Bad input stays in the list (as NaN) so askProblem refuses it instead of it vanishing.
export function pledgeInput(a) {
  if (a && Array.isArray(a.collaterals)) return a.collaterals.map((v) => (v === null || v === '' ? NaN : Number(v)));
  const c = a ? a.collateral : null;
  return c === null || c === undefined || c === '' ? [] : [Number(c)];
}
// The lender an open loan pledges idx to (a company is in one open loan at most; one request per player keeps an open
// request from sharing a company with another one, and a request's pledges are checked again when it is signed).
export const pledgedTo = (s, idx) => { const l = ((s && s.loans) || []).find((x) => pledgesOf(x).includes(idx)); return l ? l.lender : null; };
export const creditOf = (p) => (p && p.credit) || { onTime: 0, late: 0, defaults: 0 };
// Can pid pledge idx for a player loan? (their company, not mortgaged, not pledged, no offices on its colour)
export function pledgeProblem(s, theme, pid, idx) {
  if (idx === null || idx === undefined) return null;
  const sq = theme.squares[idx];
  const pr = s.props[idx];
  if (!sq || !pr || pr.owner !== pid) return 'You do not own that company.';
  if (pr.mortgaged) return 'A mortgaged company cannot be pledged.';
  if (pledgedTo(s, idx)) return 'It is already pledged.';
  if (sq.type === 'property' && ownedInGroup(s, theme, pid, sq.group).some((i) => s.props[i].houses > 0)) return `Sell the offices on your ${theme.groups[sq.group].name} companies first.`;
  return null;
}
const owedTotal = (s, pid) => loanLeft(player(s, pid)) + loansOwed(s, pid).reduce((n, l) => n + l.balance, 0);
export function askProblem(s, theme, pid, amount, rounds, collaterals = []) {
  const p = player(s, pid);
  if (!ruleOn(s, 'playerLoans')) return 'Loans between players are off in this game.';
  if (!p || p.bankrupt) return 'You are not in the game.';
  if (!Number.isInteger(amount) || amount < PLOAN_MIN || amount > PLOAN_MAX || amount % PLOAN_STEP) return `Ask for ${PLOAN_MIN.toLocaleString('en-IN')} to ${PLOAN_MAX.toLocaleString('en-IN')}, in steps of ${PLOAN_STEP}.`;
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > PLOAN_ROUNDS_MAX) return `Pick 1 to ${PLOAN_ROUNDS_MAX} rounds.`;
  if ((s.loanAsks || []).some((a) => a.from === pid)) return 'You already have a request open.';
  if ((s.loanAsks || []).length >= PLOAN_ASKS_MAX) return `There are already ${PLOAN_ASKS_MAX} requests on the table. Wait for one to close.`;
  if (loansOwed(s, pid).length >= PLOAN_OWED_MAX) return `You already owe ${PLOAN_OWED_MAX} player loans. Repay one first.`;
  const inDebt = (s.debts || []).some((d) => d.from === pid);
  const alive = s.players.filter((x) => !x.bankrupt).length;
  if (!inDebt && Number.isFinite(p.lastAskTurn) && (s.turnNo || 0) - p.lastAskTurn < alive) return 'Your last request closed without a deal. Wait a round before asking again.';
  if (netWorth(s, theme, pid) <= 0) return 'Your net worth must be above zero to borrow.';
  return pledgesProblem(s, theme, pid, collaterals);
}
// Every pledge on a request (a list; a single square or null from an old caller also works): each passes pledgeProblem,
// none twice. The reason names the company when there is more than one.
export function pledgesProblem(s, theme, pid, collaterals) {
  const list = Array.isArray(collaterals) ? collaterals : collaterals === null || collaterals === undefined ? [] : [collaterals];
  if (list.length > theme.squares.length) return 'That is more companies than the board has.';
  if (new Set(list).size !== list.length) return 'Pledge each company once.';
  for (const idx of list) {
    if (!Number.isInteger(idx)) return 'Pick a company to pledge.';
    const why = pledgeProblem(s, theme, pid, idx);
    if (why) return list.length > 1 && theme.squares[idx] ? `${theme.squares[idx].name}: ${why}` : why;
  }
  return null;
}
// Can lender offer on this request (amount at rate)? Checked again when the loan is signed.
export function offerProblem(s, theme, lenderId, ask, amount, rate) {
  const q = player(s, lenderId);
  if (!ruleOn(s, 'playerLoans')) return 'Loans between players are off in this game.';
  if (!ask) return 'That request is closed.';
  if (!q || q.bankrupt) return 'You are not in the game.';
  if (ask.from === lenderId) return 'You cannot lend to yourself.';
  if (!Number.isInteger(rate) || rate < 0 || rate > PLOAN_RATE_MAX) return `Pick a rate from 0 to ${PLOAN_RATE_MAX}%.`;
  if (!Number.isInteger(amount) || amount < PLOAN_MIN || amount > ask.amount || amount % PLOAN_STEP) return `Offer ${PLOAN_MIN.toLocaleString('en-IN')} to ${ask.amount.toLocaleString('en-IN')}, in steps of ${PLOAN_STEP}.`;
  if (q.cash < amount) return 'Not enough cash to lend that.';
  if ((s.debts || []).some((d) => d.from === lenderId)) return 'Pay what you owe first.';
  if (loansOwed(s, lenderId).some((l) => l.lender === ask.from)) return 'You owe this player a loan: no lending back and forth.';
  if (loansOut(s, lenderId).length >= PLOAN_OUT_MAX) return `You already have ${PLOAN_OUT_MAX} loans out.`;
  return null;
}
// For the UI: the offers on a request, cheapest total first (ties: the earlier offer).
export function askOffers(s, askId) {
  return ((s && s.loanOffers) || []).filter((o) => o.ask === askId)
    .map((o) => ({ ...o, terms: ploanTerms(o.amount, o.rate, o.rounds) }))
    .sort((x, y) => x.rate - y.rate || x.terms.total - y.terms.total || x.id - y.id);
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
    bank: { houses: BANK_HOUSES, hotels: BANK_HOTELS, ...(st.limitedBank ? bankStartOf(theme, players.length) : {}) },
    loans: [], // v0.4.5 player loans: { id, lender, borrower, principal, rate, rounds, total, instalment, balance, overdue, missed, collaterals: [square], offset, signedTurn }
    loanAsks: [], // v0.4.5 open requests: { id, from, amount, rounds, collaterals: [square], openedTurn, answered: [pid], lastCall } (v0.4.7: a list of pledges)
    loanOffers: [], // v0.4.5 offers: { id, ask, lender, borrower, amount, rounds, rate, rev, revs, counters, counter: null | { rate }, collaterals: [square] }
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
    shares: [], // v0.4.6 invest: one entry per share { id, holder, square, price, turnNo }
    shareSeq: 0,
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
  // v0.4.5: a restored game keeps an unlimited bank and no player loans unless it was started with them
  if (s.settings.playerLoans === undefined) s.settings.playerLoans = false;
  if (s.settings.limitedBank === undefined) s.settings.limitedBank = false;
  if (s.settings.invest === undefined) s.settings.invest = false; // v0.4.6: a restored game does not invest unless switched on
  for (const k of ALL_RULE_KEYS) if (s.settings[k] === undefined) s.settings[k] = RULE_DEFAULT[k];
  s.settings.ipo = false; // v0.4.4: IPO is off for every game, restored ones included
  if (!Array.isArray(s.loans)) s.loans = [];
  if (!Array.isArray(s.loanAsks)) s.loanAsks = [];
  if (!Array.isArray(s.loanOffers)) s.loanOffers = [];
  // v0.4.7: one pledged company (`collateral`, a square or null) becomes a list (`collaterals`), on loans, requests and offers
  for (const x of [...s.loans, ...s.loanAsks, ...s.loanOffers]) {
    if (!x || typeof x !== 'object') continue;
    const list = pledgesOf(x).map(Number).filter((i) => Number.isInteger(i) && i >= 0);
    x.collaterals = [...new Set(list)];
    delete x.collateral;
  }
  if (!Array.isArray(s.shares)) s.shares = [];
  if (!Number.isFinite(s.shareSeq)) s.shareSeq = s.shares.reduce((n, x) => Math.max(n, x.id || 0), 0);
  if (!s.bank || typeof s.bank !== 'object') s.bank = { houses: BANK_HOUSES, hotels: BANK_HOTELS };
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
  // v0.4.5: player loans (owed to you from players still in, minus what you owe), bank IOUs and bonds you hold
  for (const l of s.loans || []) {
    if (l.borrower === pid) w -= l.balance;
    else if (l.lender === pid) { const b = player(s, l.borrower); if (b && !b.bankrupt) w += l.balance; }
  }
  w += iousHeld(s, pid) + bondsHeld(s, pid) + sharesWorth(s, pid);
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
// 2 Jan (founder 11637/11640): every debt says, in plain words, to whom and why. note = the exact cause
// (e.g. "rent for TCS"); old debts without a note fall back to the reason's words.
const DEBT_WHY = {
  rent: 'rent', cci: 'the CCI fair-rent rule (20% of a rent above 5,000)', tax: 'a tax square', wealthTax: 'the wealth tax', card: 'a Pivot or Funding card',
  fine: 'the fee to leave the Server Room', build: 'building', loan: 'the VC loan payment due at Launch Day', interest: 'the 10% interest on mortgaged companies taken over',
  ipo: 'an IPO payout', dividend: 'a share dividend', bounty: 'a bounty card', forfeit: 'leaving the game',
};
export function debtTo(s, d) {
  if (d && d.to) { const q = player(s, d.to); return q ? q.name : 'a player'; }
  return s.settings && s.settings.jackpot && !NO_POT.has(d && d.reason) && !bankBroke(s) ? 'the café pot' : 'the bank';
}
export const debtWhy = (d) => (d && (d.note || DEBT_WHY[d.reason])) || '';
function charge(s, theme, pid, amount, to = null, reason = '', note = '') {
  if (amount <= 0) return;
  const p = player(s, pid);
  if (p.cash >= amount && !s.debts.some((d) => d.from === pid)) {
    p.cash -= amount;
    if (to) player(s, to).cash += amount;
    else toBank(s, theme, amount, reason);
    fx(s, { kind: 'money', from: pid, to, amount });
  } else {
    const d = { from: pid, to, amount, reason, ...(note ? { note } : {}) };
    s.debts.push(d);
    const why = debtWhy(d);
    log(s, `${p.name} owes ${fmt(theme, amount)} to ${debtTo(s, d)}${why ? ` for ${why}` : ''} and must raise money.`, 'warn');
  }
}
// Money paid to the bank for these never goes into the café pot.
const NO_POT = new Set(['build', 'loan']);
// Money a player has already handed over, to the bank: the café pot when it is on (v0.4.5: not while the bank is
// broke or owes IOUs: then the pot pauses), else the bank's reserve (when the bank is limited).
function toBank(s, theme, amount, reason = '') {
  if (amount <= 0) return;
  if (s.settings.jackpot && !NO_POT.has(reason) && !bankBroke(s)) s.jackpot += amount;
  else bankReceive(s, theme, amount);
}
// The bank pays a player (salary, winnings, a VC loan). A limited bank pays what it has and the rest as an IOU.
function pay(s, pid, amount, theme = null, reason = 'bank') {
  if (amount <= 0) return;
  const p = player(s, pid);
  if (!limitedBank(s)) { p.cash += amount; fx(s, { kind: 'money', from: null, to: pid, amount }); return; }
  const b = s.bank;
  const cash = Math.max(0, Math.min(amount, b.reserve));
  const iou = amount - cash;
  if (cash > 0) { b.reserve -= cash; p.cash += cash; fx(s, { kind: 'money', from: null, to: pid, amount: cash }); }
  if (iou > 0) {
    b.iouSeq = (b.iouSeq || 0) + 1;
    b.ious = b.ious || [];
    b.ious.push({ id: b.iouSeq, to: pid, amount: iou, reason });
    const first = b.brokeSince == null;
    if (first) b.brokeSince = s.turnNo || 0;
    fx(s, { kind: 'bank', what: 'iou', pid, amount: iou });
    const f = (n) => (theme ? fmt(theme, n) : Number(n).toLocaleString('en-IN'));
    log(s, `${first ? 'The bank is broke. ' : ''}${p.name} gets ${cash > 0 ? `${f(cash)} cash and ` : ''}a ${f(iou)} IOU${reason && reason !== 'bank' ? ` for ${reason}` : ''}. The bank pays IOUs first when money comes back.`, 'bank');
    openBondSale(s, theme);
  }
}
// Always paid, even below zero (the founder's rule 10: swaps for something of value: mortgages, offices sold back).
function bankSwap(s, pid, amount) {
  if (amount <= 0) return;
  player(s, pid).cash += amount;
  if (limitedBank(s)) s.bank.reserve -= amount;
}
// Money into a limited bank: back to zero, then IOUs (oldest first), then up to the safety level, then bonds.
function bankReceive(s, theme, amount) {
  if (!limitedBank(s) || amount <= 0) return;
  s.bank.reserve += amount;
  settleBank(s, theme);
}
function settleBank(s, theme) {
  const b = s.bank;
  const f = (n) => (theme ? fmt(theme, n) : Number(n).toLocaleString('en-IN'));
  b.ious = b.ious || []; b.bonds = b.bonds || [];
  while (b.reserve > 0 && b.ious.length) {
    const x = b.ious[0];
    const part = Math.min(x.amount, b.reserve);
    b.reserve -= part;
    x.amount -= part;
    const q = player(s, x.to);
    if (q) { q.cash += part; fx(s, { kind: 'money', from: null, to: q.id, amount: part }); }
    if (x.amount <= 0) { b.ious.shift(); if (q) log(s, `The bank pays ${q.name}'s IOU.`, 'bank'); }
  }
  while (!b.ious.length && b.bonds.length && b.reserve > (b.safety || 0)) {
    const bd = b.bonds[0];
    const part = Math.min(bd.principal + bd.accrued, b.reserve - (b.safety || 0));
    b.reserve -= part;
    const fromInterest = Math.min(bd.accrued, part);
    bd.accrued -= fromInterest;
    bd.principal -= part - fromInterest;
    const q = player(s, bd.holder);
    if (q) { q.cash += part; fx(s, { kind: 'money', from: null, to: q.id, amount: part }); }
    if (bd.principal + bd.accrued <= 0) { b.bonds.shift(); if (q) log(s, `The bank repays ${q.name}'s bond in full (${f(part)} now).`, 'bank'); }
  }
  if (b.brokeSince != null && !b.ious.length && b.reserve > 0) {
    b.brokeSince = null;
    if (b.sale) b.sale = null;
    fx(s, { kind: 'bank', what: 'recovered', amount: b.reserve });
    log(s, `The bank has money again (${f(b.reserve)}).`, 'bank');
  }
}
// When the bank goes broke it sells bonds: the IOUs it owes plus its safety level, in steps of BOND_STEP. One sale at a time.
function openBondSale(s, theme) {
  const b = s.bank;
  if (b.sale && b.sale.left > 0) { b.sale.left = Math.max(b.sale.left, Math.ceil(bankOwes(s) / BOND_STEP) * BOND_STEP); return; }
  const left = Math.ceil((bankOwes(s) + (b.safety || 0)) / BOND_STEP) * BOND_STEP;
  b.sale = { left, rate: BOND_RATE, rounds: BOND_ROUNDS, opened: s.turnNo || 0 };
  fx(s, { kind: 'bank', what: 'broke', amount: bankOwes(s) });
  log(s, `Bank bonds on sale: lend the bank up to ${theme ? fmt(theme, left) : left} in steps of ${BOND_STEP.toLocaleString('en-IN')}, ${BOND_RATE}% a round for up to ${BOND_ROUNDS} rounds, repaid when it recovers.`, 'bank');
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
  const alive = activePlayers(s).length;
  for (const ask of (s.loanAsks || []).slice()) {
    if (s.turnNo - ask.openedTurn > alive) { closeAsk(s, ask); log(s, `${player(s, ask.from).name}'s loan request closed without a deal.`, 'loan'); }
  }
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
    pay(s, p.id, theme.salary * 2 + bonus, theme, 'salary');
    log(s, `${p.name} lands exactly on ${start}: double salary, ${fmt(theme, theme.salary * 2)}.${under}`, 'good');
  } else {
    pay(s, p.id, theme.salary + bonus, theme, 'salary');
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
      pay(s, p.id, total, theme, 'dividends');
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
    const io = !!p.loan.io && ruleOn(s, 'interestOnly') && (p.loan.ioRun || 0) < VC_IO_MAX;
    if (io) {
      // v0.4.5 interest only (the borrower's choice for this round): the interest share; what is left stays the same
      const due = vcInterestOf(p);
      p.loan.io = false;
      p.loan.ioRun = (p.loan.ioRun || 0) + 1;
      log(s, `${p.name} pays only the interest on the VC loan this round: ${fmt(theme, due)} (${fmt(theme, loanLeft(p))} still to repay${p.loan.ioRun >= VC_IO_MAX ? '; the full minimum is due next round' : ''}).`, 'bad');
      charge(s, theme, p.id, due, null, 'loan');
    } else {
      // v0.4.3: the minimum instalment per Launch Day (25% of the total to repay, or what is left)
      const left = loanLeft(p);
      const due = Math.min(left, p.loan.instalment || LOAN_INSTALMENT);
      const rest = left - due;
      if (rest > 0) { p.loan.left = rest; p.loan.io = false; p.loan.ioRun = 0; } else p.loan = null;
      log(s, `${p.name} pays a VC loan instalment: ${fmt(theme, due)}${rest > 0 ? ` (${fmt(theme, rest)} left)` : '. The loan is paid off'}.`, 'bad');
      if (due > 0) charge(s, theme, p.id, due, null, 'loan');
    }
  }
  playerLoanDay(s, theme, p);
  // v0.4.5: bank bonds earn simple interest at each of the holder's Launch Days (at most BOND_ROUNDS times)
  if (limitedBank(s)) {
    for (const bd of s.bank.bonds || []) {
      if (bd.holder !== p.id || (bd.accruals || 0) >= (bd.rounds || BOND_ROUNDS)) continue;
      bd.accrued += Math.round((bd.principal * bd.rate) / 100 / 10) * 10;
      bd.accruals = (bd.accruals || 0) + 1;
    }
  }
}

// v0.4.5 player loans at the borrower's Launch Day: the overdue first (unpaid again = default), then the instalment,
// each only if cash covers it in full (no debt is created); a miss adds a 10% late fee and marks the record.
function playerLoanDay(s, theme, p) {
  for (const l of (s.loans || []).filter((x) => x.borrower === p.id)) {
    if (!s.loans.includes(l)) continue;
    const lender = player(s, l.lender);
    const credit = (p.credit = p.credit || { onTime: 0, late: 0, defaults: 0 });
    if (l.overdue > 0) {
      if (p.cash >= l.overdue && !s.debts.some((d) => d.from === p.id)) {
        p.cash -= l.overdue; lender.cash += l.overdue; l.balance -= l.overdue;
        fx(s, { kind: 'money', from: p.id, to: lender.id, amount: l.overdue });
        log(s, `${p.name} pays the overdue ${fmt(theme, l.overdue)} on the loan from ${lender.name}.`, 'loan');
        l.overdue = 0; l.missed = 0;
        if (l.balance <= 0) { closeLoan(s, theme, l, 'repaid'); continue; }
      } else {
        defaultLoan(s, theme, l);
        continue;
      }
    }
    const due = Math.min(l.balance, l.instalment);
    if (p.cash >= due && !s.debts.some((d) => d.from === p.id)) {
      p.cash -= due; lender.cash += due; l.balance -= due;
      credit.onTime += 1;
      fx(s, { kind: 'money', from: p.id, to: lender.id, amount: due });
      log(s, `${p.name} pays ${lender.name} a loan instalment: ${fmt(theme, due)}${l.balance > 0 ? ` (${fmt(theme, l.balance)} left)` : '. The loan is paid off'}.`, 'loan');
      if (l.balance <= 0) closeLoan(s, theme, l, 'repaid');
    } else {
      const fee = Math.round((due * PLOAN_LATE_PCT) / 100 / 10) * 10;
      l.balance += fee;
      l.overdue = due + fee;
      l.missed = (l.missed || 0) + 1;
      credit.late += 1;
      fx(s, { kind: 'loan', what: 'missed', id: l.id, from: p.id, to: lender.id, amount: l.overdue });
      log(s, `${p.name} missed a ${fmt(theme, due)} payment to ${lender.name}: ${fmt(theme, l.overdue)} overdue (with a ${fmt(theme, fee)} late fee). Pay before the next ${theme.squares[0].name} or the loan defaults.`, 'warn');
    }
  }
}
function closeLoan(s, theme, l, why) {
  s.loans = (s.loans || []).filter((x) => x.id !== l.id);
  fx(s, { kind: 'loan', what: why, id: l.id, from: l.borrower, to: l.lender, amount: 0 });
}
// Two missed payments in a row: every pledged company the borrower still owns goes to the lender (the borrower's
// offices on its colour go back to the bank at half price first, cash to the borrower), the loan closes; with none
// left to take (unsecured, or every pledge gone), the balance becomes a debt.
function defaultLoan(s, theme, l) {
  const b = player(s, l.borrower);
  const lender = player(s, l.lender);
  b.credit = b.credit || { onTime: 0, late: 0, defaults: 0 };
  b.credit.defaults += 1;
  closeLoan(s, theme, l, 'default');
  const seized = pledgesOf(l).filter((i) => s.props[i] && s.props[i].owner === b.id);
  if (seized.length) {
    for (const idx of seized) {
      const sq = theme.squares[idx];
      if (sq.type === 'property') {
        for (const i of ownedInGroup(s, theme, b.id, sq.group)) {
          const pr = s.props[i];
          if (!pr.houses) continue;
          if (pr.houses === HOTEL) { s.bank.hotels += 1; bankSwap(s, b.id, Math.floor((theme.squares[i].house * 5) / 2)); }
          else { s.bank.houses += pr.houses; bankSwap(s, b.id, Math.floor((theme.squares[i].house * pr.houses) / 2)); }
          pr.houses = 0;
        }
      }
      s.props[idx].owner = lender.id;
    }
    fx(s, { kind: 'loan', what: 'seized', id: l.id, from: b.id, to: lender.id, amount: l.balance, square: seized[0], squares: seized });
    log(s, `${b.name}'s loan from ${lender.name} defaulted: the pledged ${pledgeNames(theme, seized)} ${seized.length === 1 ? 'goes' : 'go'} to ${lender.name} and the loan is closed.`, 'bad');
    dropStaleTrades(s, theme);
  } else {
    log(s, `${b.name}'s loan from ${lender.name} defaulted: the ${fmt(theme, l.balance)} left is now a debt to ${lender.name}.`, 'bad');
    s.debts.push({ from: b.id, to: lender.id, amount: l.balance, reason: 'loan' });
  }
}
// Rent a lender owes a borrower first pays that borrower's loans from this lender (offset on, overdue first, oldest
// loan first); the rest is paid in cash. Returns the cash still to charge.
function applyOffset(s, theme, payer, owner, rent) {
  if (rent <= 0 || !(s.loans || []).length) return rent;
  let left = rent;
  let used = 0;
  const mine = s.loans.filter((l) => l.lender === payer.id && l.borrower === owner.id && l.offset !== false)
    .sort((a, b) => (b.overdue > 0) - (a.overdue > 0) || a.id - b.id);
  for (const l of mine) {
    if (left <= 0) break;
    const take = Math.min(left, l.balance);
    l.balance -= take; left -= take; used += take;
    if (l.overdue > 0) { l.overdue = Math.max(0, l.overdue - take); if (!l.overdue) l.missed = 0; }
    if (l.balance <= 0) closeLoan(s, theme, l, 'repaid');
  }
  if (used > 0) {
    fx(s, { kind: 'loan', what: 'offset', from: owner.id, to: payer.id, amount: used });
    log(s, `${payer.name}'s ${fmt(theme, rent)} rent: ${fmt(theme, used)} clears ${owner.name}'s loan${left > 0 ? `, ${fmt(theme, left)} paid in cash` : ''}.`, 'loan');
  }
  return left;
}
function dropStaleTrades(s, theme) {
  s.trades = (s.trades || []).filter((x) => {
    try { sanitizeAssets(s, theme, x.from, x.give, x.to); sanitizeAssets(s, theme, x.to, x.get, x.from); return true; } catch { return false; }
  });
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

// ---------- v0.4.6 invest in companies ----------
// A company's value: its price + what its offices/HQ cost to build (an HQ is the 5th level).
export function companyValue(s, theme, idx) {
  const sq = theme.squares[idx];
  const pr = s.props[idx];
  if (!sq || !pr) return 0;
  return sq.price + (pr.houses || 0) * (sq.house || 0);
}
export const sharePrice = (s, theme, idx) => Math.round((companyValue(s, theme, idx) * INVEST_PCT) / 100 / 10) * 10;
export const shareSellValue = (sh) => Math.floor(((sh && sh.price) || 0) / 2);
export const sharesIn = (s, idx) => ((s && s.shares) || []).filter((x) => x.square === Number(idx));
export const sharesOf = (s, pid) => ((s && s.shares) || []).filter((x) => x.holder === pid);
export const shareCount = (s, pid, idx) => sharesIn(s, idx).filter((x) => x.holder === pid).length;
export const sharesWorth = (s, pid) => sharesOf(s, pid).reduce((n, x) => n + shareSellValue(x), 0);
// Does this company pay its shareholders now? An owner, at least 1 office or an HQ, not mortgaged.
export function sharesPaying(s, idx) {
  const pr = s && s.props && s.props[idx];
  return !!(pr && pr.owner && !pr.mortgaged && (pr.houses || 0) >= 1);
}
// One share's cut of a rent (after CCI, cap, mood): 2%, down to the nearest 10; at least 10 from a rent of 500.
export const dividendPerShare = (rent) => (rent >= DIVIDEND_MIN_RENT ? Math.max(10, Math.floor((rent * DIVIDEND_PCT) / 100 / 10) * 10) : 0);
// Who holds shares in idx, grouped: [{ holder, n, paid }] in the order they first bought.
export function shareholders(s, idx) {
  const rows = [];
  for (const x of sharesIn(s, idx)) {
    let r = rows.find((y) => y.holder === x.holder);
    if (!r) { r = { holder: x.holder, n: 0, paid: 0 }; rows.push(r); }
    r.n += 1; r.paid += x.price;
  }
  return rows;
}
// The dividends one rent pays: [{ holder, n, amount }] (the owner's own shares pay nothing).
export function dividendsFor(s, idx, rent) {
  if (!ruleOn(s, 'invest') || !sharesPaying(s, idx)) return [];
  const per = dividendPerShare(rent);
  if (per <= 0) return [];
  const owner = s.props[idx].owner;
  return shareholders(s, idx).filter((r) => r.holder !== owner && (player(s, r.holder) && !player(s, r.holder).bankrupt)).map((r) => ({ holder: r.holder, n: r.n, amount: per * r.n }));
}
// Can pid buy a share in idx now? Returns an error string or null.
export function investProblem(s, theme, pid, idx) {
  const p = player(s, pid);
  const sq = theme.squares[idx];
  const pr = s.props[idx];
  if (!ruleOn(s, 'invest')) return 'Investing is off in this game.';
  if (!p || p.bankrupt) return 'You are not in the game.';
  if (!sq || sq.type !== 'property' || !pr) return 'Only companies take investors.';
  if (!pr.owner) return 'Nobody owns this company yet.';
  if (pr.owner === pid) return 'You cannot invest in your own company.';
  if (pr.mortgaged) return 'A mortgaged company cannot take investors.';
  if ((pr.houses || 0) < 1) return 'The company needs at least 1 office or an HQ first.';
  // 2 Jan (founder 11636): any time, also on other players' turns; not during an auction or while you owe money
  if (s.phase === 'over') return 'The game is over.';
  if (s.phase === 'auction') return 'Wait for the auction to finish.';
  if ((s.debts || []).some((d) => d.from === pid)) return 'Pay what you owe first.';
  if (shareCount(s, pid, idx) >= SHARES_MAX) return `At most ${SHARES_MAX} shares per company.`;
  const price = sharePrice(s, theme, idx);
  if (p.cash < price) return `Not enough cash: a share costs ${fmt(theme, price)}.`;
  return null;
}
// Can pid sell a share in idx back to the bank now? Returns an error string or null.
export function sellShareProblem(s, theme, pid, idx) {
  const p = player(s, pid);
  if (!p || p.bankrupt) return 'You are not in the game.';
  const mine = sharesIn(s, idx).filter((x) => x.holder === pid);
  if (!mine.length) return 'You hold no shares in this company.';
  // 2 Jan (founder 11638): sell any time too (a player raising money may always sell)
  if (s.phase === 'over') return 'The game is over.';
  if (s.phase === 'auction') return 'Wait for the auction to finish.';
  const value = shareSellValue(mine[mine.length - 1]);
  if (limitedBank(s) && bankBroke(s)) return 'The bank is broke: it cannot buy shares back now.';
  if (limitedBank(s) && s.bank.reserve < value) return `The bank has only ${fmt(theme, Math.max(0, s.bank.reserve))}: it cannot buy this share back now.`;
  return null;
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
    bankReceive(s, theme, a.high);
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

// v0.4.6: the shareholders' cut of a rent, out of what the owner receives (the payer hands it to them directly, so a
// short payer owes it as a debt to the shareholder). A payer who holds shares in the company simply pays less.
function payDividends(s, theme, payer, idx, divs) {
  const sq = theme.squares[idx];
  for (const d of divs) {
    const q = player(s, d.holder);
    if (d.holder !== payer.id) charge(s, theme, payer.id, d.amount, d.holder, 'dividend', `their share dividend (2% per share) from the rent on ${sq.name}`);
    fx(s, { kind: 'dividend', pid: d.holder, square: idx, amount: d.amount, n: d.n });
    log(s, `Dividend: ${q.name} gets ${fmt(theme, d.amount)} from the rent on ${sq.name} (${d.n} ${d.n === 1 ? 'share' : 'shares'}).`, 'dividend');
  }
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
          const divs = dividendsFor(s, idx, rent - cut);
          log(s, `CCI fair-rent rule: ${fmt(theme, cut)} of that rent (${CCI_PCT}%) goes ${toPot ? 'into the café pot' : 'to the bank'}; ${owner.name} gets ${fmt(theme, rent - cut)}.`, 'cci');
          charge(s, theme, p.id, applyOffset(s, theme, p, owner, rent - cut - divs.reduce((n, d) => n + d.amount, 0)), owner.id, 'rent', `the rent on ${sq.name} (the ${fmt(theme, rent)} rent minus the ${CCI_PCT}% CCI share)`);
          payDividends(s, theme, p, idx, divs);
          charge(s, theme, p.id, cut, null, 'cci', `the ${CCI_PCT}% CCI share of the same ${fmt(theme, rent)} rent on ${sq.name}`);
          s.cci = { seq: s.seq + 1, turnNo: s.turnNo || 0, pid: p.id, owner: owner.id, square: idx, rent, cut, toPot };
          fx(s, { kind: 'cci', pid: p.id, owner: owner.id, square: idx, rent, cut, toPot });
        } else {
          const divs = dividendsFor(s, idx, rent);
          charge(s, theme, p.id, applyOffset(s, theme, p, owner, rent - divs.reduce((n, d) => n + d.amount, 0)), owner.id, 'rent', `the rent on ${sq.name}`);
          payDividends(s, theme, p, idx, divs);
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
      charge(s, theme, p.id, sq.amount, null, 'tax', `the ${sq.name} square`);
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
        p.cash += s.jackpot; // from the pot, not the bank
        fx(s, { kind: 'money', from: null, to: p.id, amount: s.jackpot });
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
    case 'collect': pay(s, p.id, card.amount, theme, 'card'); break;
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
    pay(s, p.id, UNICORN, theme, 'unicorn');
  }
}

function checkWinner(s, theme) {
  const alive = activePlayers(s);
  if (alive.length === 0) {
    // Everyone is out (only possible through removals): the game ends with no winner.
    s.phase = 'over';
    s.winner = null;
    s.auction = null; s.auctionQueue = []; s.debts = []; s.trades = []; s.loanAsks = []; s.loanOffers = [];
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
    s.loanAsks = []; s.loanOffers = [];
    fx(s, { kind: 'win', pid: alive[0].id });
    log(s, `${alive[0].name} wins Folonomy.`, 'good');
    return true;
  }
  return false;
}

// v0.4.5: a player going out settles their loans first. Pledged companies go to their lenders (offices on them back to
// the bank at half price, into the estate); loans they owe unsecured are lost; loans they gave pass to the player
// who takes the estate (cancelled if that is the borrower, or the bank); IOUs and bonds pass the same way; their
// requests and offers close.
function exitLoans(s, theme, p, creditor) {
  s.loanAsks = (s.loanAsks || []).filter((a) => a.from !== p.id);
  const asks = new Set(s.loanAsks.map((a) => a.id));
  s.loanOffers = (s.loanOffers || []).filter((o) => o.lender !== p.id && o.borrower !== p.id && asks.has(o.ask));
  for (const l of (s.loans || []).slice()) {
    if (l.borrower === p.id) {
      const taken = pledgesOf(l).filter((i) => s.props[i] && s.props[i].owner === p.id);
      for (const idx of taken) {
        const pr = s.props[idx];
        const sq = theme.squares[idx];
        if (pr.houses) {
          const back = pr.houses === HOTEL ? Math.floor((sq.house * 5) / 2) : Math.floor((sq.house * pr.houses) / 2);
          if (pr.houses === HOTEL) s.bank.hotels += 1; else s.bank.houses += pr.houses;
          pr.houses = 0;
          bankSwap(s, p.id, back);
        }
        pr.owner = l.lender;
      }
      if (taken.length) log(s, `${player(s, l.lender).name} takes the pledged ${pledgeNames(theme, taken)} from ${p.name}.`, 'loan');
      s.loans = s.loans.filter((x) => x.id !== l.id);
    } else if (l.lender === p.id) {
      if (creditor && creditor.id !== l.borrower) l.lender = creditor.id;
      else s.loans = s.loans.filter((x) => x.id !== l.id);
    }
  }
  if (limitedBank(s)) {
    const b = s.bank;
    if (creditor) {
      for (const x of b.ious || []) if (x.to === p.id) x.to = creditor.id;
      for (const x of b.bonds || []) if (x.holder === p.id) x.holder = creditor.id;
    } else {
      b.ious = (b.ious || []).filter((x) => x.to !== p.id);
      b.bonds = (b.bonds || []).filter((x) => x.holder !== p.id);
    }
  }
}

function goBankrupt(s, theme, pid) {
  const p = player(s, pid);
  // The estate goes to the first PLAYER this player owes (F7); debts to the bank alone send it to the bank.
  const debt = s.debts.find((d) => d.from === pid && d.to) || null;
  const creditor = debt ? player(s, debt.to) : null;
  const wasCurrent = current(s).id === pid;
  exitLoans(s, theme, p, creditor);
  // v0.4.6: shares the bankrupt player holds go to whoever takes the estate (vanish if the bank does)
  if (Array.isArray(s.shares)) {
    if (creditor) for (const x of s.shares) { if (x.holder === pid) x.holder = creditor.id; }
    else s.shares = s.shares.filter((x) => x.holder !== pid);
  }
  // Buildings go back to the bank at half price; that cash joins the estate.
  let cash = p.cash;
  const owned = [];
  theme.squares.forEach((sq, i) => {
    const pr = s.props[i];
    if (!pr || pr.owner !== pid) return;
    let back = 0;
    if (pr.houses === HOTEL) { s.bank.hotels += 1; back = Math.floor((sq.house * 5) / 2); }
    else if (pr.houses) { s.bank.houses += pr.houses; back = Math.floor((sq.house * pr.houses) / 2); }
    cash += back;
    if (back && limitedBank(s)) s.bank.reserve -= back; // always paid, even below zero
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
    bankReceive(s, theme, cash); // the estate's cash goes back to the bank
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
  const pl = pledgedTo(s, idx);
  if (pl) return `Pledged to ${player(s, pl)?.name || 'a lender'} until the loan is repaid.`;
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

function sanitizeAssets(s, theme, pid, input, to = null) {
  const a = input && typeof input === 'object' ? input : {};
  const p = player(s, pid);
  const cash = Math.max(0, Math.floor(Number(a.cash) || 0));
  if (cash > p.cash) fail(`${p.name} does not have that much cash.`);
  const props = [...new Set((Array.isArray(a.props) ? a.props : []).map(Number))];
  for (const i of props) {
    const sq = theme.squares[i];
    if (!sq || !s.props[i] || s.props[i].owner !== pid) fail(`${p.name} does not own that.`);
    if (sq.type === 'property' && ownedInGroup(s, theme, pid, sq.group).some((j) => s.props[j].houses > 0)) fail(`Sell the buildings on ${p.name}'s ${theme.groups[sq.group].name} companies before trading one.`);
    const pl = pledgedTo(s, i);
    if (pl && pl !== to) fail(`${sq.name} is pledged to ${player(s, pl)?.name || 'a lender'}: it can only go to them until the loan is repaid.`);
  }
  const cards = Math.max(0, Math.floor(Number(a.cards) || 0));
  if (cards > p.cards.length) fail(`${p.name} does not hold that many get-out cards.`);
  // v0.4.5: the lender's side may clear part or all of a loan the other player owes them
  const settle = [];
  for (const x of Array.isArray(a.settle) ? a.settle : []) {
    const amount = Math.floor(Number(x && x.amount) || 0);
    if (amount <= 0) continue;
    const l = (s.loans || []).find((y) => y.id === Number(x.loan));
    if (!l || l.lender !== pid || (to && l.borrower !== to)) fail('That loan is not between these two players any more.');
    if (amount > l.balance) fail(`Only ${l.balance.toLocaleString('en-IN')} is left on that loan.`);
    settle.push({ loan: l.id, amount });
  }
  return settle.length ? { cash, props, cards, settle } : { cash, props, cards };
}
function applySettle(s, theme, side, lender, borrower) {
  for (const x of side.settle || []) {
    const l = (s.loans || []).find((y) => y.id === x.loan);
    if (!l) continue;
    l.balance -= x.amount;
    if (l.overdue > 0) { l.overdue = Math.max(0, l.overdue - x.amount); if (!l.overdue) l.missed = 0; }
    log(s, `${borrower.name}'s trade clears ${fmt(theme, x.amount)} of the loan from ${lender.name}${l.balance > 0 ? ` (${fmt(theme, l.balance)} left)` : '. The loan is closed'}.`, 'loan');
    if (l.balance <= 0) closeLoan(s, theme, l, 'settled');
  }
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
          charge(s, theme, p.id, theme.jailFine, null, 'fine', `the ${feeName(theme)} to leave the Server Room (third try failed)`);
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
      toBank(s, theme, theme.jailFine, 'fine');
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
      bankReceive(s, theme, sq.price);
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
      s.auction = null; s.auctionQueue = []; s.debts = []; s.trades = []; s.loanAsks = []; s.loanOffers = [];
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
      bankReceive(s, theme, sq.house);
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
      bankSwap(s, p.id, got);
      log(s, `${p.name} sells ${levels > 1 ? `a hotel (${levels} levels)` : 'a building'} on ${sq.name} for ${fmt(theme, got)}.`);
      return;
    }
    case 'mortgage': {
      if (s.phase === 'auction' && !inAuction(s, p.id)) fail('Wait for the auction to finish.');
      const why = mortgageProblem(s, theme, p.id, sqI);
      if (why) fail(why);
      const sq = theme.squares[sqI];
      s.props[sqI].mortgaged = true;
      bankSwap(s, p.id, mortgageValue(sq));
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
      bankReceive(s, theme, unmortgageCost(sq));
      log(s, `${p.name} pays ${fmt(theme, unmortgageCost(sq))} to lift the mortgage on ${sq.name}.`);
      return;
    }
    case 'payDebt': {
      const d = s.debts[0];
      if (!d || d.from !== p.id) fail('You have no debt to pay right now.');
      if (p.cash < d.amount) fail(`You need ${fmt(theme, d.amount - p.cash)} more. Sell buildings or mortgage.`);
      p.cash -= d.amount;
      if (d.to) player(s, d.to).cash += d.amount;
      else toBank(s, theme, d.amount, d.reason);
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
      const give = sanitizeAssets(s, theme, p.id, a.give, other.id);
      const get = sanitizeAssets(s, theme, other.id, a.get, p.id);
      if (!give.cash && !give.props.length && !give.cards && !get.cash && !get.props.length && !get.cards && !give.settle && !get.settle) fail('The offer is empty.');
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
      const give = sanitizeAssets(s, theme, t.from, t.give, t.to);
      const get = sanitizeAssets(s, theme, t.to, t.get, t.from);
      const A = player(s, t.from);
      const B = player(s, t.to);
      const fee = (props) => props.reduce((n, i) => n + (s.props[i].mortgaged ? mortgageInterest(theme.squares[i]) : 0), 0);
      const feeA = fee(get.props);
      const feeB = fee(give.props);
      if (A.cash - give.cash + get.cash < feeA) fail(`${A.name} cannot cover the 10% interest on mortgaged properties.`);
      if (B.cash - get.cash + give.cash < feeB) fail(`${B.name} cannot cover the 10% interest on mortgaged properties.`);
      A.cash += get.cash - give.cash - feeA;
      B.cash += give.cash - get.cash - feeB;
      bankReceive(s, theme, feeA + feeB);
      applySettle(s, theme, give, A, B);
      applySettle(s, theme, get, B, A);
      for (const i of give.props) s.props[i].owner = B.id;
      for (const i of get.props) s.props[i].owner = A.id;
      for (let k = 0; k < give.cards; k++) B.cards.push(A.cards.shift());
      for (let k = 0; k < get.cards; k++) A.cards.push(B.cards.shift());
      s.trades = s.trades.filter((x) => x.id !== t.id);
      // Offers that relied on assets that just moved are dropped.
      dropStaleTrades(s, theme);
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
      dropStaleTrades(s, theme);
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
    case 'invest': {
      // v0.4.6: buy one share in another player's built company; the owner is paid at once
      const why = investProblem(s, theme, p.id, sqI);
      if (why) fail(why);
      const sq = theme.squares[sqI];
      const owner = player(s, s.props[sqI].owner);
      const price = sharePrice(s, theme, sqI);
      p.cash -= price;
      owner.cash += price;
      s.shares = s.shares || [];
      s.shareSeq = (s.shareSeq || 0) + 1;
      s.shares.push({ id: s.shareSeq, holder: p.id, square: sqI, price, turnNo: s.turnNo || 0 });
      const n = shareCount(s, p.id, sqI);
      fx(s, { kind: 'money', from: p.id, to: owner.id, amount: price });
      fx(s, { kind: 'invest', pid: p.id, owner: owner.id, square: sqI, amount: price, n });
      log(s, `${p.name} buys a share in ${sq.name} for ${fmt(theme, price)}, paid to ${owner.name}${n > 1 ? ` (${p.name} now holds ${n} shares)` : ''}.`, 'invest');
      return;
    }
    case 'sellShare': {
      // v0.4.6: sell one share back to the bank at half what was paid (the last one bought first)
      const why = sellShareProblem(s, theme, p.id, sqI);
      if (why) fail(why);
      const mine = sharesIn(s, sqI).filter((x) => x.holder === p.id);
      const sh = (a.share != null && mine.find((x) => x.id === Number(a.share))) || mine[mine.length - 1];
      const got = shareSellValue(sh);
      s.shares = s.shares.filter((x) => x.id !== sh.id);
      bankSwap(s, p.id, got);
      fx(s, { kind: 'money', from: null, to: p.id, amount: got });
      log(s, `${p.name} sells a share in ${theme.squares[sqI].name} back to the bank for ${fmt(theme, got)} (half of ${fmt(theme, sh.price)}).`, 'invest');
      return;
    }
    case 'takeLoan': {
      const amount = a.amount === undefined || a.amount === null ? LOAN : Math.floor(Number(a.amount));
      const why = loanProblem(s, p.id, amount, theme);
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
      pay(s, p.id, amount, theme, 'loan');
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
      bankReceive(s, theme, paid);
      const rest = left - paid;
      if (rest > 0) p.loan.left = rest; else p.loan = null;
      fx(s, { kind: 'money', from: p.id, to: null, amount: paid });
      log(s, `${p.name} repays ${fmt(theme, paid)} of the VC loan${rest > 0 ? ` (${fmt(theme, rest)} left)` : '. The loan is paid off'}.`, 'info');
      return;
    }
    case 'loanInterestOnly': {
      // v0.4.5: choose to pay only the interest share of the VC instalment at your next Launch Day (or undo it)
      if (!p.loan) fail('You have no VC loan.');
      if (!ruleOn(s, 'interestOnly')) fail('Interest-only rounds are off in this game.');
      const on = a.on !== false;
      if (on && (p.loan.ioRun || 0) >= VC_IO_MAX) fail(`You paid only the interest ${VC_IO_MAX} rounds in a row: the minimum is due this round.`);
      p.loan.io = on;
      log(s, on ? `${p.name} will pay only the interest (${fmt(theme, vcInterestOf(p))}) on the VC loan at the next ${theme.squares[0].name}.` : `${p.name} will pay the full VC minimum at the next ${theme.squares[0].name}.`, 'info');
      return;
    }
    case 'buyBond': {
      const amount = Math.floor(Number(a.amount));
      const why = bondProblem(s, p.id, amount);
      if (why) fail(why);
      const b = s.bank;
      p.cash -= amount;
      b.bondSeq = (b.bondSeq || 0) + 1;
      b.bonds.push({ id: b.bondSeq, holder: p.id, principal: amount, rate: b.sale.rate, rounds: b.sale.rounds || BOND_ROUNDS, accrued: 0, accruals: 0 });
      b.sale.left -= amount;
      fx(s, { kind: 'bank', what: 'bond', pid: p.id, amount });
      log(s, `${p.name} lends the bank ${fmt(theme, amount)} (a bond at ${b.sale.rate}% a round).`, 'bank');
      bankReceive(s, theme, amount);
      if (b.sale && b.sale.left <= 0) b.sale = null;
      return;
    }
    case 'loanAsk': {
      const amount = Math.floor(Number(a.amount));
      const rounds = Math.floor(Number(a.rounds || 2));
      const collaterals = pledgeInput(a); // v0.4.7: `collaterals` (a list); the v0.4.5 single `collateral` still works
      const why = askProblem(s, theme, p.id, amount, rounds, collaterals);
      if (why) fail(why);
      s.loanAskSeq = (s.loanAskSeq || 0) + 1;
      s.loanAsks.push({ id: s.loanAskSeq, from: p.id, amount, rounds, collaterals, openedTurn: s.turnNo || 0, answered: [], lastCall: false });
      p.askTurn = s.turnNo || 0;
      fx(s, { kind: 'loan', what: 'request', id: s.loanAskSeq, from: p.id, amount });
      log(s, `${p.name} asks the table for a loan of ${fmt(theme, amount)} for ${rounds} ${rounds === 1 ? 'round' : 'rounds'}${collaterals.length ? ` (${pledgeNames(theme, collaterals)} pledged)` : ''}.`, 'loan');
      return;
    }
    case 'loanCancel': {
      const ask = (s.loanAsks || []).find((x) => x.id === Number(a.ask));
      if (!ask || ask.from !== p.id) fail('That request is not open.');
      closeAsk(s, ask);
      log(s, `${p.name} withdraws the loan request.`, 'loan');
      return;
    }
    case 'loanPass': {
      const ask = (s.loanAsks || []).find((x) => x.id === Number(a.ask));
      if (!ask) fail('That request is closed.');
      if (ask.from === p.id) fail('That is your own request.');
      if (!ask.answered.includes(p.id)) ask.answered.push(p.id);
      return;
    }
    case 'loanOffer': {
      const ask = (s.loanAsks || []).find((x) => x.id === Number(a.ask));
      const amount = a.amount === undefined || a.amount === null ? (ask ? ask.amount : 0) : Math.floor(Number(a.amount));
      const rate = Math.floor(Number(a.rate));
      const why = offerProblem(s, theme, p.id, ask, amount, rate);
      if (why) fail(why);
      const old = s.loanOffers.find((o) => o.ask === ask.id && o.lender === p.id);
      if (old) {
        if ((old.revs || 0) >= PLOAN_REVISIONS) fail(`You can change an offer ${PLOAN_REVISIONS} times.`);
        old.amount = amount; old.rate = rate; old.rev += 1; old.revs = (old.revs || 0) + 1; old.counter = null;
      } else {
        s.loanOfferSeq = (s.loanOfferSeq || 0) + 1;
        s.loanOffers.push({ id: s.loanOfferSeq, ask: ask.id, lender: p.id, borrower: ask.from, amount, rounds: ask.rounds, rate, rev: 1, revs: 0, counters: 0, counter: null, collaterals: pledgesOf(ask).slice() });
      }
      if (!ask.answered.includes(p.id)) ask.answered.push(p.id);
      fx(s, { kind: 'loan', what: 'offer', id: ask.id, from: p.id, to: ask.from, amount });
      return;
    }
    case 'loanWithdraw':
    case 'loanDecline': {
      const o = (s.loanOffers || []).find((x) => x.id === Number(a.offer));
      if (!o) fail('That offer is closed.');
      if (a.type === 'loanWithdraw' ? o.lender !== p.id : o.borrower !== p.id) fail('That offer is not yours.');
      s.loanOffers = s.loanOffers.filter((x) => x.id !== o.id);
      return;
    }
    case 'loanCounter': {
      const o = (s.loanOffers || []).find((x) => x.id === Number(a.offer));
      if (!o || o.borrower !== p.id) fail('That offer is not for you.');
      const rate = Math.floor(Number(a.rate));
      if (o.counter) fail('Wait for the answer to your last counter.');
      if ((o.counters || 0) >= PLOAN_COUNTERS) fail(`You can counter an offer ${PLOAN_COUNTERS} times.`);
      if (!Number.isInteger(rate) || rate < 0 || rate >= o.rate) fail(`Ask for less than ${o.rate}%.`);
      o.counter = { rate };
      o.counters = (o.counters || 0) + 1;
      fx(s, { kind: 'loan', what: 'counter', id: o.id, from: p.id, to: o.lender, amount: o.amount });
      log(s, `${p.name} asks ${player(s, o.lender).name} for ${rate}% instead of ${o.rate}%.`, 'loan');
      return;
    }
    case 'loanCounterAnswer': {
      const o = (s.loanOffers || []).find((x) => x.id === Number(a.offer));
      if (!o || o.lender !== p.id || !o.counter) fail('There is no counter to answer.');
      if (!a.accept) { o.counter = null; log(s, `${p.name} keeps ${o.rate}%.`, 'loan'); return; }
      o.rate = o.counter.rate; o.counter = null; o.rev += 1;
      signLoan(s, theme, o);
      return;
    }
    case 'loanAccept': {
      const o = (s.loanOffers || []).find((x) => x.id === Number(a.offer));
      if (!o || o.borrower !== p.id) fail('That offer is closed.');
      if (a.rev !== undefined && Number(a.rev) !== o.rev) fail('The offer changed. Check the new terms.');
      signLoan(s, theme, o);
      return;
    }
    case 'loanRepay': {
      const l = (s.loans || []).find((x) => x.id === Number(a.loan));
      if (!l || l.borrower !== p.id) fail('You have no such loan.');
      if (s.phase === 'auction') fail('Wait for the auction to finish.');
      if (s.debts.some((d) => d.from === p.id)) fail('Pay what you owe first.');
      const amt = a.amount === undefined || a.amount === null ? l.balance : Math.floor(Number(a.amount));
      if (!Number.isFinite(amt) || amt <= 0) fail('Pick an amount to repay.');
      const paid = Math.min(amt, l.balance);
      if (p.cash < paid) fail(`You need ${fmt(theme, paid)} in cash to repay that.`);
      const lender = player(s, l.lender);
      p.cash -= paid; lender.cash += paid; l.balance -= paid;
      if (l.overdue > 0) { l.overdue = Math.max(0, l.overdue - paid); if (!l.overdue) l.missed = 0; }
      fx(s, { kind: 'money', from: p.id, to: lender.id, amount: paid });
      log(s, `${p.name} repays ${fmt(theme, paid)} of the loan from ${lender.name}${l.balance > 0 ? ` (${fmt(theme, l.balance)} left)` : '. The loan is paid off'}.`, 'loan');
      if (l.balance <= 0) closeLoan(s, theme, l, 'repaid');
      return;
    }
    case 'loanLastCall': {
      if (!system) fail('Only the room clock does that.');
      const ask = (s.loanAsks || []).find((x) => x.id === Number(a.ask));
      if (ask) ask.lastCall = true;
      return;
    }
    case 'loanExpire': {
      if (!system) fail('Only the room clock closes loan requests.');
      const ask = (s.loanAsks || []).find((x) => x.id === Number(a.ask));
      if (!ask) return;
      closeAsk(s, ask);
      log(s, `${player(s, ask.from).name}'s loan request closed without a deal.`, 'loan');
      return;
    }
    default:
      fail('Unknown action.');
  }
}

// v0.4.5: a request closes (withdrawn, expired, or signed): its offers go too; without a deal the borrower waits a round.
function closeAsk(s, ask, deal = false) {
  s.loanAsks = (s.loanAsks || []).filter((x) => x.id !== ask.id);
  s.loanOffers = (s.loanOffers || []).filter((o) => o.ask !== ask.id);
  const b = player(s, ask.from);
  if (b && !deal) b.lastAskTurn = s.turnNo || 0;
}
// Sign an offer: every limit is checked again, the money moves at once, the request and its other offers close.
// Can this offer be signed now (rate = the offer's, or a counter's)? Returns a reason or null.
export function signProblem(s, theme, o, rate = o.rate) {
  const ask = (s.loanAsks || []).find((x) => x.id === o.ask);
  const b = player(s, o.borrower);
  const lender = player(s, o.lender);
  if (!ask || !b || b.bankrupt) return 'That request is closed.';
  const why = offerProblem(s, theme, o.lender, ask, o.amount, rate);
  if (why) return why === 'Not enough cash to lend that.' ? `${lender.name} no longer has the cash for this loan.` : why;
  if (loansOwed(s, b.id).length >= PLOAN_OWED_MAX) return `${b.name} already owes ${PLOAN_OWED_MAX} player loans.`;
  const t = ploanTerms(o.amount, rate, o.rounds);
  const worth = netWorth(s, theme, b.id);
  const f = (n) => Number(n).toLocaleString('en-IN');
  if (owedTotal(s, b.id) + t.total > Math.max(0, worth)) return `Nobody borrows past what they own: ${b.name} would owe ${f(owedTotal(s, b.id) + t.total)} against a net worth of ${f(worth)}.`;
  for (const idx of pledgesOf(o)) {
    const bad = pledgeProblem(s, theme, b.id, idx);
    if (bad) return `The pledge of ${theme.squares[idx] ? theme.squares[idx].name : 'a company'} no longer works: ${bad}`;
  }
  return null;
}
function signLoan(s, theme, o) {
  const ask = (s.loanAsks || []).find((x) => x.id === o.ask);
  const b = player(s, o.borrower);
  const lender = player(s, o.lender);
  const why = signProblem(s, theme, o);
  if (why) fail(why);
  const t = ploanTerms(o.amount, o.rate, o.rounds);
  lender.cash -= t.amount;
  b.cash += t.amount;
  s.loanSeq = (s.loanSeq || 0) + 1;
  s.loans.push({
    id: s.loanSeq, lender: lender.id, borrower: b.id, principal: t.amount, rate: t.rate, rounds: t.rounds, total: t.total, instalment: t.instalment,
    balance: t.total, overdue: 0, missed: 0, collaterals: pledgesOf(o).slice(), offset: true, signedTurn: s.turnNo || 0,
  });
  closeAsk(s, ask, true);
  fx(s, { kind: 'money', from: lender.id, to: b.id, amount: t.amount });
  fx(s, { kind: 'loan', what: 'signed', id: s.loanSeq, from: lender.id, to: b.id, amount: t.amount });
  log(s, `${lender.name} lends ${b.name} ${fmt(theme, t.amount)} at ${t.rate}% for ${t.rounds} ${t.rounds === 1 ? 'round' : 'rounds'} (pays back ${fmt(theme, t.total)}, ${fmt(theme, t.instalment)} at each ${theme.squares[0].name}).`, 'loan');
}

// What the current player can do now (for the UI). The server still checks every action.
export function whoMustAct(s) {
  if (s.phase === 'over') return null;
  if (s.debts.length) return s.debts[0].from;
  if (s.phase === 'auction') return null;
  return current(s).id;
}
