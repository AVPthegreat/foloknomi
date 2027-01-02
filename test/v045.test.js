// v0.4.5 (1 Jan 2027, the founder's Telegram 11503, 11506, 11525, 11535-11539): loans between players, the VC loan's
// net-worth limit and interest-only rounds, the limited bank (reserve, IOUs, bonds), restore of v0.4.4 saves.
import { describe, it, expect } from 'vitest';
import THEME from '../shared/theme.js';
import {
  createGame, act, netWorth, migrateGame, defaultSettings, ALL_RULE_KEYS, MONEY_RULES, MONEY_KEYS,
  ploanTerms, vcCapOf, vcInterestOf, loanProblem, loanLeft, bankView, bankStartOf, askOffers, pledgedTo, mortgageProblem,
} from '../shared/engine.js';
import { botAction } from '../shared/bot.js';

const dice = (...faces) => { let i = 0; return () => { const v = faces[i % faces.length]; i += 1; return (v - 0.5) / 6; }; };
const IDS = ['a', 'b', 'c', 'd'];
const OFF = Object.fromEntries(ALL_RULE_KEYS.map((k) => [k, false]));
const only = (...keys) => ({ ...OFF, jackpot: false, ...Object.fromEntries(keys.map((k) => [k, true])) });
const setup = (settings = {}, n = 3) => createGame({ players: IDS.slice(0, n).map((id) => ({ id, name: id.toUpperCase() })), settings, theme: THEME, rng: () => 0.3 });
const ok = (s, pid, a, rng = Math.random) => { const r = act(s, pid, a, THEME, rng); if (r.error) throw new Error(r.error); return r.state; };
const no = (s, pid, a, rng = Math.random) => act(s, pid, a, THEME, rng).error;
const P = (s, id) => s.players.find((p) => p.id === id);
const turnTo = (s, id) => { s.turn = s.players.findIndex((p) => p.id === id); s.phase = 'roll'; return s; };
const companies = THEME.squares.map((q, i) => ({ ...q, i })).filter((q) => q.type === 'property');
const moneyOf = (g) => g.players.reduce((n, p) => n + p.cash, 0) + (g.jackpot || 0) + (Number.isFinite(g.bank.reserve) ? g.bank.reserve : 0);
// pass Launch Day with a 1+2 roll from 3 squares back (lands on square 0 exactly: no, lands on 0 = exact; use 38 + 3 = 1)
const passLaunch = (s, id) => { turnTo(s, id); P(s, id).pos = 38; return ok(s, id, { type: 'roll' }, dice(1, 2)); };

// a signed loan a <- b of 5,000 at 6% for 2 rounds (5,300 back, 2,650 each)
function signed(settings = only('playerLoans'), collaterals = []) {
  let s = setup(settings);
  s = ok(s, 'a', { type: 'loanAsk', amount: 5000, rounds: 2, collaterals });
  const ask = s.loanAsks[0];
  s = ok(s, 'b', { type: 'loanOffer', ask: ask.id, rate: 10 });
  s = ok(s, 'c', { type: 'loanOffer', ask: ask.id, rate: 8 });
  const offers = askOffers(s, ask.id);
  expect(offers.map((o) => o.lender)).toEqual(['c', 'b']); // cheapest first
  const bilal = offers.find((o) => o.lender === 'b');
  s = ok(s, 'a', { type: 'loanCounter', offer: bilal.id, rate: 5 });
  expect(no(s, 'a', { type: 'loanCounter', offer: bilal.id, rate: 4 })).toMatch(/Wait for the answer/);
  s = ok(s, 'b', { type: 'loanCounterAnswer', offer: bilal.id, accept: false });
  s = ok(s, 'a', { type: 'loanCounter', offer: bilal.id, rate: 6 });
  s = ok(s, 'b', { type: 'loanCounterAnswer', offer: bilal.id, accept: true });
  return s;
}

describe('v0.4.5 switches', () => {
  it('4 Loans and bank switches, all ON for new rooms; restored games: VC limit and interest-only ON, player loans and the limited bank OFF', () => {
    expect(MONEY_KEYS).toEqual(['vcCap', 'interestOnly', 'playerLoans', 'limitedBank']);
    expect(MONEY_RULES.every((r) => r.title && r.text && r.on)).toBe(true);
    const d = defaultSettings(THEME);
    expect(MONEY_KEYS.map((k) => d[k])).toEqual([true, true, true, true]);
    const g = setup(d, 4);
    expect(g.bank.reserve).toBe(20000); // 5,000 per player on the 2,000-salary board
    expect(g.bank.safety).toBe(5000);
    expect(bankStartOf(THEME, 2).reserve).toBe(15000); // the minimum
    const old = setup({}, 2);
    for (const k of MONEY_KEYS) delete old.settings[k];
    delete old.loans; delete old.loanAsks; delete old.loanOffers;
    old.bank = { houses: 30, hotels: 12 };
    migrateGame(old, THEME);
    expect([old.settings.vcCap, old.settings.interestOnly, old.settings.playerLoans, old.settings.limitedBank]).toEqual([true, true, false, false]);
    expect(old.loans).toEqual([]);
    expect(bankView(old).limited).toBe(false);
  });
});

describe('v0.4.5 player loans', () => {
  it('terms: flat interest, instalment rounded up to 10', () => {
    expect(ploanTerms(5000, 6, 2)).toMatchObject({ interest: 300, total: 5300, instalment: 2650 });
    expect(ploanTerms(4500, 10, 2)).toMatchObject({ total: 4950, instalment: 2480 });
  });
  it('request, offers side by side, counters (2 max), the counter accepted signs the loan; other offers close; money moves once', () => {
    const before = setup(only('playerLoans'));
    const s = signed();
    expect(s.loans).toHaveLength(1);
    expect(s.loans[0]).toMatchObject({ lender: 'b', borrower: 'a', principal: 5000, rate: 6, total: 5300, instalment: 2650, balance: 5300 });
    expect(s.loanAsks).toHaveLength(0);
    expect(s.loanOffers).toHaveLength(0);
    expect(P(s, 'a').cash).toBe(P(before, 'a').cash + 5000);
    expect(P(s, 'b').cash).toBe(P(before, 'b').cash - 5000);
    expect(s.log.at(-1).text).toMatch(/B lends A .*5,000 at 6% for 2 rounds/);
    expect(netWorth(s, THEME, 'a')).toBe(netWorth(before, THEME, 'a') + 5000 - 5300);
    expect(netWorth(s, THEME, 'b')).toBe(netWorth(before, THEME, 'b') - 5000 + 5300);
  });
  it('accept needs the current revision; limits: one request each, no loops, nobody borrows past net worth', () => {
    let s = setup(only('playerLoans'));
    s = ok(s, 'a', { type: 'loanAsk', amount: 5000, rounds: 2 });
    expect(no(s, 'a', { type: 'loanAsk', amount: 1000, rounds: 1 })).toMatch(/already have a request/);
    s = ok(s, 'b', { type: 'loanOffer', ask: 1, rate: 9 });
    s = ok(s, 'b', { type: 'loanOffer', ask: 1, rate: 7 }); // a revision
    const o = s.loanOffers[0];
    expect(o.rev).toBe(2);
    expect(no(s, 'a', { type: 'loanAccept', offer: o.id, rev: 1 })).toMatch(/offer changed/);
    s = ok(s, 'a', { type: 'loanAccept', offer: o.id, rev: 2 });
    // A owes B: B may not borrow from A (loop)
    s = ok(s, 'b', { type: 'loanAsk', amount: 1000, rounds: 1 });
    expect(no(s, 'a', { type: 'loanOffer', ask: s.loanAsks[0].id, rate: 5 })).toMatch(/back and forth/);
    // net worth cap
    let t = setup(only('playerLoans'));
    P(t, 'a').cash = 3000;
    t = ok(t, 'a', { type: 'loanAsk', amount: 5000, rounds: 2 });
    t = ok(t, 'b', { type: 'loanOffer', ask: 1, rate: 5 });
    expect(no(t, 'a', { type: 'loanAccept', offer: t.loanOffers[0].id })).toMatch(/borrows past what they own/);
  });
  it('pays at Launch Day; a miss adds a 10% fee; two misses = default; a pledged company goes to the lender', () => {
    const company = companies[2].i;
    let s = setup(only('playerLoans'));
    s.props[company].owner = 'a';
    s = ok(s, 'a', { type: 'loanAsk', amount: 5000, rounds: 2, collaterals: [company] });
    expect(s.loanAsks[0].collaterals).toEqual([company]);
    expect(pledgedTo(s, company)).toBe(null);
    s = ok(s, 'b', { type: 'loanOffer', ask: 1, rate: 6 });
    s = ok(s, 'a', { type: 'loanAccept', offer: s.loanOffers[0].id });
    expect(s.loans[0].collaterals).toEqual([company]);
    expect(pledgedTo(s, company)).toBe('b');
    expect(mortgageProblem(s, THEME, 'a', company)).toMatch(/Pledged to B/);
    s = passLaunch(s, 'a');
    expect(s.loans[0].balance).toBe(2650);
    expect(P(s, 'a').credit.onTime).toBe(1);
    P(s, 'a').cash = 0;
    s = passLaunch(s, 'a');
    // salary arrives first (2,000) but the 2,650 instalment is not covered: missed, fee 270
    expect(s.loans[0]).toMatchObject({ overdue: 2920, balance: 2920, missed: 1 });
    expect(P(s, 'a').credit.late).toBe(1);
    P(s, 'a').cash = 0;
    s = passLaunch(s, 'a');
    expect(s.loans).toHaveLength(0);
    expect(s.props[company].owner).toBe('b');
    expect(P(s, 'a').credit.defaults).toBe(1);
  });
  it('unsecured default: the balance becomes a debt to the lender', () => {
    let s = signed();
    P(s, 'a').cash = 0;
    s = passLaunch(s, 'a'); // 2,000 salary < 2,650: miss
    P(s, 'a').cash = 0;
    s = passLaunch(s, 'a');
    expect(s.loans).toHaveLength(0);
    expect(s.debts[0]).toMatchObject({ from: 'a', to: 'b', reason: 'loan', amount: 5300 + 270 });
  });
  it('rent offset: rent the lender owes the borrower pays the loan down first, the rest in cash', () => {
    let s = signed();
    const q = companies.find((c) => c.rent[5] > 6000 && c.i >= 4);
    s.props[q.i].owner = 'a'; s.props[q.i].houses = 5;
    turnTo(s, 'b'); P(s, 'b').pos = q.i - 3; P(s, 'b').cash = 50000;
    const cashA = P(s, 'a').cash; const cashB = P(s, 'b').cash;
    s = ok(s, 'b', { type: 'roll' }, dice(1, 2));
    const rent = q.rent[5];
    expect(s.loans).toHaveLength(0); // 5,300 cleared
    expect(P(s, 'a').cash).toBe(cashA + rent - 5300);
    expect(P(s, 'b').cash).toBe(cashB - (rent - 5300));
    expect(s.log.some((l) => /B's .* rent: .*5,300 clears A's loan/.test(l.text))).toBe(true);
  });
  it('repay any time (part or all); inside a trade the lender clears part of the loan', () => {
    let s = signed();
    s = ok(s, 'a', { type: 'loanRepay', loan: s.loans[0].id, amount: 1000 });
    expect(s.loans[0].balance).toBe(4300);
    const give = { cash: 0, props: [], cards: 0, settle: [{ loan: s.loans[0].id, amount: 2000 }] };
    expect(no(s, 'a', { type: 'proposeTrade', to: 'b', give, get: {} })).toMatch(/not between these two/); // not the lender's side
    s = ok(s, 'b', { type: 'proposeTrade', to: 'a', give, get: { cash: 500 } });
    s = ok(s, 'a', { type: 'acceptTrade', id: s.trades[0].id });
    expect(s.loans[0].balance).toBe(2300);
    s = ok(s, 'a', { type: 'loanRepay', loan: s.loans[0].id });
    expect(s.loans).toHaveLength(0);
  });
  it('the system clock closes a request without a deal; the borrower waits a round (unless in debt)', () => {
    let s = setup(only('playerLoans'));
    s = ok(s, 'a', { type: 'loanAsk', amount: 2000, rounds: 1 });
    expect(no(s, 'a', { type: 'loanExpire', ask: 1 })).toMatch(/room clock/);
    s = ok(s, '__system__', { type: 'loanLastCall', ask: 1 });
    expect(s.loanAsks[0].lastCall).toBe(true);
    s = ok(s, '__system__', { type: 'loanExpire', ask: 1 });
    expect(s.loanAsks).toHaveLength(0);
    expect(no(s, 'a', { type: 'loanAsk', amount: 2000, rounds: 1 })).toMatch(/Wait a round/);
  });
  it('computers lend from spare cash under the bank rate, and answer every request', () => {
    let s = setup(only('playerLoans'));
    P(s, 'b').cash = 40000; P(s, 'c').cash = 100;
    s = ok(s, 'a', { type: 'loanAsk', amount: 3000, rounds: 2 });
    const ab = botAction(s, THEME, 'b');
    expect(ab).toMatchObject({ type: 'loanOffer', ask: 1, amount: 3000 });
    expect(ab.rate).toBeLessThan(20);
    expect(botAction(s, THEME, 'c')).toMatchObject({ type: 'loanPass', ask: 1 });
  });
  it('a borrower going bankrupt: the pledged company goes to its lender first', () => {
    const company = companies[3].i;
    let s = setup(only('playerLoans'));
    s.props[company].owner = 'a';
    s = ok(s, 'a', { type: 'loanAsk', amount: 2000, rounds: 2, collateral: company }); // the v0.4.5 single field still works
    expect(s.loanAsks[0].collaterals).toEqual([company]);
    s = ok(s, 'b', { type: 'loanOffer', ask: 1, rate: 5 });
    s = ok(s, 'a', { type: 'loanAccept', offer: s.loanOffers[0].id });
    s = ok(s, 'a', { type: 'resign' });
    expect(s.props[company].owner).toBe('b');
    expect(s.loans).toHaveLength(0);
  });
});

describe('v0.4.5 VC loan: net-worth limit and interest only', () => {
  it('limit = 30% of net worth, at least 5,000 while net worth allows, at most 15,000', () => {
    const s = setup(only('vcLoan', 'vcCap'));
    P(s, 'a').cash = 12500;
    expect(vcCapOf(s, THEME, 'a')).toBe(5000); // 3,750 -> the 5,000 floor
    P(s, 'a').cash = 40000;
    expect(vcCapOf(s, THEME, 'a')).toBe(12000);
    expect(loanProblem(s, 'a', 15000, THEME)).toMatch(/up to 12,000/);
    expect(loanProblem(s, 'a', 10000, THEME)).toBe(null);
    P(s, 'a').cash = 90000;
    expect(vcCapOf(s, THEME, 'a')).toBe(15000);
    P(s, 'a').cash = 3000;
    expect(vcCapOf(s, THEME, 'a')).toBe(0);
    expect(no(s, 'a', { type: 'takeLoan', amount: 5000 })).toMatch(/30% of your net worth/);
    const off = setup(only('vcLoan'));
    P(off, 'a').cash = 3000;
    expect(no(off, 'a', { type: 'takeLoan', amount: 5000 })).toBeUndefined();
  });
  it('interest only: pays the interest share, what is left stays; at most 2 rounds in a row, then the minimum', () => {
    let s = setup(only('vcLoan', 'interestOnly'));
    P(s, 'a').cash = 50000;
    s = ok(s, 'a', { type: 'takeLoan', amount: 15000 });
    expect(P(s, 'a').loan).toMatchObject({ left: 18000, instalment: 4500 });
    expect(vcInterestOf(P(s, 'a'))).toBe(750);
    s = ok(s, 'a', { type: 'loanInterestOnly', on: true });
    let cash = P(s, 'a').cash;
    s = passLaunch(s, 'a');
    expect(loanLeft(P(s, 'a'))).toBe(18000);
    expect(P(s, 'a').cash).toBe(cash + 2000 - 750);
    s = ok(s, 'a', { type: 'loanInterestOnly', on: true });
    s = passLaunch(s, 'a');
    expect(P(s, 'a').loan.ioRun).toBe(2);
    expect(no(s, 'a', { type: 'loanInterestOnly', on: true })).toMatch(/2 rounds in a row/);
    cash = P(s, 'a').cash;
    s = passLaunch(s, 'a');
    expect(loanLeft(P(s, 'a'))).toBe(13500);
    expect(P(s, 'a').cash).toBe(cash + 2000 - 4500);
    expect(P(s, 'a').loan.ioRun).toBe(0);
  });
  it('a v0.4.4 open loan (15,000 -> 18,000, 13,500 left, 4,500 min) keeps working after migrateGame', () => {
    let s = setup({}, 3);
    for (const k of MONEY_KEYS) delete s.settings[k];
    delete s.loans; delete s.loanAsks; delete s.loanOffers; s.bank = { houses: 18, hotels: 5 };
    P(s, 'a').loan = { amount: 15000, repay: 18000, left: 13500, instalment: 4500, turnNo: 72 };
    migrateGame(s, THEME);
    expect(P(s, 'a').loan).toMatchObject({ left: 13500, instalment: 4500 });
    P(s, 'a').cash = 10000;
    s = passLaunch(s, 'a');
    expect(loanLeft(P(s, 'a'))).toBe(9000);
    s = ok(s, 'a', { type: 'repayLoan', amount: 500 });
    expect(loanLeft(P(s, 'a'))).toBe(8500);
  });
});

describe('v0.4.5 limited bank', () => {
  it('salary when the bank is short: the cash it has + an IOU; money coming in pays IOUs first; mortgages always paid', () => {
    let s = setup(only('limitedBank'), 2);
    s.bank.reserve = 800;
    const before = moneyOf(s);
    const cash = P(s, 'a').cash;
    s = passLaunch(s, 'a');
    expect(P(s, 'a').cash).toBe(cash + 800);
    expect(s.bank.reserve).toBe(0);
    expect(s.bank.ious).toEqual([expect.objectContaining({ to: 'a', amount: 1200, reason: 'salary' })]);
    expect(bankView(s)).toMatchObject({ state: 'broke', owes: 1200 });
    expect(s.bank.sale.left).toBeGreaterThanOrEqual(2000);
    // a mortgage is paid even with an empty bank (overdrawn)
    const q = companies[0].i;
    s.props[q].owner = 'b';
    s = ok(s, 'b', { type: 'mortgage', square: q });
    expect(s.bank.reserve).toBeLessThan(0);
    // money coming in: back to zero first, then the IOU
    P(s, 'b').cash = 50000;
    const m1 = moneyOf(s);
    const cashA = P(s, 'a').cash;
    s = ok(s, 'b', { type: 'unmortgage', square: q });
    expect(s.bank.reserve).toBeGreaterThanOrEqual(0); // the overdraft is covered first
    const big = companies.find((c) => c.price >= 3000 && !s.props[c.i].owner).i;
    turnTo(s, 'b'); s.phase = 'buy'; s.pendingBuy = big;
    s = ok(s, 'b', { type: 'buy' });
    expect(s.bank.ious).toHaveLength(0);
    expect(P(s, 'a').cash).toBe(cashA + 1200);
    expect(moneyOf(s)).toBe(m1); // nothing created or lost
    expect(before).toBeGreaterThan(0);
  });
  it('bonds: buy in steps of 1,000 while the bank is broke; interest at the holder\'s Launch Days; repaid when the bank recovers', () => {
    let s = setup(only('limitedBank'), 2);
    s.bank.reserve = 0;
    s = passLaunch(s, 'a'); // broke: IOU 2,000, a bond sale opens
    expect(no(s, 'b', { type: 'buyBond', amount: 1500 })).toMatch(/steps of 1,000/);
    s = ok(s, 'b', { type: 'buyBond', amount: 3000 });
    expect(s.bank.ious).toHaveLength(0); // the bond money paid A's IOU at once
    expect(s.bank.bonds[0]).toMatchObject({ holder: 'b', principal: 3000, rate: 8 });
    expect(netWorth(s, THEME, 'b')).toBeGreaterThan(0);
    s = passLaunch(s, 'b');
    expect(s.bank.bonds[0].accrued).toBe(240);
    const cashB = P(s, 'b').cash;
    // a big purchase refills the bank above safety: the bond is repaid with its interest
    const q = companies.find((c) => c.price >= 3000).i;
    turnTo(s, 'a'); s.phase = 'buy'; s.pendingBuy = q; P(s, 'a').cash = 100000;
    s.bank.reserve = s.bank.safety; s.bank.ious = []; // at the safety level, nothing owed
    s = ok(s, 'a', { type: 'buy' });
    expect(s.bank.bonds).toHaveLength(0);
    expect(P(s, 'b').cash).toBe(cashB + 3240);
  });
  it('the café pot pauses while the bank is broke (taxes go to the bank)', () => {
    let s = setup({ ...only('limitedBank'), jackpot: true }, 2);
    s.bank.reserve = 0; s.bank.ious = [{ id: 1, to: 'b', amount: 5000, reason: 'salary' }];
    const tax = THEME.squares.findIndex((q) => q.type === 'tax');
    turnTo(s, 'a'); P(s, 'a').pos = tax - 3;
    const pot = s.jackpot;
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    expect(s.jackpot).toBe(pot);
    expect(s.bank.ious[0].amount).toBe(5000 - THEME.squares[tax].amount);
  });
  it('the VC loan needs the reserve above safety', () => {
    const s = setup({ ...only('vcLoan', 'limitedBank') }, 2);
    s.bank.reserve = 8000;
    expect(loanProblem(s, 'a', 5000, THEME)).toMatch(/bank is short/);
  });
  it('conservation over computer games: reserve + all cash + pot never changes; every game ends', () => {
    const seeded = (seed) => { let t = seed >>> 0; return () => { t += 0x6d2b79f5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; };
    let signedLoans = 0;
    for (const seed of [11, 12, 13]) {
      const rng = seeded(seed);
      let s = createGame({ players: IDS.map((id) => ({ id, name: id })), settings: defaultSettings(THEME), theme: THEME, rng });
      const m0 = moneyOf(s);
      let steps = 0;
      while (s.phase !== 'over' && steps < 30000) {
        steps += 1;
        let moved = false;
        for (const p of s.players) {
          const a = botAction(s, THEME, p.id, new Set(IDS));
          if (!a) continue;
          const r = act(s, p.id, a, THEME, rng);
          expect(r.error).toBeUndefined();
          s = r.state;
          signedLoans += (s.fxList || []).filter((f) => f.kind === 'loan' && f.what === 'signed').length;
          expect(moneyOf(s)).toBe(m0);
          moved = true; break;
        }
        if (!moved) s = act(s, '__system__', { type: 'auctionClose' }, THEME, rng).state;
      }
      expect(s.phase).toBe('over');
    }
    expect(signedLoans).toBeGreaterThan(0);
  }, 60000);
});
