// v0.4.7 (2 Jan 2027, the game owner): a borrower pledges SEVERAL companies on one request. Asks, offers and loans
// carry `collaterals: [square]`; every pledge is checked (owner, not mortgaged, not pledged, no offices, not twice);
// a default or a bankruptcy hands every pledged company the borrower still owns to the lender; a v0.4.5/v0.4.6 save
// with one `collateral` restores and plays on.
import { describe, it, expect } from 'vitest';
import THEME from '../shared/theme.js';
import {
  createGame, act, migrateGame, ALL_RULE_KEYS, pledgedTo, pledgesOf, pledgeNames, mortgageProblem, askProblem, signProblem,
} from '../shared/engine.js';
import { botAction } from '../shared/bot.js';

const dice = (...faces) => { let i = 0; return () => { const v = faces[i % faces.length]; i += 1; return (v - 0.5) / 6; }; };
const IDS = ['a', 'b', 'c', 'd'];
const OFF = Object.fromEntries(ALL_RULE_KEYS.map((k) => [k, false]));
const only = (...keys) => ({ ...OFF, jackpot: false, ...Object.fromEntries(keys.map((k) => [k, true])) });
const setup = (settings = only('playerLoans'), n = 3) => createGame({ players: IDS.slice(0, n).map((id) => ({ id, name: id.toUpperCase() })), settings, theme: THEME, rng: () => 0.3 });
const ok = (s, pid, a, rng = Math.random) => { const r = act(s, pid, a, THEME, rng); if (r.error) throw new Error(r.error); return r.state; };
const no = (s, pid, a, rng = Math.random) => act(s, pid, a, THEME, rng).error;
const P = (s, id) => s.players.find((p) => p.id === id);
const turnTo = (s, id) => { s.turn = s.players.findIndex((p) => p.id === id); s.phase = 'roll'; return s; };
const passLaunch = (s, id) => { turnTo(s, id); P(s, id).pos = 38; return ok(s, id, { type: 'roll' }, dice(1, 2)); };
const moneyOf = (g) => g.players.reduce((n, p) => n + p.cash, 0) + (g.jackpot || 0);

const ZOMATO = 9; // green, 1,850
const WIPRO = 3; // red, 2,550 (office 1,300)
const APPLE = 14; // yellow, 3,600
const name = (i) => THEME.squares[i].name;

// A owns Zomato and Wipro (and Apple) and asks for 5,000 over 2 rounds pledging Zomato and Wipro.
function asked(pledges = [ZOMATO, WIPRO]) {
  let s = setup();
  for (const i of [ZOMATO, WIPRO, APPLE]) s.props[i].owner = 'a';
  s = ok(s, 'a', { type: 'loanAsk', amount: 5000, rounds: 2, collaterals: pledges });
  return s;
}
// ... and B's 6% offer is accepted
function signed(pledges = [ZOMATO, WIPRO]) {
  let s = asked(pledges);
  s = ok(s, 'b', { type: 'loanOffer', ask: s.loanAsks[0].id, rate: 6 });
  s = ok(s, 'a', { type: 'loanAccept', offer: s.loanOffers[0].id, rev: s.loanOffers[0].rev });
  return s;
}

describe('v0.4.7 several pledges on one request', () => {
  it('ask with 2 pledges: stored as a list, the log names both, the offer carries both', () => {
    const s = asked();
    expect(s.loanAsks[0].collaterals).toEqual([ZOMATO, WIPRO]);
    expect(s.loanAsks[0]).not.toHaveProperty('collateral');
    expect(s.log.at(-1).text).toBe(`A asks the table for a loan of ${THEME.currency}5,000 for 2 rounds (${name(ZOMATO)}, ${name(WIPRO)} pledged).`);
    const t = ok(s, 'b', { type: 'loanOffer', ask: s.loanAsks[0].id, rate: 9 });
    expect(t.loanOffers[0].collaterals).toEqual([ZOMATO, WIPRO]);
    expect(t.loanOffers[0].collaterals).not.toBe(t.loanAsks[0].collaterals); // a copy, not the same array
    expect(pledgeNames(THEME, t.loanOffers[0].collaterals)).toBe(`${name(ZOMATO)}, ${name(WIPRO)}`);
  });
  it('accepting signs a loan pledging both: neither can be mortgaged or traded to a third player; repaid frees both', () => {
    const before = setup();
    let s = signed();
    expect(s.loans).toHaveLength(1);
    expect(s.loans[0].collaterals).toEqual([ZOMATO, WIPRO]);
    expect(P(s, 'a').cash).toBe(P(before, 'a').cash + 5000);
    expect([pledgedTo(s, ZOMATO), pledgedTo(s, WIPRO), pledgedTo(s, APPLE)]).toEqual(['b', 'b', null]);
    expect(mortgageProblem(s, THEME, 'a', ZOMATO)).toMatch(/Pledged to B/);
    expect(mortgageProblem(s, THEME, 'a', WIPRO)).toMatch(/Pledged to B/);
    expect(mortgageProblem(s, THEME, 'a', APPLE)).toBe(null);
    expect(no(s, 'a', { type: 'proposeTrade', to: 'c', give: { props: [WIPRO] }, get: {} })).toMatch(/pledged to B/);
    s = ok(s, 'a', { type: 'loanRepay', loan: s.loans[0].id });
    expect(s.loans).toHaveLength(0);
    expect([pledgedTo(s, ZOMATO), pledgedTo(s, WIPRO)]).toEqual([null, null]);
  });
  it('refusals: a company already pledged to an open loan, a duplicate, one not owned, one mortgaged, one with offices; each names the company', () => {
    let s = signed([ZOMATO]); // Zomato is pledged to B's loan
    expect(askProblem(s, THEME, 'a', 2000, 2, [WIPRO, ZOMATO])).toBe(`${name(ZOMATO)}: It is already pledged.`);
    expect(no(s, 'a', { type: 'loanAsk', amount: 2000, rounds: 2, collaterals: [WIPRO, ZOMATO] })).toBe(`${name(ZOMATO)}: It is already pledged.`);
    expect(no(s, 'a', { type: 'loanAsk', amount: 2000, rounds: 2, collaterals: [ZOMATO] })).toBe('It is already pledged.');
    expect(no(s, 'a', { type: 'loanAsk', amount: 2000, rounds: 2, collaterals: [WIPRO, WIPRO] })).toBe('Pledge each company once.');
    expect(no(s, 'a', { type: 'loanAsk', amount: 2000, rounds: 2, collaterals: [WIPRO, 1] })).toBe(`${name(1)}: You do not own that company.`);
    expect(no(s, 'a', { type: 'loanAsk', amount: 2000, rounds: 2, collaterals: [WIPRO, 'x'] })).toBe('Pick a company to pledge.');
    expect(no(s, 'a', { type: 'loanAsk', amount: 2000, rounds: 2, collaterals: [WIPRO, null] })).toBe('Pick a company to pledge.');
    s.props[APPLE].mortgaged = true;
    expect(no(s, 'a', { type: 'loanAsk', amount: 2000, rounds: 2, collaterals: [WIPRO, APPLE] })).toBe(`${name(APPLE)}: A mortgaged company cannot be pledged.`);
    s.props[APPLE].mortgaged = false; s.props[WIPRO].houses = 1;
    expect(no(s, 'a', { type: 'loanAsk', amount: 2000, rounds: 2, collaterals: [APPLE, WIPRO] })).toMatch(new RegExp(`^${name(WIPRO)}: Sell the offices`));
    s.props[WIPRO].houses = 0;
    expect(s.loanAsks).toHaveLength(0); // nothing was opened by the refusals
    s = ok(s, 'a', { type: 'loanAsk', amount: 2000, rounds: 2, collaterals: [WIPRO, APPLE] });
    expect(s.loanAsks[0].collaterals).toEqual([WIPRO, APPLE]);
    expect(no(s, 'a', { type: 'loanAsk', amount: 1000, rounds: 1, collaterals: [] })).toMatch(/already have a request/);
  });
  it('accept re-checks every pledge and says which one failed; nothing moves', () => {
    let s = asked();
    s = ok(s, 'b', { type: 'loanOffer', ask: s.loanAsks[0].id, rate: 6 });
    s.props[WIPRO].mortgaged = true; // mortgaged while the request was open
    const cash = s.players.map((p) => p.cash);
    expect(signProblem(s, THEME, s.loanOffers[0])).toBe(`The pledge of ${name(WIPRO)} no longer works: A mortgaged company cannot be pledged.`);
    expect(no(s, 'a', { type: 'loanAccept', offer: s.loanOffers[0].id })).toBe(`The pledge of ${name(WIPRO)} no longer works: A mortgaged company cannot be pledged.`);
    expect(s.loans).toHaveLength(0);
    expect(s.players.map((p) => p.cash)).toEqual(cash);
    s.props[WIPRO].mortgaged = false; s.props[ZOMATO].owner = 'c'; // sold on meanwhile
    expect(no(s, 'a', { type: 'loanAccept', offer: s.loanOffers[0].id })).toBe(`The pledge of ${name(ZOMATO)} no longer works: You do not own that company.`);
  });
  it('default (two missed payments) seizes BOTH pledged companies; offices on their colours go back at half price; one log line names both', () => {
    let s = signed();
    s.props[WIPRO].houses = 2; // built after signing
    const houses = s.bank.houses;
    P(s, 'a').cash = 0;
    s = passLaunch(s, 'a'); // salary 2,000 < 2,650: missed
    expect(s.loans[0].missed).toBe(1);
    P(s, 'a').cash = 0;
    const total = moneyOf(s);
    s = passLaunch(s, 'a');
    expect(s.loans).toHaveLength(0);
    expect(s.props[ZOMATO].owner).toBe('b');
    expect(s.props[WIPRO].owner).toBe('b');
    expect(s.props[WIPRO].houses).toBe(0);
    expect(s.props[APPLE].owner).toBe('a');
    expect(s.bank.houses).toBe(houses + 2);
    expect(s.debts.filter((d) => d.reason === 'loan')).toHaveLength(0); // secured: no debt on top
    expect(P(s, 'a').credit.defaults).toBe(1);
    expect(s.log.some((l) => l.text === `A's loan from B defaulted: the pledged ${name(ZOMATO)}, ${name(WIPRO)} go to B and the loan is closed.`)).toBe(true);
    const seized = s.fxList.find((f) => f.kind === 'loan' && f.what === 'seized');
    expect(seized).toMatchObject({ squares: [ZOMATO, WIPRO], square: ZOMATO, from: 'a', to: 'b' });
    // money: salary 2,000 and the office sale 1,300 came in from the bank; nothing else moved
    expect(moneyOf(s)).toBe(total + 2000 + 1300);
  });
  it('default when one pledge is gone: only the one still owned is taken; with none left the balance becomes a debt', () => {
    let s = signed();
    s.props[ZOMATO].owner = 'c'; // e.g. a hostile takeover
    P(s, 'a').cash = 0; s = passLaunch(s, 'a');
    P(s, 'a').cash = 0; s = passLaunch(s, 'a');
    expect(s.props[WIPRO].owner).toBe('b');
    expect(s.props[ZOMATO].owner).toBe('c');
    expect(s.log.some((l) => l.text === `A's loan from B defaulted: the pledged ${name(WIPRO)} goes to B and the loan is closed.`)).toBe(true);
    let t = signed();
    t.props[ZOMATO].owner = 'c'; t.props[WIPRO].owner = 'c';
    P(t, 'a').cash = 0; t = passLaunch(t, 'a');
    P(t, 'a').cash = 0; t = passLaunch(t, 'a');
    expect(t.debts[0]).toMatchObject({ from: 'a', to: 'b', reason: 'loan', amount: 5300 + 270 });
  });
  it('a borrower going bankrupt hands both pledged companies to the lender first, one log line', () => {
    let s = signed();
    s = ok(s, 'a', { type: 'resign' });
    expect(s.props[ZOMATO].owner).toBe('b');
    expect(s.props[WIPRO].owner).toBe('b');
    expect(s.loans).toHaveLength(0);
    expect(s.log.some((l) => l.text === `B takes the pledged ${name(ZOMATO)}, ${name(WIPRO)} from A.`)).toBe(true);
  });
  it('an empty list or no field = no pledge (a debt on default), as before', () => {
    let s = setup();
    s = ok(s, 'a', { type: 'loanAsk', amount: 2000, rounds: 1, collaterals: [] });
    expect(s.loanAsks[0].collaterals).toEqual([]);
    expect(s.log.at(-1).text).toBe(`A asks the table for a loan of ${THEME.currency}2,000 for 1 round.`);
    let t = setup();
    t = ok(t, 'a', { type: 'loanAsk', amount: 2000, rounds: 1 });
    expect(t.loanAsks[0].collaterals).toEqual([]);
  });
  it('computers lend on a 2-pledge request (a lower rate when the pledges cover the amount) and their own requests pledge nothing', () => {
    let s = asked();
    P(s, 'b').cash = 40000;
    const offer = botAction(s, THEME, 'b');
    expect(offer).toMatchObject({ type: 'loanOffer', ask: 1, amount: 5000 });
    let u = setup();
    for (const i of [ZOMATO, WIPRO, APPLE]) u.props[i].owner = 'a';
    u = ok(u, 'a', { type: 'loanAsk', amount: 5000, rounds: 2 });
    P(u, 'b').cash = 40000;
    const plain = botAction(u, THEME, 'b');
    expect(offer.rate).toBe(plain.rate); // 4,400 of pledges against 5,000 asked: no discount
    let v = setup();
    for (const i of [ZOMATO, WIPRO, APPLE]) v.props[i].owner = 'a';
    v = ok(v, 'a', { type: 'loanAsk', amount: 5000, rounds: 2, collaterals: [ZOMATO, APPLE] }); // 5,450 >= 5,000
    P(v, 'b').cash = 40000;
    expect(botAction(v, THEME, 'b').rate).toBe(plain.rate - 2);
    const w = ok(v, 'b', { type: 'loanOffer', ask: 1, rate: 7 });
    const accepted = ok(w, 'a', { type: 'loanAccept', offer: w.loanOffers[0].id });
    expect(accepted.loans[0].collaterals).toEqual([ZOMATO, APPLE]);
  });
});

describe('v0.4.7 restore of a v0.4.5/v0.4.6 save (one `collateral`)', () => {
  // A v0.4.6 game: a signed loan A <- B pledging Zomato, C's open request with no pledge and D's offer on it
  function oldSave() {
    let s = setup(only('playerLoans'), 4);
    s.props[ZOMATO].owner = 'a';
    s = ok(s, 'a', { type: 'loanAsk', amount: 5000, rounds: 2, collaterals: [ZOMATO] });
    s = ok(s, 'b', { type: 'loanOffer', ask: 1, rate: 6 });
    s = ok(s, 'a', { type: 'loanAccept', offer: s.loanOffers[0].id });
    s.props[WIPRO].owner = 'c';
    s = ok(s, 'c', { type: 'loanAsk', amount: 2000, rounds: 1, collaterals: [WIPRO] });
    s = ok(s, 'd', { type: 'loanOffer', ask: s.loanAsks[0].id, rate: 5 });
    const old = JSON.parse(JSON.stringify(s));
    for (const x of [...old.loans, ...old.loanAsks, ...old.loanOffers]) delete x.collaterals;
    old.loans[0].collateral = ZOMATO;
    old.loanAsks[0].collateral = WIPRO;
    old.loanOffers[0].collateral = WIPRO;
    return old;
  }
  it('migrateGame turns each `collateral` into `collaterals` (null = []), drops the old field, and is safe to run twice', () => {
    const s = oldSave();
    s.loanAsks.push({ ...s.loanAsks[0], id: 9, from: 'b', collateral: null });
    migrateGame(s, THEME);
    expect(s.loans[0].collaterals).toEqual([ZOMATO]);
    expect(s.loanAsks.map((a) => a.collaterals)).toEqual([[WIPRO], []]);
    expect(s.loanOffers[0].collaterals).toEqual([WIPRO]);
    for (const x of [...s.loans, ...s.loanAsks, ...s.loanOffers]) expect(x).not.toHaveProperty('collateral');
    const again = migrateGame(JSON.parse(JSON.stringify(s)), THEME);
    expect(again.loans).toEqual(s.loans);
    expect(again.loanAsks).toEqual(s.loanAsks);
    expect(s.themeVersion).toBe(THEME.version);
    expect(THEME.version).toBe(4);
  });
  it('after restore the old loan still holds its pledge, the old offer signs, and a default seizes the pledge', () => {
    let s = migrateGame(oldSave(), THEME);
    expect(pledgedTo(s, ZOMATO)).toBe('b');
    expect(mortgageProblem(s, THEME, 'a', ZOMATO)).toMatch(/Pledged to B/);
    s = ok(s, 'c', { type: 'loanAccept', offer: s.loanOffers[0].id });
    expect(s.loans[1].collaterals).toEqual([WIPRO]);
    expect(pledgedTo(s, WIPRO)).toBe('d');
    P(s, 'a').cash = 0; s = passLaunch(s, 'a');
    P(s, 'a').cash = 0; s = passLaunch(s, 'a');
    expect(s.props[ZOMATO].owner).toBe('b');
    expect(s.log.some((l) => l.text === `A's loan from B defaulted: the pledged ${name(ZOMATO)} goes to B and the loan is closed.`)).toBe(true);
  });
  it('even WITHOUT migrateGame an old object reads right (pledgesOf): pledge held, offer signs, default seizes', () => {
    let s = oldSave();
    expect(pledgesOf(s.loans[0])).toEqual([ZOMATO]);
    expect(pledgesOf({ collateral: null })).toEqual([]);
    expect(pledgesOf({})).toEqual([]);
    expect(pledgesOf(null)).toEqual([]);
    expect(pledgedTo(s, ZOMATO)).toBe('b');
    s = ok(s, 'c', { type: 'loanAccept', offer: s.loanOffers[0].id });
    expect(s.loans[1].collaterals).toEqual([WIPRO]);
    P(s, 'a').cash = 0; s = passLaunch(s, 'a');
    P(s, 'a').cash = 0; s = passLaunch(s, 'a');
    expect(s.props[ZOMATO].owner).toBe('b');
    expect(s.debts.filter((d) => d.from === 'a' && d.reason === 'loan')).toHaveLength(0);
  });
});
