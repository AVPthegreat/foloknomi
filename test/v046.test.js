// v0.4.6 (2 Jan 2027, the founder's Telegram 17:57-17:59 IST, "like an IPO in real life"): invest in companies.
// Shares at 10% of a company's value, paid to the owner; 2% of every rent per share; max 2; sell back at half to the bank;
// owner changes, mortgages, bankruptcy hand-over, net worth, restore default OFF, and invest OFF = nothing changes.
import { describe, it, expect } from 'vitest';
import THEME from '../shared/theme.js';
import {
  createGame, act, netWorth, migrateGame, defaultSettings, ALL_RULE_KEYS, INVEST_RULES, INVEST_KEYS,
  sharePrice, companyValue, dividendPerShare, investProblem, sellShareProblem, shareholders, sharesWorth,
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
const moneyOf = (g) => g.players.reduce((n, p) => n + p.cash, 0) + (g.jackpot || 0) + (Number.isFinite(g.bank.reserve) ? g.bank.reserve : 0);

const OLA = 39; // price 1,900, office 1,000, rent 260 / 1,300 / 3,900 / 9,100 / 11,700 / HQ 14,300
// B owns Ola with `houses` offices; it is A's turn.
function built(settings = only('invest'), houses = 1) {
  const s = setup(settings);
  s.props[OLA].owner = 'b';
  s.props[OLA].houses = houses;
  for (const p of s.players) p.cash = 20000;
  return turnTo(s, 'a');
}
// `who` lands on Ola with a 1+2 from 3 squares back
const landOla = (s, who) => { turnTo(s, who); P(s, who).pos = OLA - 3; return ok(s, who, { type: 'roll' }, dice(1, 2)); };

describe('v0.4.6 invest: the switch', () => {
  it('ON for new rooms, listed (Investing group); restored games OFF; invest OFF refuses and pays no dividend', () => {
    expect(INVEST_KEYS).toEqual(['invest']);
    expect(INVEST_RULES[0].title).toBe('Invest in companies');
    expect(defaultSettings(THEME).invest).toBe(true);
    expect(setup(defaultSettings(THEME)).settings.invest).toBe(true);
    expect(setup(defaultSettings(THEME)).shares).toEqual([]);
    const old = built({ ...defaultSettings(THEME) });
    delete old.settings.invest; delete old.shares; delete old.shareSeq;
    migrateGame(old, THEME);
    expect(old.settings.invest).toBe(false);
    expect(old.shares).toEqual([]);
    expect(no(old, 'a', { type: 'invest', square: OLA })).toMatch(/Investing is off/);
    // invest OFF with a share somehow present: no dividend, the owner gets the whole rent
    const s = built(only());
    s.shares = [{ id: 1, holder: 'a', square: OLA, price: 290, turnNo: 0 }];
    const a0 = P(s, 'a').cash; const b0 = P(s, 'b').cash;
    const t = landOla(s, 'c');
    expect(P(t, 'b').cash - b0).toBe(1300);
    expect(P(t, 'a').cash).toBe(a0);
    expect(t.log.some((l) => /Dividend/.test(l.text))).toBe(false);
    // a restored game switched on by the host (release step) can invest
    old.settings.invest = true;
    turnTo(old, 'a'); old.props[OLA].owner = 'b'; old.props[OLA].houses = 1;
    expect(investProblem(old, THEME, 'a', OLA)).toBe(null);
  });
});

describe('v0.4.6 invest: buying', () => {
  it('price = 10% of price + offices/HQ to the nearest 10; the owner is paid at once; a log line to all', () => {
    const s = built();
    expect(companyValue(s, THEME, OLA)).toBe(2900);
    expect(sharePrice(s, THEME, OLA)).toBe(290);
    s.props[OLA].houses = 5;
    expect(sharePrice(s, THEME, OLA)).toBe(690); // 1,900 + 5 x 1,000
    s.props[OLA].houses = 1;
    const before = moneyOf(s);
    const t = ok(s, 'a', { type: 'invest', square: OLA });
    expect(P(t, 'a').cash).toBe(20000 - 290);
    expect(P(t, 'b').cash).toBe(20000 + 290);
    expect(moneyOf(t)).toBe(before);
    expect(t.shares).toEqual([{ id: 1, holder: 'a', square: OLA, price: 290, turnNo: t.turnNo || 0 }]);
    expect(t.log.at(-1).text).toBe('A buys a share in Ola for ₹290, paid to B.');
    expect(t.fxList.some((f) => f.kind === 'invest' && f.pid === 'a' && f.owner === 'b')).toBe(true);
  });
  it('not on a bare ticket, a mortgaged company, your own, off your turn, during a debt, or without the cash', () => {
    const s = built();
    s.props[OLA].houses = 0;
    expect(no(s, 'a', { type: 'invest', square: OLA })).toMatch(/at least 1 office/);
    s.props[OLA].houses = 1; s.props[OLA].mortgaged = true;
    expect(no(s, 'a', { type: 'invest', square: OLA })).toMatch(/mortgaged/);
    s.props[OLA].mortgaged = false;
    expect(no(s, 'b', { type: 'invest', square: OLA })).toMatch(/own company|own turn/);
    turnTo(s, 'b');
    expect(no(s, 'b', { type: 'invest', square: OLA })).toMatch(/your own company/);
    expect(no(s, 'c', { type: 'invest', square: OLA })).toBeUndefined(); // 2 Jan: any time, also off your turn
    turnTo(s, 'a');
    expect(no(s, 'a', { type: 'invest', square: 35 })).toMatch(/Only companies|Nobody owns/);
    P(s, 'a').cash = 100;
    expect(no(s, 'a', { type: 'invest', square: OLA })).toMatch(/Not enough cash: a share costs ₹290/);
    P(s, 'a').cash = 20000;
    s.debts = [{ from: 'c', to: 'b', amount: 100, reason: 'rent' }];
    expect(no(s, 'a', { type: 'invest', square: OLA })).toBeUndefined(); // someone else's debt does not block you
    s.debts = [{ from: 'a', to: 'b', amount: 100, reason: 'rent' }];
    expect(no(s, 'a', { type: 'invest', square: OLA })).toMatch(/Pay what you owe first/);
  });
  it('at most 2 shares per investor per company; no cap on investors', () => {
    let s = built();
    s = ok(s, 'a', { type: 'invest', square: OLA });
    s = ok(s, 'a', { type: 'invest', square: OLA });
    expect(s.log.at(-1).text).toMatch(/A now holds 2 shares/);
    expect(no(s, 'a', { type: 'invest', square: OLA })).toMatch(/At most 2 shares per company/);
    turnTo(s, 'c');
    s = ok(s, 'c', { type: 'invest', square: OLA });
    s = ok(s, 'c', { type: 'invest', square: OLA });
    expect(shareholders(s, OLA)).toEqual([{ holder: 'a', n: 2, paid: 580 }, { holder: 'c', n: 2, paid: 580 }]);
  });
});

describe('v0.4.6 invest: dividends', () => {
  it('2% of the rent per share, offices included, rounded down to 10 with 10 at least from a rent of 500; out of the owner\'s rent', () => {
    expect([dividendPerShare(499), dividendPerShare(500), dividendPerShare(999), dividendPerShare(1300), dividendPerShare(3900), dividendPerShare(14300)]).toEqual([0, 10, 10, 20, 70, 280]);
    let s = built(only('invest'), 2); // rent 3,900
    s = ok(s, 'a', { type: 'invest', square: OLA });
    const a0 = P(s, 'a').cash; const b0 = P(s, 'b').cash; const c0 = P(s, 'c').cash;
    const before = moneyOf(s);
    s = landOla(s, 'c');
    expect(c0 - P(s, 'c').cash).toBe(3900);
    expect(P(s, 'a').cash - a0).toBe(70);
    expect(P(s, 'b').cash - b0).toBe(3830);
    expect(moneyOf(s)).toBe(before);
    expect(s.log.map((l) => l.text)).toContain('Dividend: A gets ₹70 from the rent on Ola (1 share).');
    // two shares: twice the cut
    turnTo(s, 'a');
    s = ok(s, 'a', { type: 'invest', square: OLA });
    const a1 = P(s, 'a').cash;
    s = landOla(s, 'c');
    expect(P(s, 'a').cash - a1).toBe(140);
    expect(s.log.map((l) => l.text)).toContain('Dividend: A gets ₹140 from the rent on Ola (2 shares).');
  });
  it('CCI first, then the investor cut on the rest; a shareholder who lands pays less; a short payer owes the shareholder', () => {
    let s = built(only('invest', 'cci'), 3); // rent 9,100, CCI 1,820, rest 7,280 -> 140 a share
    s = ok(s, 'a', { type: 'invest', square: OLA });
    const a0 = P(s, 'a').cash; const b0 = P(s, 'b').cash;
    s = landOla(s, 'c');
    expect(P(s, 'a').cash - a0).toBe(140);
    expect(P(s, 'b').cash - b0).toBe(7280 - 140);
    // the shareholder lands: pays the owner 7,280 - 140 and the bank 1,820
    const a1 = P(s, 'a').cash; const b1 = P(s, 'b').cash;
    s = landOla(s, 'a');
    expect(a1 - P(s, 'a').cash).toBe(9100 - 140);
    expect(P(s, 'b').cash - b1).toBe(7280 - 140);
    // a short payer: the dividend becomes a debt to the shareholder
    P(s, 'c').cash = 100;
    s = landOla(s, 'c');
    expect(s.debts.some((d) => d.from === 'c' && d.to === 'a' && d.amount === 140 && d.reason === 'dividend')).toBe(true);
    expect(s.debts.some((d) => d.from === 'c' && d.to === 'b' && d.amount === 7140)).toBe(true);
  });
  it('the company changes owner: shares stay and pay from the new owner; the new owner\'s own shares pay nothing', () => {
    let s = built(only('invest'), 1);
    s = ok(s, 'a', { type: 'invest', square: OLA });
    s.props[OLA].owner = 'c'; // a trade or takeover
    const a0 = P(s, 'a').cash; const c0 = P(s, 'c').cash;
    s = landOla(s, 'b');
    expect(P(s, 'a').cash - a0).toBe(20);
    expect(P(s, 'c').cash - c0).toBe(1280);
    s.props[OLA].owner = 'a'; // the holder now owns it
    const a1 = P(s, 'a').cash;
    s = landOla(s, 'b');
    expect(P(s, 'a').cash - a1).toBe(1300);
    expect(s.log.at(-1).text).not.toMatch(/Dividend/);
  });
  it('no offices or mortgaged: shares stop paying (kept) and resume when built again', () => {
    let s = built(only('invest'), 1);
    s = ok(s, 'a', { type: 'invest', square: OLA });
    s.props[OLA].houses = 0; // offices sold: rent 260, no dividend
    let a0 = P(s, 'a').cash;
    s = landOla(s, 'c');
    expect(P(s, 'a').cash).toBe(a0);
    s.props[OLA].mortgaged = true;
    s = landOla(s, 'c');
    expect(P(s, 'a').cash).toBe(a0);
    expect(s.shares).toHaveLength(1);
    s.props[OLA].mortgaged = false; s.props[OLA].houses = 1;
    a0 = P(s, 'a').cash;
    s = landOla(s, 'c');
    expect(P(s, 'a').cash - a0).toBe(20);
  });
});

describe('v0.4.6 invest: selling, net worth, bankruptcy', () => {
  it('sell back to the bank at half the price paid, on your turn; a limited bank pays from its reserve and refuses while broke', () => {
    let s = built(only('invest', 'limitedBank'), 1);
    s = ok(s, 'a', { type: 'invest', square: OLA });
    expect(netWorth(s, THEME, 'a') - (P(s, 'a').cash)).toBe(145); // shares count at half what was paid
    expect(sharesWorth(s, 'a')).toBe(145);
    const r0 = s.bank.reserve; const before = moneyOf(s);
    turnTo(s, 'c');
    expect(no(structuredClone(s), 'a', { type: 'sellShare', square: OLA })).toBeUndefined(); // 2 Jan: any time
    turnTo(s, 'a');
    const bank = structuredClone(s);
    bank.bank.reserve = 0; bank.bank.ious = [{ id: 1, to: 'c', amount: 500, reason: 'salary' }];
    expect(no(bank, 'a', { type: 'sellShare', square: OLA })).toMatch(/bank is broke/);
    const a0 = P(s, 'a').cash;
    s = ok(s, 'a', { type: 'sellShare', square: OLA });
    expect(P(s, 'a').cash - a0).toBe(145);
    expect(s.bank.reserve).toBe(r0 - 145);
    expect(moneyOf(s)).toBe(before);
    expect(s.shares).toEqual([]);
    expect(s.log.at(-1).text).toBe('A sells a share in Ola back to the bank for ₹145 (half of ₹290).');
    expect(sellShareProblem(s, THEME, 'a', OLA)).toMatch(/no shares/);
  });
  it('a bankrupt investor\'s shares go to whoever takes the estate, or vanish to the bank; a bankrupt owner\'s company keeps them', () => {
    let s = built(only('invest'), 1);
    s = ok(s, 'a', { type: 'invest', square: OLA });
    turnTo(s, 'c'); s.props[OLA].houses = 1;
    s = ok(s, 'c', { type: 'invest', square: OLA });
    // A goes bankrupt to B (owes B): A's share goes to B (the owner: held, pays nothing to itself)
    const t = structuredClone(s);
    t.debts = [{ from: 'a', to: 'b', amount: 999999, reason: 'rent' }];
    P(t, 'a').cash = 0;
    const u = ok(t, 'a', { type: 'bankrupt' });
    expect(u.shares.filter((x) => x.holder === 'b')).toHaveLength(1);
    expect(u.shares.filter((x) => x.holder === 'a')).toHaveLength(0);
    // to the bank: the share vanishes
    const v = structuredClone(s);
    v.debts = [{ from: 'a', to: null, amount: 999999, reason: 'tax' }];
    P(v, 'a').cash = 0;
    const w = ok(v, 'a', { type: 'bankrupt' });
    expect(w.shares.map((x) => x.holder)).toEqual(['c']);
    // the owner B goes bankrupt to C: Ola goes to C (offices back to the bank: shares paused, still held)
    const x = structuredClone(s);
    x.debts = [{ from: 'b', to: 'c', amount: 999999, reason: 'rent' }];
    P(x, 'b').cash = 0;
    turnTo(x, 'b');
    const y = ok(x, 'b', { type: 'bankrupt' });
    expect(y.props[OLA].owner).toBe('c');
    expect(y.shares.map((q) => q.holder).sort()).toEqual(['a', 'c']);
  });
});

describe('v0.4.6 invest: computers', () => {
  it('a computer with spare cash buys one share in the best-earning built company, one a turn; a poor one does not', () => {
    const s = built(defaultSettings(THEME), 3);
    s.phase = 'end';
    P(s, 'a').cash = 60000;
    const a = botAction(s, THEME, 'a');
    expect(a).toEqual({ type: 'invest', square: OLA });
    const t = ok(s, 'a', a);
    t.phase = 'end';
    expect(botAction(t, THEME, 'a')).not.toEqual({ type: 'invest', square: OLA });
    const poor = built(defaultSettings(THEME), 3);
    poor.phase = 'end'; P(poor, 'a').cash = 3000;
    expect(botAction(poor, THEME, 'a')?.type).not.toBe('invest');
  });
  it('invest OFF: computers never buy shares in a whole game', () => {
    let s = createGame({ players: IDS.map((id) => ({ id, name: id })), settings: { ...defaultSettings(THEME), invest: false }, theme: THEME, rng: dice(3, 4, 1, 6, 2, 5) });
    let steps = 0;
    const rng = (() => { let x = 7; return () => { x = (x * 16807) % 2147483647; return x / 2147483647; }; })();
    while (s.phase !== 'over' && steps < 4000) {
      steps += 1;
      let moved = false;
      for (const p of s.players) {
        const a = botAction(s, THEME, p.id, new Set(IDS));
        if (!a) continue;
        expect(a.type).not.toBe('invest');
        const r = act(s, p.id, a, THEME, rng);
        if (!r.error) s = r.state;
        moved = true; break;
      }
      if (!moved && s.phase === 'auction') s = act(s, '__system__', { type: 'auctionClose' }, THEME, rng).state;
      else if (!moved) break;
    }
    expect(s.shares).toEqual([]);
  });
});
