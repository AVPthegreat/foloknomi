// v0.4.3 (1 Jan 2027, the founder's list): Fair play catch-up rules, the bankruptcy hand-over (Keep inherited mortgages),
// restore migration, the hand-over card data and the rules sheet sections.
import { describe, it, expect } from 'vitest';
import THEME from '../shared/theme.js';
import {
  createGame, act, rentFor, netWorth, migrateGame, RULE_KEYS, FAIR_KEYS, FAIR_RULES, ALL_RULE_KEYS, defaultSettings, cleanSettings,
  CCI_OVER, RENT_CAP, wealthRanks, wealthTaxOf, cciCut, mortgageInterest, unmortgageCost, boycotted,
  LOAN, LOAN_REPAY, LOAN_INSTALMENT, loanLeft, debtTo, debtWhy,
} from '../shared/engine.js';
import { botAction } from '../shared/bot.js';
import { handoverCard, handoverSummary, cciSummary, boycottBadges, rulesTextSections } from '../client/src/game/fairData.js';

const dice = (...faces) => { let i = 0; return () => { const v = faces[i % faces.length]; i += 1; return (v - 0.5) / 6; }; };
const IDS = ['a', 'b', 'c', 'd'];
const OFF = Object.fromEntries(ALL_RULE_KEYS.map((k) => [k, false]));
const only = (...keys) => ({ ...OFF, jackpot: false, ...Object.fromEntries(keys.map((k) => [k, true])) });
const setup = (settings = {}, n = 2) => createGame({ players: IDS.slice(0, n).map((id) => ({ id, name: id.toUpperCase() })), settings, theme: THEME, rng: () => 0.3 });
const ok = (s, pid, a, rng = Math.random) => { const r = act(s, pid, a, THEME, rng); if (r.error) throw new Error(r.error); return r.state; };
const no = (s, pid, a, rng = Math.random) => act(s, pid, a, THEME, rng).error;
const P = (s, id) => s.players.find((p) => p.id === id);
const turnTo = (s, id) => { s.turn = s.players.findIndex((p) => p.id === id); s.phase = 'roll'; return s; };
const companies = THEME.squares.map((q, i) => ({ ...q, i })).filter((q) => q.type === 'property');
const money = (n) => `${THEME.currency}${Number(n).toLocaleString('en-IN')}`;
// A company with a given rent at a given office level; lands player `pid` on it from 2 squares back (roll 1+1 is snake
// eyes, so use 1+2 from 3 back). Returns the landing state.
function landOnRent(settings, { houses = 5, minRent = 0, maxRent = Infinity } = {}) {
  const q = companies.find((c) => c.rent[houses] > minRent && c.rent[houses] <= maxRent && c.i >= 4);
  let s = turnTo(setup(settings), 'a');
  s.props[q.i].owner = 'b'; s.props[q.i].houses = houses;
  P(s, 'a').pos = q.i - 3; P(s, 'a').cash = 100000;
  return { s: ok(s, 'a', { type: 'roll' }, dice(1, 2)), q, rent: q.rent[houses] };
}

describe('v0.4.3 Fair play settings', () => {
  it('6 Fair play switches: CCI, underdog, wealth tax, keep mortgages ON; rent cap, boycott OFF; the 7 listed startup rules (v0.4.4: IPO hidden); theme v4', () => {
    expect(RULE_KEYS).toHaveLength(7);
    expect(FAIR_KEYS).toEqual(['cci', 'underdog', 'wealthTax', 'rentCap', 'boycott', 'keepMortgages']);
    expect(FAIR_RULES.every((r) => r.title && r.text)).toBe(true);
    const d = defaultSettings(THEME);
    expect([d.cci, d.underdog, d.wealthTax, d.keepMortgages]).toEqual([true, true, true, true]);
    expect([d.rentCap, d.boycott]).toEqual([false, false]);
    const c = cleanSettings({ rentCap: 1, cci: 0 }, d);
    expect(c.rentCap).toBe(true); expect(c.cci).toBe(false); expect(c.wealthTax).toBe(true);
    expect(THEME.version).toBe(4);
  });
  it('a restored v0.4.2 game gets CCI, underdog, wealth tax and keep mortgages ON, rent cap and boycott OFF; safe to run twice', () => {
    const s = setup();
    for (const k of FAIR_KEYS) delete s.settings[k];
    for (const p of s.players) delete p.boycott;
    delete s.boycotts; delete s.cci; delete s.handover;
    const m = migrateGame(s, THEME);
    expect(m.settings).toMatchObject({ cci: true, underdog: true, wealthTax: true, keepMortgages: true, rentCap: false, boycott: false });
    expect(m.boycotts).toEqual({}); expect(m.cci).toBe(null); expect(m.handover).toBe(null);
    expect(m.players.every((p) => p.boycott === null)).toBe(true);
    expect(migrateGame(structuredClone(m), THEME)).toEqual(m);
  });
});

describe('CCI fair-rent rule', () => {
  it('a rent above 5,000: 20% (to 10) into the café pot, the owner gets the rest; logged; centre note', () => {
    const { s, q, rent } = landOnRent({ ...only('cci'), jackpot: true }, { minRent: CCI_OVER });
    const cut = cciCut(rent);
    expect(cut).toBe(Math.round(rent * 0.2 / 10) * 10);
    expect(P(s, 'b').cash).toBe(THEME.startingCash + rent - cut);
    expect(s.jackpot).toBe(cut);
    expect(s.cci).toMatchObject({ pid: 'a', owner: 'b', square: q.i, rent, cut, toPot: true });
    expect(s.log.some((l) => l.kind === 'cci' && l.text.includes(`${money(cut)} of that rent (20%) goes into the café pot`))).toBe(true);
    const note = cciSummary(s, 'a');
    expect(note.text).toContain(`${money(cut)} (20%) of the ${money(rent)} rent you paid for ${q.name} went into the café pot`);
  });
  it('the pot off: the cut goes to the bank; a rent of 5,000 or less is untouched; rule off: untouched', () => {
    let { s, rent } = landOnRent(only('cci'), { minRent: CCI_OVER });
    expect(P(s, 'b').cash).toBe(THEME.startingCash + rent - cciCut(rent)); expect(s.jackpot).toBe(0);
    ({ s, rent } = landOnRent({ ...only('cci'), jackpot: true }, { houses: 1, maxRent: CCI_OVER }));
    expect(P(s, 'b').cash).toBe(THEME.startingCash + rent); expect(s.cci).toBe(null);
    ({ s, rent } = landOnRent({ ...OFF, jackpot: true }, { minRent: CCI_OVER }));
    expect(P(s, 'b').cash).toBe(THEME.startingCash + rent); expect(s.jackpot).toBe(0);
  });
  it('a payer short of cash owes both parts as debts; paying them puts the cut in the pot', () => {
    const q = companies.find((c) => c.rent[5] > CCI_OVER && c.i >= 4);
    let s = turnTo(setup({ ...only('cci'), jackpot: true }), 'a');
    s.props[q.i].owner = 'b'; s.props[q.i].houses = 5; P(s, 'a').pos = q.i - 3; P(s, 'a').cash = 10;
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    expect(s.debts.map((d) => [d.to, d.reason])).toEqual([['b', 'rent'], [null, 'cci']]);
    // 2 Jan (founder 11637/11640): each debt says to whom and why, and the CCI line comes before the owe lines
    expect(debtTo(s, s.debts[0])).toBe('B'); expect(debtWhy(s.debts[0])).toContain(`the rent on ${q.name}`);
    expect(debtTo(s, s.debts[1])).toBe('the café pot');
    expect(debtWhy(s.debts[1])).toContain(`CCI share of the same ${money(q.rent[5])} rent on ${q.name}`);
    const owes = s.log.filter((l) => l.kind === 'warn').map((l) => l.text);
    expect(owes.at(-1)).toContain('to the café pot for the 20% CCI share');
    expect(s.log.findIndex((l) => l.kind === 'cci')).toBeLessThan(s.log.findIndex((l) => l.kind === 'warn'));
    expect(debtTo({ ...s, settings: { ...s.settings, jackpot: false } }, s.debts[1])).toBe('the bank');
    expect(debtWhy({ from: 'a', to: null, amount: 5, reason: 'fine' })).toContain('Server Room');
    P(s, 'a').cash = 100000;
    s = ok(s, 'a', { type: 'payDebt' }); s = ok(s, 'a', { type: 'payDebt' });
    expect(s.jackpot).toBe(cciCut(q.rent[5]));
  });
});

describe('Underdog salary and wealth tax (Launch Day)', () => {
  const rich = (s, id) => { s.props[companies[0].i].owner = id; s.props[companies[1].i].owner = id; return s; };
  it('the poorest player gets 1.5x salary; the richest pays 5% of net worth (to 10) into the pot', () => {
    let s = rich(turnTo(setup({ ...only('underdog', 'wealthTax'), jackpot: true }, 3), 'c'), 'a');
    P(s, 'b').cash -= 1000; // b is poorest, a richest, c in between
    P(s, 'b').pos = 37; s = turnTo(s, 'b');
    let cash = P(s, 'b').cash;
    s = ok(s, 'b', { type: 'roll' }, dice(2, 3)); // 37 -> 2, passes Launch Day
    const landed = THEME.squares[2];
    if (landed.type !== 'property') expect(P(s, 'b').cash - cash).toBeGreaterThanOrEqual(THEME.salary * 1.5 - 5000);
    expect(s.log.some((l) => /Underdog salary \(lowest net worth\): \+₹1,000, 1\.5x\./.test(l.text))).toBe(true);
    // the richest passes: wealth tax
    s = turnTo(s, 'a'); P(s, 'a').pos = 37;
    const worth = netWorth(s, THEME, 'a');
    const pot = s.jackpot; cash = P(s, 'a').cash;
    s = ok(s, 'a', { type: 'roll' }, dice(1, 4)); // 37 -> 2
    const tax = wealthTaxOf(worth);
    expect(tax).toBe(Math.round(worth * 0.05 / 10) * 10);
    expect(s.log.some((l) => l.text === `Wealth tax: A is the richest player (net worth ${money(worth)}) and pays 5%, ${money(tax)}, into the café pot.`)).toBe(true);
    expect(s.jackpot - pot).toBeGreaterThanOrEqual(tax);
    expect(P(s, 'a').cash).toBeLessThanOrEqual(cash + THEME.salary - tax);
  });
  it('ties: all tied are poorest; everyone level: nobody is poorest or richest; the pot off: tax to the bank', () => {
    const s = setup(only('underdog', 'wealthTax'), 3);
    expect(wealthRanks(s, THEME)).toMatchObject({ poorest: [], richest: [] });
    s.props[companies[0].i].owner = 'a';
    const r = wealthRanks(s, THEME);
    expect(r.poorest.sort()).toEqual(['b', 'c']); expect(r.richest).toEqual(['a']);
    let t = turnTo(structuredClone(s), 'a'); P(t, 'a').pos = 35; P(t, 'a').cash = 50000;
    const worth = netWorth(t, THEME, 'a');
    t = ok(t, 'a', { type: 'roll' }, dice(2, 3)); // 35 -> 0 exactly
    expect(t.jackpot).toBe(0);
    expect(t.log.some((l) => l.text.includes(`pays 5%, ${money(wealthTaxOf(worth))}, to the bank`))).toBe(true);
  });
  it('rules off: plain salary', () => {
    let s = turnTo(setup(OFF, 3), 'b'); s.props[companies[0].i].owner = 'a'; P(s, 'b').pos = 35; const cash = P(s, 'b').cash;
    s = ok(s, 'b', { type: 'roll' }, dice(2, 3));
    expect(P(s, 'b').cash).toBe(cash + THEME.salary);
  });
});

describe('Rent cap', () => {
  it('off by default; on: no single rent above 8,000 (logged with the full amount)', () => {
    const q = companies.find((c) => c.rent[5] > RENT_CAP);
    const s = setup(OFF); s.props[q.i].owner = 'b'; s.props[q.i].houses = 5;
    expect(rentFor(s, THEME, q.i, 7)).toBe(q.rent[5]);
    s.settings.rentCap = true;
    expect(rentFor(s, THEME, q.i, 7)).toBe(RENT_CAP);
    const { s: t } = landOnRent(only('rentCap'), { minRent: RENT_CAP });
    expect(P(t, 'b').cash).toBe(THEME.startingCash + RENT_CAP);
    expect(t.log.some((l) => /rent cap: ₹[\d,]+ capped at ₹8,000/.test(l.text))).toBe(true);
  });
});

describe('Boycott', () => {
  const co = companies[3].i;
  it('off by default; on: one call, a second player activates it, no rent for one full round, then rent again', () => {
    let s = setup({}, 4);
    s.props[co].owner = 'a';
    expect(no(s, 'b', { type: 'boycott', square: co })).toMatch(/off/);
    s = setup(only('boycott'), 4); s.props[co].owner = 'a';
    expect(no(s, 'a', { type: 'boycott', square: co })).toMatch(/your own/);
    s = ok(s, 'b', { type: 'boycott', square: co });
    expect(boycotted(s, co)).toBe(false);
    expect(no(s, 'b', { type: 'boycott', square: companies[4].i })).toMatch(/already joined/);
    s = ok(s, 'c', { type: 'boycott', square: co });
    expect(boycotted(s, co)).toBe(true);
    expect(s.log.some((l) => /^Boycott! B and C boycott .+: it earns A no rent for one full round\.$/.test(l.text))).toBe(true);
    expect(no(s, 'd', { type: 'boycott', square: co })).toMatch(/already boycotted/);
    expect(boycottBadges(s)[co].text).toBe('Boycott');
    // landing there: no rent
    const d = P(s, 'd'); d.pos = co - 3; s = turnTo(s, 'd'); const cash = d.cash;
    s = ok(s, 'd', { type: 'roll' }, dice(1, 2));
    expect(P(s, 'd').cash).toBe(cash);
    expect(s.log.some((l) => /is boycotted this round, so D pays no rent to A\./.test(l.text))).toBe(true);
    // one full round of turns later it is over
    const until = s.boycotts[co].until;
    while ((s.turnNo || 0) <= until) { s.phase = 'end'; s.rollAgain = false; s = ok(s, s.players[s.turn].id, { type: 'endTurn' }); }
    expect(boycotted(s, co)).toBe(false);
    expect(s.log.some((l) => /The boycott of .+ is over: it earns rent again\./.test(l.text))).toBe(true);
  });
  it('computers join a boycott already called on the leader', () => {
    let s = setup(only('boycott'), 4);
    for (const c of companies.slice(0, 6)) s.props[c.i].owner = 'a';
    s = ok(s, 'b', { type: 'boycott', square: companies[0].i });
    s = turnTo(s, 'c'); s.phase = 'end';
    expect(botAction(s, THEME, 'c')).toEqual({ type: 'boycott', square: companies[0].i });
  });
});

describe('Bankruptcy hand-over', () => {
  const broke = (settings) => {
    const s = turnTo(setup(settings, 3), 'b');
    const [m1, m2, free] = [companies[0].i, companies[5].i, companies[8].i];
    for (const i of [m1, m2, free]) s.props[i].owner = 'b';
    s.props[m1].mortgaged = true; s.props[m2].mortgaged = true;
    P(s, 'b').cash = 0;
    s.debts.push({ from: 'b', to: 'a', amount: 99999, reason: 'rent' });
    return { s: ok(s, 'b', { type: 'bankrupt' }), m1, m2, free };
  };
  it('Keep inherited mortgages (default): nothing charged at hand-over; the card offers Lift now (when affordable) or keep', () => {
    const before = THEME.startingCash;
    const { s, m1, m2 } = broke(OFF.keepMortgages === false ? { ...OFF, keepMortgages: true } : {});
    expect(P(s, 'a').cash).toBe(before);
    expect(s.debts).toEqual([]);
    expect(s.handover).toMatchObject({ from: 'b', to: 'a', keep: true, interest: 0, squares: expect.any(Array) });
    expect(s.handover.mortgaged.map((m) => m.square)).toEqual([m1, m2]);
    expect(s.log.some((l) => /gets 3 companies from B \(2 mortgaged\): nothing to pay now/.test(l.text))).toBe(true);
    const c = handoverCard(s, 'a');
    expect(c.title).toBe('You got 3 companies from B');
    expect(c.lead).toBe('You got 3 companies from B (2 mortgaged).');
    expect(c.interestLine).toMatch(/^Nothing to pay now/);
    expect(c.rows.map((r) => [r.square, r.lift, r.canLift])).toEqual([[m1, unmortgageCost(THEME.squares[m1]), true], [m2, unmortgageCost(THEME.squares[m2]), true]]);
    expect(handoverCard(s, 'c')).toBe(null);
    expect(handoverSummary(s, 'c')).toBe('B went bankrupt to A: A gets 3 companies (2 mortgaged, nothing to pay now).');
    // not affordable: no Lift now
    const poor = structuredClone(s); P(poor, 'a').cash = 10;
    expect(handoverCard(poor, 'a').rows.every((r) => !r.canLift)).toBe(true);
    // lifting one: that row says lifted
    const lifted = ok(s, 'a', { type: 'unmortgage', square: m1 });
    expect(handoverCard(lifted, 'a').rows[0].lifted).toBe(true);
  });
  it('switch off: the classic rule, 10% of each mortgage at once; the card says so', () => {
    const { s, m1, m2 } = broke({ keepMortgages: false });
    const interest = mortgageInterest(THEME.squares[m1]) + mortgageInterest(THEME.squares[m2]);
    expect(s.handover).toMatchObject({ keep: false, interest, interestPaid: true });
    const c = handoverCard(s, 'a');
    expect(c.interestLine).toBe(`Interest due now: ${money(interest)} (10% of each mortgage), paid from your cash.`);
    expect(handoverSummary(s, 'c')).toContain(`(2 mortgaged, ${money(interest)} interest due)`);
  });
});

describe('the rules sheet', () => {
  it('splits the theme rules into sections, keeps every core topic, leaves the live ON/OFF lists to the sheet', () => {
    const titles = rulesTextSections().map((s) => s.key);
    for (const t of ['GOAL', 'SETUP', 'YOUR TURN', 'BUYING AND AUCTIONS', 'RENT', 'BUILDING', 'MORTGAGES', 'THE SERVER ROOM AND OUTAGE', 'TAXES AND THE CAFÉ POT', 'DEBTS AND BANKRUPTCY', 'WINNING']) expect(titles).toContain(t);
    expect(titles.some((t) => /^HOUSE RULES|^FAIR PLAY/.test(t))).toBe(false);
    expect(THEME.rulesText).toMatch(/FAIR PLAY/);
    for (const id of ['cci', 'underdog', 'wealth_tax', 'rent_cap', 'boycott', 'keep_mortgages']) expect(THEME.rulesPanel.some((r) => r.id === id)).toBe(true);
  });
});

describe('VC loan in instalments, Repay now', () => {
  const passLaunch = (s, id) => { s = turnTo(s, id); P(s, id).pos = 35; return ok(s, id, { type: 'roll' }, dice(2, 3)); }; // 35 -> 0 exactly
  it('6,000 is paid back 1,500 per Launch Day: 4 instalments, then the loan is gone; net worth counts what is left', () => {
    let s = turnTo(setup({ ...only('vcLoan'), jackpot: true }), 'a');
    s = ok(s, 'a', { type: 'takeLoan' });
    expect(P(s, 'a').loan).toMatchObject({ amount: LOAN, repay: LOAN_REPAY, left: LOAN_REPAY, instalment: LOAN_INSTALMENT });
    const w = netWorth(s, THEME, 'a');
    for (let k = 1; k <= 4; k++) {
      const cash = P(s, 'a').cash;
      s = passLaunch(s, 'a');
      expect(P(s, 'a').cash).toBe(cash + THEME.salary - LOAN_INSTALMENT);
      expect(loanLeft(P(s, 'a'))).toBe(LOAN_REPAY - k * LOAN_INSTALMENT);
    }
    expect(P(s, 'a').loan).toBe(null);
    expect(s.log.some((l) => /A pays a VC loan instalment: ₹1,500\. The loan is paid off\./.test(l.text))).toBe(true);
    expect(s.jackpot).toBe(0);
    expect(netWorth(s, THEME, 'a')).toBe(w + 4 * THEME.salary);
    s = ok(s, 'a', { type: 'takeLoan' }); // a new loan once the old one is paid
    expect(loanLeft(P(s, 'a'))).toBe(LOAN_REPAY);
  });
  it('Repay now: any part or all, any time (not your turn too), no penalty; refused with no loan, too little cash, or a debt', () => {
    let s = turnTo(setup(only('vcLoan')), 'a');
    expect(no(s, 'a', { type: 'repayLoan' })).toMatch(/no VC loan/);
    s = ok(s, 'a', { type: 'takeLoan' });
    let cash = P(s, 'a').cash;
    s = ok(s, 'a', { type: 'repayLoan', amount: 2000 });
    expect(P(s, 'a').cash).toBe(cash - 2000); expect(loanLeft(P(s, 'a'))).toBe(4000);
    s = turnTo(s, 'b'); // between turns
    cash = P(s, 'a').cash;
    s = ok(s, 'a', { type: 'repayLoan' });
    expect(P(s, 'a').cash).toBe(cash - 4000); expect(P(s, 'a').loan).toBe(null);
    expect(s.log.some((l) => /A repays ₹4,000 of the VC loan\. The loan is paid off\./.test(l.text))).toBe(true);
    s = ok(s, 'a', { type: 'takeLoan' }); P(s, 'a').cash = 100;
    expect(no(s, 'a', { type: 'repayLoan' })).toMatch(/You need ₹6,000/);
    P(s, 'a').cash = 9000; s.debts.push({ from: 'a', to: 'b', amount: 50, reason: 'rent' });
    expect(no(s, 'a', { type: 'repayLoan' })).toMatch(/owe first/);
  });
  it('a restored v0.4.2 game with an open loan: 6,000 left (nothing was paid of it yet), then instalments', () => {
    let s = turnTo(setup(only('vcLoan')), 'a');
    P(s, 'a').loan = { amount: LOAN, repay: LOAN_REPAY, turnNo: 3 }; // the v0.4.2 shape
    s = migrateGame(s, THEME);
    expect(P(s, 'a').loan).toMatchObject({ left: LOAN_REPAY, instalment: LOAN_INSTALMENT });
    s = passLaunch(s, 'a');
    expect(loanLeft(P(s, 'a'))).toBe(LOAN_REPAY - LOAN_INSTALMENT);
  });
  it('computers repay early once it leaves a healthy reserve', () => {
    let s = turnTo(setup(only('vcLoan')), 'a');
    s = ok(s, 'a', { type: 'takeLoan' }); P(s, 'a').cash = 60000; s.phase = 'end';
    expect(botAction(s, THEME, 'a')).toEqual({ type: 'repayLoan' });
  });
});

describe('VC loan: amounts, minimum 25% per round, borrow again (the final shape)', () => {
  it('5,000 / 10,000 / 15,000; pay back 120%; at least 25% of the total due each Launch Day', async () => {
    const E = await import('../shared/engine.js');
    let s = turnTo(setup(only('vcLoan')), 'a');
    expect(no(s, 'a', { type: 'takeLoan', amount: 7000 })).toMatch(/Pick 5,000, 10,000, 15,000/);
    const cash = P(s, 'a').cash;
    s = ok(s, 'a', { type: 'takeLoan', amount: 10000 });
    expect(P(s, 'a').cash).toBe(cash + 10000);
    expect(P(s, 'a').loan).toMatchObject({ amount: 10000, repay: 12000, left: 12000, instalment: 3000 });
    s = turnTo(s, 'a'); P(s, 'a').pos = 35;
    s = ok(s, 'a', { type: 'roll' }, dice(2, 3)); // exactly Launch Day: 3,000 due
    expect(E.loanLeft(P(s, 'a'))).toBe(9000);
    expect(s.log.some((l) => /A pays a VC loan instalment: ₹3,000 \(₹9,000 left\)/.test(l.text))).toBe(true);
  });
  it('borrow again while one is open, up to 15,000 open principal; repaying makes room again', async () => {
    const E = await import('../shared/engine.js');
    let s = turnTo(setup(only('vcLoan')), 'a');
    s = ok(s, 'a', { type: 'takeLoan', amount: 5000 });
    s = ok(s, 'a', { type: 'takeLoan', amount: 10000 });
    expect(P(s, 'a').loan).toMatchObject({ amount: 15000, repay: 18000, left: 18000, instalment: 4500 });
    expect(E.loanPrincipal(P(s, 'a'))).toBe(15000);
    expect(no(s, 'a', { type: 'takeLoan', amount: 5000 })).toMatch(/would be 20,000: at most 15,000/);
    s = ok(s, 'a', { type: 'repayLoan', amount: 6000 }); // 12,000 left = 10,000 principal
    expect(E.loanPrincipal(P(s, 'a'))).toBe(10000);
    s = ok(s, 'a', { type: 'takeLoan', amount: 5000 });
    expect(E.loanLeft(P(s, 'a'))).toBe(18000);
    expect(netWorth(s, THEME, 'a')).toBe(P(s, 'a').cash - 18000);
  });
});
