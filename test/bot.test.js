import { describe, it, expect } from 'vitest';
import THEME from '../shared/theme.js';
import { createGame, act, whoMustAct } from '../shared/engine.js';
import { botAction, judgeTrade, reserve, botFallback } from '../shared/bot.js';

const IDS = ['a', 'b', 'c', 'd'];
const setup = (n = 2, settings = {}) => createGame({ players: IDS.slice(0, n).map((id) => ({ id, name: id })), settings, theme: THEME, rng: () => 0.3 });
const P = (s, id) => s.players.find((p) => p.id === id);
const give = (s, pid, ...idx) => { idx.forEach((i) => { s.props[i].owner = pid; }); return s; };
const dice = (...faces) => { let i = 0; return () => { const v = faces[i % faces.length]; i += 1; return (v - 0.5) / 6; }; };
const ok = (s, pid, a, rng = Math.random) => { const r = act(s, pid, a, THEME, rng); if (r.error) throw new Error(r.error); return r.state; };

// seeded rng (mulberry32)
function seeded(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

describe('computer decisions', () => {
  it('rolls on its turn and does nothing out of turn', () => {
    const s = setup();
    expect(botAction(s, THEME, 'a')).toEqual({ type: 'roll' });
    expect(botAction(s, THEME, 'b')).toBe(null);
  });
  it('buys when it keeps a reserve, declines when it would not', () => {
    let s = setup();
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2)); // land on 3 (price 60)
    expect(botAction(s, THEME, 'a')).toEqual({ type: 'buy' });
    P(s, 'a').cash = 60 + reserve(s, THEME) - 1;
    expect(botAction(s, THEME, 'a')).toEqual({ type: 'decline' });
  });
  it('stretches to complete a set', () => {
    let s = give(setup(), 'a', 11, 18);
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2)); // 3 is the third blue
    P(s, 'a').cash = 120;
    expect(botAction(s, THEME, 'a')).toEqual({ type: 'buy' });
  });
  it('bids up to about the price, more for a set, then drops out', () => {
    let s = setup(3);
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    s = ok(s, 'a', { type: 'decline' });
    const a1 = botAction(s, THEME, 'b');
    expect(a1.type).toBe('bid');
    s.auction.high = 60; s.auction.bidder = 'c';
    expect(botAction(s, THEME, 'b')).toEqual({ type: 'auctionPass' });
    give(s, 'b', 11, 18); // now square 3 is b's third blue: worth more
    expect(botAction(s, THEME, 'b').type).toBe('bid');
    expect(botAction(s, THEME, 'c')).toBe(null); // the leader waits
  });
  it('pays a debt when it can; otherwise mortgages loose property before selling buildings', () => {
    let s = give(setup(), 'a', 1, 9, 16, 39);
    s.props[1].houses = 1; s.props[9].houses = 1; s.props[16].houses = 1; s.bank.houses = 29;
    s.debts = [{ from: 'a', to: 'b', amount: 500, reason: 'rent' }];
    P(s, 'a').cash = 100;
    expect(botAction(s, THEME, 'a')).toEqual({ type: 'mortgage', square: 39 });
    s = ok(s, 'a', { type: 'mortgage', square: 39 });
    expect(botAction(s, THEME, 'a').type).toBe('sell');
    P(s, 'a').cash = 600;
    expect(botAction(s, THEME, 'a')).toEqual({ type: 'payDebt' });
  });
  it('declares bankruptcy only when nothing is left to raise', () => {
    const s = setup();
    s.debts = [{ from: 'a', to: null, amount: 500, reason: 'tax' }];
    P(s, 'a').cash = 10;
    expect(botAction(s, THEME, 'a')).toEqual({ type: 'bankrupt' });
  });
  it('pays to leave lock-up early in the game, stays late in the game', () => {
    const s = setup();
    Object.assign(P(s, 'a'), { pos: 10, inJail: true });
    expect(botAction(s, THEME, 'a')).toEqual({ type: 'payFine' });
    Object.keys(s.props).forEach((i, k) => { if (k < 22) s.props[i].owner = 'b'; });
    expect(botAction(s, THEME, 'a')).toEqual({ type: 'roll' });
  });
  it('builds evenly on three of a colour when cash allows, then ends the turn', () => {
    let s = give(setup(), 'a', 1, 9, 16);
    s.phase = 'end';
    P(s, 'a').cash = 1000;
    const first = botAction(s, THEME, 'a');
    expect(first.type).toBe('build');
    s = ok(s, 'a', first);
    const second = botAction(s, THEME, 'a');
    expect(second.type).toBe('build');
    expect(second.square).not.toBe(first.square);
    P(s, 'a').cash = 100;
    expect(botAction(s, THEME, 'a')).toEqual({ type: 'endTurn' });
  });
  it('refuses a trade that hands the other player a third of a colour', () => {
    let s = give(setup(), 'a', 11, 18);
    give(s, 'b', 3);
    s = ok(s, 'a', { type: 'proposeTrade', to: 'b', give: { cash: 1000 }, get: { props: [3] } });
    expect(judgeTrade(s, THEME, 'b', s.trades[0])).toBe(false);
    expect(botAction(s, THEME, 'b')).toEqual({ type: 'declineTrade', id: s.trades[0].id });
  });
  it('accepts a clearly good trade and refuses a lowball', () => {
    let s = give(setup(), 'a', 6);
    give(s, 'b', 39);
    s = ok(s, 'a', { type: 'proposeTrade', to: 'b', give: { cash: 600 }, get: { props: [39] } });
    expect(judgeTrade(s, THEME, 'b', s.trades[0])).toBe(true);
    s = ok(s, 'a', { type: 'cancelTrade', id: s.trades[0].id });
    s = ok(s, 'a', { type: 'proposeTrade', to: 'b', give: { cash: 100 }, get: { props: [39] } });
    expect(judgeTrade(s, THEME, 'b', s.trades[0])).toBe(false);
  });
  it('offers for a third company of a colour, but not one that breaks the holder\'s own three', () => {
    let s = give(setup(), 'a', 1, 9);
    give(s, 'b', 16);
    s.phase = 'end';
    expect(botAction(s, THEME, 'a')).toMatchObject({ type: 'proposeTrade', to: 'b', get: { props: [16] } });
    give(s, 'b', 23, 29); // now b needs all three of theirs
    expect(botAction(s, THEME, 'a')).toEqual({ type: 'endTurn' });
    give(s, 'b', 37); // a fourth: one to spare
    expect(botAction(s, THEME, 'a')).toMatchObject({ type: 'proposeTrade', get: { props: [16] } });
  });
  it('fallback always finds a move for whoever must act', () => {
    let s = setup();
    expect(botFallback(s, 'a')).toEqual({ type: 'roll' });
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    expect(botFallback(s, 'a')).toEqual({ type: 'decline' });
  });
});

// Whole games between computers: every action they pick must be legal, and games must end.
function playGame(seed, n = 4, settings = {}) {
  const rng = seeded(seed);
  let s = createGame({ players: IDS.slice(0, n).map((id) => ({ id, name: id })), settings, theme: THEME, rng });
  let steps = 0;
  let refused = 0;
  while (s.phase !== 'over' && steps < 30000) {
    steps += 1;
    let moved = false;
    const all = new Set(s.players.map((p) => p.id));
    for (const p of s.players) {
      const a = botAction(s, THEME, p.id, all);
      if (!a) continue;
      const r = act(s, p.id, a, THEME, rng);
      if (r.error) { refused += 1; const fb = botFallback(s, p.id); const r2 = fb && act(s, p.id, fb, THEME, rng); if (r2 && !r2.error) s = r2.state; }
      else s = r.state;
      moved = true;
      break;
    }
    if (!moved) {
      if (s.phase === 'auction') s = act(s, '__system__', { type: 'auctionClose' }, THEME, rng).state;
      else throw new Error(`stalled in phase ${s.phase}, must act: ${whoMustAct(s)}`);
    }
  }
  return { s, steps, refused };
}

describe('computer vs computer games', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    it(`seed ${seed}: plays to a winner with no refused moves`, { timeout: 60000 }, () => {
      const { s, steps, refused } = playGame(seed, seed % 2 ? 4 : 3, seed === 5 ? { jackpot: true } : seed === 7 ? { firstLap: true } : seed === 6 || seed === 8 ? { auctions: false } : {});
      expect(refused).toBe(0);
      expect(s.phase).toBe('over');
      expect(steps).toBeLessThan(30000);
      expect(s.winner).toBeTruthy();
      expect(s.players.filter((p) => !p.bankrupt)).toHaveLength(1);
      // money and buildings stay consistent
      const houses = Object.values(s.props).reduce((n, p) => n + (p.houses > 0 && p.houses < 5 ? p.houses : 0), 0);
      const hotels = Object.values(s.props).filter((p) => p.houses === 5).length;
      expect(houses + s.bank.houses).toBe(32);
      expect(hotels + s.bank.hotels).toBe(12);
      expect(s.players.every((p) => p.cash >= 0)).toBe(true);
    });
  }
});
