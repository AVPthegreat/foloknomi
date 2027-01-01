import { describe, it, expect } from 'vitest';
import THEME from '../shared/theme.js';
import {
  createGame, act, rentFor, netWorth, cleanSettings, buildProblem, mortgageValue, unmortgageCost, whoMustAct, liquidationValue,
  finalStandings,
} from '../shared/engine.js';

// ---- helpers ----
// rng that makes rollDice return the given die faces, in order (2 calls per roll).
const dice = (...faces) => {
  let i = 0;
  return () => {
    const v = faces[i % faces.length];
    i += 1;
    return (v - 0.5) / 6;
  };
};
const IDS = ['a', 'b', 'c', 'd'];
function setup(n = 2, settings = {}) {
  return createGame({ players: IDS.slice(0, n).map((id) => ({ id, name: id.toUpperCase() })), settings, theme: THEME, rng: () => 0.3 });
}
function ok(state, pid, action, rng = Math.random) {
  const r = act(state, pid, action, THEME, rng);
  if (r.error) throw new Error(`unexpected error: ${r.error}`);
  return r.state;
}
function bad(state, pid, action, rng = Math.random) {
  const r = act(state, pid, action, THEME, rng);
  expect(r.error).toBeTruthy();
  return r.error;
}
const P = (s, id) => s.players.find((p) => p.id === id);
const give = (s, pid, ...idx) => { idx.forEach((i) => { s.props[i].owner = pid; }); return s; };

// Board facts this suite relies on (theme B).
const RED = [1, 9, 16]; // three of the six reds: enough to build
const GREEN = [6, 13, 19]; // three of the five greens
const STATIONS = [5, 15, 25, 35];
const UTILS = [12, 28];
const TRILLION = [37, 39];
const PIVOT_SQ = 2; // deck A
const FUNDING_SQ = 7; // deck B

describe('theme sanity', () => {
  it('has 40 squares, 28 ownable, two 16-card decks', () => {
    expect(THEME.squares).toHaveLength(40);
    expect(THEME.squares.filter((s) => s.price).length).toBe(28);
    expect(THEME.cards.pivot).toHaveLength(16);
    expect(THEME.cards.funding).toHaveLength(16);
    expect(THEME.squares[PIVOT_SQ]).toMatchObject({ type: 'card', deck: 'pivot' });
    expect(THEME.squares[FUNDING_SQ]).toMatchObject({ type: 'card', deck: 'funding' });
    expect(THEME.squares[10].type).toBe('jail');
    expect(THEME.squares[30].type).toBe('gotojail');
  });
  it('Faurus is the dearest company; Apple and Google moved down; Meta is off the board', () => {
    expect(THEME.squares[39]).toMatchObject({ name: 'Faurus', price: 400, house: 200, rent: [50, 200, 600, 1400, 1700, 2000] });
    expect(THEME.squares[37]).toMatchObject({ name: 'Apple', price: 350, rent: [35, 175, 500, 1100, 1300, 1500] });
    expect(THEME.squares[31]).toMatchObject({ name: 'Google', price: 300, rent: [26, 130, 390, 900, 1100, 1275] });
    expect(THEME.squares.some((sq) => sq.name === 'Meta')).toBe(false);
    const toTop = THEME.cards.pivot.find((c) => c.kind === 'move' && c.to === 39);
    expect(toTop.text).toMatch(/Faurus/);
    expect(JSON.stringify(THEME.cards)).not.toMatch(/Advance to Apple/);
    expect(THEME.disclaimer).toMatch(/belong to their owners/);
    expect(THEME.disclaimer).toMatch(/no affiliation or endorsement/);
  });
  it('never uses the forbidden classic names', () => {
    const text = JSON.stringify(THEME).toLowerCase();
    for (const w of ['monopoly', 'boardwalk', 'park place', 'community chest', 'go to jail', 'mr. monopoly', 'free parking',
      'do not collect', 'take a trip', 'keep this card until', 'if nobody owns it', 'key-person']) {
      expect(text.includes(w)).toBe(false);
    }
    expect(/"chance"/.test(text)).toBe(false);
  });
});

describe('setup and settings', () => {
  it('creates players with starting cash on Start and a full bank', () => {
    const s = setup(3, { startingCash: 2000 });
    expect(s.players.map((p) => p.cash)).toEqual([2000, 2000, 2000]);
    expect(s.players.every((p) => p.pos === 0)).toBe(true);
    expect(s.bank).toEqual({ houses: 32, hotels: 12 });
    expect(s.phase).toBe('roll');
  });
  it('clamps silly settings', () => {
    expect(cleanSettings({ startingCash: 99999999, turnTimer: 3 })).toMatchObject({ startingCash: 10000, turnTimer: 15 });
    expect(cleanSettings({ startingCash: 'abc', turnTimer: -1 })).toMatchObject({ startingCash: 1500, turnTimer: 0 });
  });
  it('refuses fewer than 2 or more than 8 players', () => {
    expect(() => createGame({ players: [{ id: 'x', name: 'X' }], theme: THEME })).toThrow();
    expect(() => createGame({ players: Array.from({ length: 9 }, (_, i) => ({ id: `p${i}`, name: `P${i}` })), theme: THEME })).toThrow();
  });
});

describe('rolling, moving, buying', () => {
  it('moves by the dice and offers an unowned property', () => {
    let s = setup();
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2)); // to 3
    expect(P(s, 'a').pos).toBe(3);
    expect(s.phase).toBe('buy');
    expect(s.pendingBuy).toBe(3);
    s = ok(s, 'a', { type: 'buy' });
    expect(s.props[3].owner).toBe('a');
    expect(P(s, 'a').cash).toBe(1500 - THEME.squares[3].price);
    expect(s.phase).toBe('end');
    s = ok(s, 'a', { type: 'endTurn' });
    expect(s.players[s.turn].id).toBe('b');
  });
  it('refuses actions out of turn or out of phase', () => {
    const s = setup();
    bad(s, 'b', { type: 'roll' });
    bad(s, 'a', { type: 'endTurn' });
    bad(s, 'a', { type: 'buy' });
    bad(s, 'zzz', { type: 'roll' });
    bad(s, 'a', { type: 'nope' });
    bad(s, 'a', { type: 'auctionClose' });
    bad(s, 'a', { type: 'timeout' });
  });
  it('pays salary when passing Start', () => {
    let s = setup();
    P(s, 'a').pos = 38;
    s = ok(s, 'a', { type: 'roll' }, dice(1, 3)); // 38 -> 2 (a Pivot square)
    expect(P(s, 'a').pos === 2 || P(s, 'a').pos !== 38).toBe(true);
    // salary arrives even if the card then moves/charges: check the log
    expect(s.log.some((l) => l.text.includes(`collects ${THEME.currency}${THEME.salary}`))).toBe(true);
  });
  it('cannot buy without enough cash', () => {
    let s = setup();
    P(s, 'a').cash = 10;
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    bad(s, 'a', { type: 'buy' });
  });
});

describe('doubles', () => {
  it('a double gives another roll', () => {
    let s = setup();
    s = ok(s, 'a', { type: 'roll' }, dice(2, 2)); // to 4 (tax)
    expect(s.phase).toBe('roll');
    expect(s.rollAgain).toBe(true);
  });
  it('three doubles in a row sends you to lock-up without moving', () => {
    let s = setup();
    s = ok(s, 'a', { type: 'roll' }, dice(2, 2)); // 4 tax
    s = ok(s, 'a', { type: 'roll' }, dice(3, 3)); // 10 visiting
    expect(s.phase).toBe('roll');
    s = ok(s, 'a', { type: 'roll' }, dice(1, 1));
    expect(P(s, 'a').inJail).toBe(true);
    expect(P(s, 'a').pos).toBe(10);
    expect(s.phase).toBe('end');
  });
});

describe('rent', () => {
  it('base rent, doubled for three of a colour without buildings, then house and hotel tiers', () => {
    const s = setup();
    give(s, 'a', RED[0]);
    expect(rentFor(s, THEME, RED[0], 7)).toBe(THEME.squares[RED[0]].rent[0]);
    give(s, 'a', RED[1]); // two of a colour: still base rent
    expect(rentFor(s, THEME, RED[0], 7)).toBe(THEME.squares[RED[0]].rent[0]);
    give(s, 'a', RED[2]);
    expect(rentFor(s, THEME, RED[0], 7)).toBe(THEME.squares[RED[0]].rent[0] * 2);
    for (let h = 1; h <= 5; h++) {
      s.props[RED[0]].houses = h;
      expect(rentFor(s, THEME, RED[0], 7)).toBe(THEME.squares[RED[0]].rent[h]);
    }
  });
  it('no rent on a mortgaged property; set double still applies to the others', () => {
    const s = give(setup(), 'a', ...GREEN);
    s.props[GREEN[0]].mortgaged = true;
    expect(rentFor(s, THEME, GREEN[0], 7)).toBe(0);
    expect(rentFor(s, THEME, GREEN[1], 7)).toBe(THEME.squares[GREEN[1]].rent[0] * 2);
  });
  it('stations pay 50/100/200/400 by count', () => {
    const s = setup();
    const expected = [50, 100, 200, 400];
    STATIONS.forEach((idx, k) => {
      give(s, 'a', idx);
      expect(rentFor(s, THEME, STATIONS[0], 7)).toBe(expected[k]);
    });
  });
  it('utilities pay 10x dice, or 20x with both', () => {
    const s = give(setup(), 'a', UTILS[0]);
    expect(rentFor(s, THEME, UTILS[0], 9)).toBe(90);
    give(s, 'a', UTILS[1]);
    expect(rentFor(s, THEME, UTILS[0], 9)).toBe(180);
  });
  it('landing on an owned property pays the owner', () => {
    let s = give(setup(), 'b', 3);
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    const r = THEME.squares[3].rent[0];
    expect(P(s, 'a').cash).toBe(1500 - r);
    expect(P(s, 'b').cash).toBe(1500 + r);
    expect(s.phase).toBe('end');
  });
  it('utility rent uses the dice that were rolled', () => {
    let s = give(setup(), 'b', UTILS[0]);
    P(s, 'a').pos = 5;
    s = ok(s, 'a', { type: 'roll' }, dice(3, 4)); // 5 -> 12
    expect(P(s, 'a').pos).toBe(12);
    expect(P(s, 'b').cash).toBe(1500 + 70);
  });
});

describe('building', () => {
  it('needs three of a colour, unmortgaged', () => {
    let s = give(setup(), 'a', RED[0], RED[1]);
    expect(bad(s, 'a', { type: 'build', square: RED[0] })).toMatch(/Own 3 Red companies/);
    give(s, 'a', RED[2]);
    s.props[RED[1]].mortgaged = true;
    expect(bad(s, 'a', { type: 'build', square: RED[0] })).toMatch(/Lift the mortgages/);
    s.props[RED[1]].mortgaged = false;
    s = ok(s, 'a', { type: 'build', square: RED[0] });
    expect(s.props[RED[0]].houses).toBe(1);
    expect(s.bank.houses).toBe(31);
    expect(P(s, 'a').cash).toBe(1500 - THEME.squares[RED[0]].house);
  });
  it('must build evenly and sell evenly', () => {
    let s = give(setup(), 'a', ...GREEN);
    P(s, 'a').cash = 5000;
    s = ok(s, 'a', { type: 'build', square: GREEN[0] });
    expect(bad(s, 'a', { type: 'build', square: GREEN[0] })).toMatch(/evenly/);
    s = ok(s, 'a', { type: 'build', square: GREEN[1] });
    s = ok(s, 'a', { type: 'build', square: GREEN[2] });
    s = ok(s, 'a', { type: 'build', square: GREEN[0] }); // 2,1,1
    expect(bad(s, 'a', { type: 'sell', square: GREEN[1] })).toMatch(/evenly/);
    const before = P(s, 'a').cash;
    s = ok(s, 'a', { type: 'sell', square: GREEN[0] });
    expect(P(s, 'a').cash).toBe(before + THEME.squares[GREEN[0]].house / 2);
    expect(s.props[GREEN[0]].houses).toBe(1);
  });
  it('a hotel replaces 4 houses, which go back to the bank', () => {
    let s = give(setup(), 'a', ...RED);
    P(s, 'a').cash = 5000;
    for (let k = 0; k < 4; k++) for (const i of RED) s = ok(s, 'a', { type: 'build', square: i });
    expect(s.bank.houses).toBe(20);
    s = ok(s, 'a', { type: 'build', square: RED[0] });
    expect(s.props[RED[0]].houses).toBe(5);
    expect(s.bank).toEqual({ houses: 24, hotels: 11 });
    expect(bad(s, 'a', { type: 'build', square: RED[0] })).toMatch(/already has a hotel/);
    s = ok(s, 'a', { type: 'sell', square: RED[0] });
    expect(s.props[RED[0]].houses).toBe(4);
    expect(s.bank).toEqual({ houses: 20, hotels: 12 });
  });
  it('refuses when the bank is out of houses or hotels', () => {
    const s = give(setup(), 'a', ...RED);
    P(s, 'a').cash = 5000;
    s.bank.houses = 0;
    expect(bad(s, 'a', { type: 'build', square: RED[0] })).toBe('The bank has no offices left (all 32 are on the board). Wait until someone sells or upgrades to an HQ.');
    expect(buildProblem(s, THEME, 'a', RED[0])).toMatch(/^The bank has no offices left/);
    RED.forEach((i) => { s.props[i].houses = 4; }); s.bank.hotels = 0;
    expect(bad(s, 'a', { type: 'build', square: RED[0] })).toBe('The bank has no HQs left (all 12 are on the board). Wait until someone sells one.');
    // the stock is part of the state every snapshot carries
    expect(s.bank).toEqual({ houses: 0, hotels: 0 });
  });
  it('selling a hotel when the bank has fewer than 4 houses gives back what it has, rest paid at half', () => {
    let s = give(setup(), 'a', ...RED);
    RED.forEach((i) => { s.props[i].houses = 5; }); s.bank.houses = 1; s.bank.hotels = 10;
    s = ok(s, 'a', { type: 'sell', square: RED[0] });
    expect(s.props[RED[0]].houses).toBe(1);
    expect(s.bank).toEqual({ houses: 0, hotels: 11 });
    expect(P(s, 'a').cash).toBe(1500 + (THEME.squares[RED[0]].house * 4) / 2);
    // still sells evenly: the other hotel must go next
    expect(bad(s, 'a', { type: 'sell', square: RED[0] })).toMatch(/evenly/);
    s = ok(s, 'a', { type: 'sell', square: RED[1] });
    expect(s.props[RED[1]].houses).toBe(0);
  });
  it('cannot build on someone else\'s property or a station', () => {
    const s = give(setup(), 'b', ...RED);
    give(s, 'a', STATIONS[0]);
    expect(buildProblem(s, THEME, 'a', RED[0])).toMatch(/do not own/);
    expect(buildProblem(s, THEME, 'a', STATIONS[0])).toMatch(/Only company/);
  });
});

describe('mortgages', () => {
  it('mortgage pays half; lifting costs half plus 10%, rounded up', () => {
    let s = give(setup(), 'a', 1);
    s = ok(s, 'a', { type: 'mortgage', square: 1 });
    expect(P(s, 'a').cash).toBe(1500 + 30);
    expect(s.props[1].mortgaged).toBe(true);
    s = ok(s, 'a', { type: 'unmortgage', square: 1 });
    expect(P(s, 'a').cash).toBe(1500 + 30 - 33);
    expect(mortgageValue({ price: 350 })).toBe(175);
    expect(unmortgageCost({ price: 350 })).toBe(193);
  });
  it('refuses while the set has buildings', () => {
    const s = give(setup(), 'a', ...RED);
    s.props[RED[1]].houses = 1;
    expect(bad(s, 'a', { type: 'mortgage', square: RED[0] })).toMatch(/Sell your buildings on Red/);
  });
  it('a mortgaged property charges no rent when landed on', () => {
    let s = give(setup(), 'b', 3);
    s.props[3].mortgaged = true;
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    expect(P(s, 'a').cash).toBe(1500);
  });
});

describe('lock-up', () => {
  it('the go-to square locks you up', () => {
    let s = setup();
    P(s, 'a').pos = 25;
    s = ok(s, 'a', { type: 'roll' }, dice(2, 3));
    expect(P(s, 'a')).toMatchObject({ pos: 10, inJail: true });
    expect(s.phase).toBe('end');
  });
  it('pay the fine before rolling', () => {
    let s = setup();
    Object.assign(P(s, 'a'), { pos: 10, inJail: true });
    s = ok(s, 'a', { type: 'payFine' });
    expect(P(s, 'a')).toMatchObject({ inJail: false, cash: 1500 - THEME.jailFine });
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    expect(P(s, 'a').pos).toBe(13);
  });
  it('use a get-out card, which goes back to its deck', () => {
    let s = setup();
    Object.assign(P(s, 'a'), { pos: 10, inJail: true, cards: ['pivot'] });
    const jf = THEME.cards.pivot.findIndex((c) => c.kind === 'jailFree');
    s.decks.pivot = s.decks.pivot.filter((i) => i !== jf);
    s = ok(s, 'a', { type: 'useCard' });
    expect(P(s, 'a').inJail).toBe(false);
    expect(P(s, 'a').cards).toEqual([]);
    expect(s.decks.pivot.at(-1)).toBe(jf);
  });
  it('rolling a double gets you out but gives no extra roll', () => {
    let s = setup();
    Object.assign(P(s, 'a'), { pos: 10, inJail: true });
    s = ok(s, 'a', { type: 'roll' }, dice(4, 4)); // -> 18
    expect(P(s, 'a')).toMatchObject({ inJail: false, pos: 18 });
    expect(['buy', 'end']).toContain(s.phase);
    if (s.phase === 'buy') s = ok(s, 'a', { type: 'buy' });
    expect(s.phase).toBe('end');
  });
  it('third failed roll: pay the fine and move', () => {
    let s = setup();
    Object.assign(P(s, 'a'), { pos: 10, inJail: true, jailTries: 2 });
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    expect(P(s, 'a')).toMatchObject({ inJail: false, pos: 13, cash: 1500 - THEME.jailFine });
  });
  it('a failed try just ends the turn', () => {
    let s = setup();
    Object.assign(P(s, 'a'), { pos: 10, inJail: true });
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    expect(P(s, 'a')).toMatchObject({ inJail: true, pos: 10, jailTries: 1 });
    expect(s.phase).toBe('end');
  });
  it('rent is still collected while locked up', () => {
    let s = give(setup(), 'b', 3);
    Object.assign(P(s, 'b'), { pos: 10, inJail: true });
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    expect(P(s, 'b').cash).toBeGreaterThan(1500);
  });
});

describe('tax and the jackpot house rule', () => {
  it('tax goes to the bank', () => {
    let s = setup();
    s = ok(s, 'a', { type: 'roll' }, dice(1, 3)); // 4 = tax 200
    expect(P(s, 'a').cash).toBe(1500 - THEME.squares[4].amount);
    expect(s.jackpot).toBe(0);
  });
  it('with the jackpot on, tax fills the pot and the rest square pays it out', () => {
    let s = setup(2, { jackpot: true });
    s = ok(s, 'a', { type: 'roll' }, dice(1, 3));
    expect(s.jackpot).toBe(THEME.squares[4].amount);
    s = ok(s, 'a', { type: 'endTurn' });
    P(s, 'b').pos = 15;
    s = ok(s, 'b', { type: 'roll' }, dice(2, 3)); // 20 rest
    expect(P(s, 'b').cash).toBe(1500 + THEME.squares[4].amount);
    expect(s.jackpot).toBe(0);
  });
});

// Put a chosen card on top of a deck and land on that deck's square.
function drawWith(s, deck, kindOrIndex, fromPos, faces) {
  const cards = THEME.cards[deck];
  const ci = typeof kindOrIndex === 'number' ? kindOrIndex : cards.findIndex(kindOrIndex);
  s.decks[deck] = [ci, ...s.decks[deck].filter((x) => x !== ci)];
  P(s, s.players[s.turn].id).pos = fromPos;
  return ok(s, s.players[s.turn].id, { type: 'roll' }, dice(...faces));
}

describe('cards', () => {
  it('advance to Start collects salary', () => {
    let s = setup();
    s = drawWith(s, 'pivot', (c) => c.kind === 'move' && c.to === 0, 0, [1, 1]);
    expect(P(s, 'a').pos).toBe(0);
    expect(P(s, 'a').cash).toBe(1500 + THEME.salary);
    expect(s.decks.pivot.length).toBe(16); // went to the bottom
  });
  it('go back three squares (no salary)', () => {
    let s = setup();
    s = drawWith(s, 'pivot', (c) => c.kind === 'moveBy', 5, [6, 6]); // 5 -> 17 (pivot) -> 14
    expect(P(s, 'a').pos).toBe(14);
  });
  it('nearest cloud: pays twice the station rent', () => {
    let s = give(setup(), 'b', 25);
    s = drawWith(s, 'pivot', (c) => c.kind === 'nearest' && c.target === 'station', 12, [2, 3]); // 17 -> 25
    expect(P(s, 'a').pos).toBe(25);
    expect(P(s, 'b').cash).toBe(1500 + 100);
  });
  it('nearest cloud unowned: may buy it', () => {
    let s = setup();
    s = drawWith(s, 'pivot', (c) => c.kind === 'nearest' && c.target === 'station', 12, [2, 3]);
    expect(s.phase).toBe('buy');
    expect(s.pendingBuy).toBe(25);
  });
  it('nearest utility: roll again and pay 20x', () => {
    let s = give(setup(), 'b', 28);
    // first roll 2+3 lands on 17 (pivot); the card's roll is 4+5 = 9 -> 180
    s = drawWith(s, 'pivot', (c) => c.kind === 'nearest' && c.target === 'utility', 12, [2, 3, 4, 5]);
    expect(P(s, 'a').pos).toBe(28);
    expect(P(s, 'b').cash).toBe(1500 + 180);
  });
  it('repairs charge per house and per hotel', () => {
    let s = give(setup(), 'a', ...RED);
    s.props[RED[0]].houses = 3; s.props[RED[1]].houses = 5;
    const card = THEME.cards.pivot.find((c) => c.kind === 'repairs');
    s = drawWith(s, 'pivot', (c) => c.kind === 'repairs', 0, [1, 1]);
    expect(P(s, 'a').cash).toBe(1500 - (3 * card.house + card.hotel));
  });
  it('pay each player / collect from each player', () => {
    let s = setup(3);
    const payEach = THEME.cards.pivot.find((c) => c.kind === 'payEach');
    s = drawWith(s, 'pivot', (c) => c.kind === 'payEach', 0, [1, 1]);
    expect(P(s, 'a').cash).toBe(1500 - 2 * payEach.amount);
    expect(P(s, 'b').cash).toBe(1500 + payEach.amount);
    let t = setup(3);
    const ce = THEME.cards.funding.find((c) => c.kind === 'collectEach');
    t = drawWith(t, 'funding', (c) => c.kind === 'collectEach', 0, [3, 4]);
    expect(P(t, 'a').cash).toBe(1500 + 2 * ce.amount);
    expect(P(t, 'c').cash).toBe(1500 - ce.amount);
  });
  it('get-out card is kept and leaves the deck', () => {
    let s = setup();
    s = drawWith(s, 'funding', (c) => c.kind === 'jailFree', 0, [3, 4]);
    expect(P(s, 'a').cards).toEqual(['funding']);
    expect(s.decks.funding.length).toBe(15);
  });
  it('go to lock-up card', () => {
    let s = setup();
    s = drawWith(s, 'funding', (c) => c.kind === 'gotojail', 0, [3, 4]);
    expect(P(s, 'a')).toMatchObject({ pos: 10, inJail: true });
    expect(P(s, 'a').cash).toBe(1500);
  });
  it('collect and pay cards', () => {
    let s = setup();
    const c = THEME.cards.funding.find((x) => x.kind === 'collect');
    s = drawWith(s, 'funding', (x) => x === c, 0, [3, 4]);
    expect(P(s, 'a').cash).toBe(1500 + c.amount);
    let t = setup();
    const p = THEME.cards.funding.find((x) => x.kind === 'pay');
    t = drawWith(t, 'funding', (x) => x === p, 0, [3, 4]);
    expect(P(t, 'a').cash).toBe(1500 - p.amount);
  });
});

describe('auctions', () => {
  it('declining starts an auction; highest bid wins and pays', () => {
    let s = setup(3);
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    s = ok(s, 'a', { type: 'decline' });
    expect(s.phase).toBe('auction');
    s = ok(s, 'b', { type: 'bid', amount: 20 });
    bad(s, 'c', { type: 'bid', amount: 20 }); // must beat it
    s = ok(s, 'c', { type: 'bid', amount: 35 });
    bad(s, 'c', { type: 'auctionPass' }); // leader cannot drop out
    bad(s, 'a', { type: 'bid', amount: 99999 }); // more than cash
    s = ok(s, 'a', { type: 'auctionPass' });
    s = ok(s, 'b', { type: 'auctionPass' });
    expect(s.props[3].owner).toBe('c');
    expect(P(s, 'c').cash).toBe(1500 - 35);
    expect(s.phase).toBe('end');
    expect(s.players[s.turn].id).toBe('a');
  });
  it('no bids: stays with the bank', () => {
    let s = setup();
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    s = ok(s, 'a', { type: 'decline' });
    s = ok(s, 'a', { type: 'auctionPass' });
    s = ok(s, 'b', { type: 'auctionPass' });
    expect(s.props[3].owner).toBe(null);
    expect(s.phase).toBe('end');
  });
  it('the room clock closes an auction to the top bidder', () => {
    let s = setup(3);
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    s = ok(s, 'a', { type: 'decline' });
    s = ok(s, 'b', { type: 'bid', amount: 10 });
    s = ok(s, '__system__', { type: 'auctionClose' });
    expect(s.props[3].owner).toBe('b');
  });
  it('a double before the auction still gives another roll after it', () => {
    let s = setup();
    s = ok(s, 'a', { type: 'roll' }, dice(3, 3)); // 6 Meesho, double
    s = ok(s, 'a', { type: 'decline' });
    s = ok(s, '__system__', { type: 'auctionClose' });
    expect(s.phase).toBe('roll');
  });
  it('with auctions off, declining just passes', () => {
    let s = setup(2, { auctions: false });
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    s = ok(s, 'a', { type: 'decline' });
    expect(s.phase).toBe('end');
    expect(s.props[3].owner).toBe(null);
  });
});

describe('trades', () => {
  it('propose and accept swaps cash, properties and cards', () => {
    let s = give(setup(), 'a', 1);
    give(s, 'b', 3);
    P(s, 'b').cards = ['pivot'];
    s = ok(s, 'a', { type: 'proposeTrade', to: 'b', give: { cash: 100, props: [1] }, get: { props: [3], cards: 1 } });
    expect(s.trades).toHaveLength(1);
    bad(s, 'a', { type: 'acceptTrade', id: s.trades[0].id }); // only the receiver accepts
    s = ok(s, 'b', { type: 'acceptTrade', id: s.trades[0].id });
    expect(s.props[1].owner).toBe('b');
    expect(s.props[3].owner).toBe('a');
    expect(P(s, 'a').cash).toBe(1400);
    expect(P(s, 'b').cash).toBe(1600);
    expect(P(s, 'a').cards).toEqual(['pivot']);
    expect(s.trades).toHaveLength(0);
  });
  it('decline and cancel close the offer', () => {
    let s = give(setup(), 'a', 1);
    s = ok(s, 'a', { type: 'proposeTrade', to: 'b', give: { props: [1] }, get: { cash: 50 } });
    s = ok(s, 'b', { type: 'declineTrade', id: s.trades[0].id });
    expect(s.trades).toHaveLength(0);
    s = ok(s, 'a', { type: 'proposeTrade', to: 'b', give: { props: [1] }, get: { cash: 50 } });
    bad(s, 'b', { type: 'cancelTrade', id: s.trades[0].id });
    s = ok(s, 'a', { type: 'cancelTrade', id: s.trades[0].id });
    expect(s.trades).toHaveLength(0);
  });
  it('refuses property you do not own, cash you lack, buildings in the set, empty offers', () => {
    const s = give(setup(), 'a', ...RED);
    bad(s, 'a', { type: 'proposeTrade', to: 'b', give: { props: [6] }, get: {} });
    bad(s, 'a', { type: 'proposeTrade', to: 'b', give: { cash: 99999 }, get: {} });
    bad(s, 'a', { type: 'proposeTrade', to: 'b', give: {}, get: {} });
    bad(s, 'a', { type: 'proposeTrade', to: 'a', give: { cash: 1 }, get: {} });
    s.props[RED[1]].houses = 1;
    expect(bad(s, 'a', { type: 'proposeTrade', to: 'b', give: { props: [RED[0]] }, get: {} })).toMatch(/Sell A's buildings on Red/);
  });
  it('re-checks at acceptance: an offer for cash that was spent fails', () => {
    let s = give(setup(), 'a', 1);
    s = ok(s, 'a', { type: 'proposeTrade', to: 'b', give: { props: [1] }, get: { cash: 1000 } });
    P(s, 'b').cash = 10;
    bad(s, 'b', { type: 'acceptTrade', id: s.trades[0].id });
  });
  it('receiving a mortgaged property costs 10% interest', () => {
    let s = give(setup(), 'a', TRILLION[1]); // price 400, mortgage 200, fee 20
    s.props[TRILLION[1]].mortgaged = true;
    s = ok(s, 'a', { type: 'proposeTrade', to: 'b', give: { props: [TRILLION[1]] }, get: { cash: 100 } });
    s = ok(s, 'b', { type: 'acceptTrade', id: s.trades[0].id });
    expect(P(s, 'b').cash).toBe(1500 - 100 - 20);
    expect(s.props[TRILLION[1]]).toMatchObject({ owner: 'b', mortgaged: true });
  });
});

describe('debts and bankruptcy', () => {
  it('short of cash: a debt blocks play until paid after raising money', () => {
    let s = give(setup(), 'b', 3);
    give(s, 'a', 1);
    s.props[3].houses = 5; // force a big rent (seed set needs both, but rent tiers read houses)
    give(s, 'b', 1); s.props[1].owner = 'b';
    give(s, 'a', 39);
    P(s, 'a').cash = 100;
    const rent = THEME.squares[3].rent[5];
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    expect(s.debts).toHaveLength(1);
    expect(whoMustAct(s)).toBe('a');
    bad(s, 'a', { type: 'endTurn' });
    bad(s, 'a', { type: 'payDebt' });
    s = ok(s, 'a', { type: 'mortgage', square: 39 }); // +200
    expect(P(s, 'a').cash).toBe(300);
    if (rent > 300) {
      s = ok(s, 'a', { type: 'bankrupt' });
      expect(P(s, 'a').bankrupt).toBe(true);
    } else {
      s = ok(s, 'a', { type: 'payDebt' });
      expect(s.debts).toHaveLength(0);
    }
  });
  it('bankrupt to a player: cash, properties and cards go to the creditor; last player wins', () => {
    let s = give(setup(), 'b', 3, 11, 18);
    s.props[3].houses = 5; s.props[11].houses = 4; s.props[18].houses = 4;
    give(s, 'a', 6, 39);
    s.props[39].mortgaged = true;
    P(s, 'a').cash = 10;
    P(s, 'a').cards = ['funding'];
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2)); // rent at 3 = hotel
    expect(s.debts[0]).toMatchObject({ from: 'a', to: 'b' });
    const bCash = P(s, 'b').cash;
    s = ok(s, 'a', { type: 'bankrupt' });
    expect(P(s, 'a').bankrupt).toBe(true);
    expect(s.props[6].owner).toBe('b');
    expect(s.props[39]).toMatchObject({ owner: 'b', mortgaged: true });
    expect(P(s, 'b').cards).toEqual(['funding']);
    expect(P(s, 'b').cash).toBe(bCash + 10 - 20); // +10 cash, -10% interest on the mortgaged 400 property
    expect(s.phase).toBe('over');
    expect(s.winner).toBe('b');
    bad(s, 'b', { type: 'roll' });
  });
  it('bankrupt to the bank: buildings return, properties are auctioned, game goes on', () => {
    let s = setup(3);
    give(s, 'a', 1, 9);
    s.props[1].houses = 1; s.props[9].houses = 1; // can raise 5 + 50 + 90 = 145 < 200
    s.bank.houses -= 2;
    P(s, 'a').cash = 5;
    s = ok(s, 'a', { type: 'roll' }, dice(1, 3)); // tax 200
    expect(s.debts[0]).toMatchObject({ from: 'a', to: null });
    s = ok(s, 'a', { type: 'bankrupt' });
    expect(P(s, 'a').bankrupt).toBe(true);
    expect(s.bank.houses).toBe(32);
    expect(s.phase).toBe('auction');
    expect(s.auction.active).not.toContain('a');
    const queued = [s.auction.square, ...s.auctionQueue].sort((x, y) => x - y);
    expect(queued).toEqual([1, 9]);
    s = ok(s, 'b', { type: 'bid', amount: 40 });
    s = ok(s, 'c', { type: 'auctionPass' });
    expect(s.props[queued[0]].owner).toBe('b');
    s = ok(s, '__system__', { type: 'auctionClose' });
    expect(s.phase).toBe('roll');
    expect(s.players[s.turn].id).toBe('b');
  });
  it('bankrupt to the bank with auctions off: properties simply return', () => {
    let s = setup(3, { auctions: false });
    give(s, 'a', 6);
    P(s, 'a').cash = 5;
    s = ok(s, 'a', { type: 'roll' }, dice(1, 3));
    s = ok(s, 'a', { type: 'bankrupt' });
    expect(s.props[6].owner).toBe(null);
    expect(s.players[s.turn].id).toBe('b');
  });
  it('cannot declare bankruptcy without a debt', () => {
    bad(setup(), 'a', { type: 'bankrupt' });
  });
  it('a debt from "collect from each" falls on another player', () => {
    let s = setup(3);
    P(s, 'c').cash = 0;
    s = drawWith(s, 'funding', (c) => c.kind === 'collectEach', 0, [3, 4]);
    expect(s.debts[0].from).toBe('c');
    expect(whoMustAct(s)).toBe('c');
    bad(s, 'a', { type: 'endTurn' });
    s = ok(s, 'c', { type: 'bankrupt' });
    expect(P(s, 'c').bankrupt).toBe(true);
    expect(s.players[s.turn].id).toBe('a'); // still a's turn
    s = ok(s, 'a', { type: 'endTurn' });
    expect(s.players[s.turn].id).toBe('b');
  });
});

describe('QA fixes (v0.2.2)', () => {
  it('F7: with a bank debt and a player debt, the estate goes to the player creditor', () => {
    let s = give(setup(3), 'b', 3);
    s.props[3].houses = 0;
    give(s, 'a', 6);
    Object.assign(P(s, 'a'), { pos: 10, inJail: true, jailTries: 2, cash: 20 });
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2)); // third failed try: fine 50 to the bank, then rent at 13? no: 10+3 = 13
    // make sure there is a bank debt first and a player debt second
    s.debts = [{ from: 'a', to: null, amount: 50, reason: 'fine' }, { from: 'a', to: 'b', amount: 500, reason: 'rent' }];
    P(s, 'a').cash = 0;
    s.props[6].mortgaged = true;
    s = ok(s, 'a', { type: 'bankrupt' });
    expect(s.props[6].owner).toBe('b');
    expect(s.phase).not.toBe('auction');
  });
  it('F8: no bankruptcy while selling and mortgaging could still pay', () => {
    const s = give(setup(), 'a', 1, 3);
    s.debts = [{ from: 'a', to: 'b', amount: 50, reason: 'rent' }];
    P(s, 'a').cash = 40;
    expect(liquidationValue(s, THEME, 'a')).toBe(40 + 30 + 30);
    expect(bad(s, 'a', { type: 'bankrupt' })).toMatch(/still raise/);
    s.debts[0].amount = 500;
    ok(s, 'a', { type: 'bankrupt' });
  });
  it('F16: a creditor who cannot pay the 10% interest gets a debt for it', () => {
    let s = give(setup(3), 'a', 39);
    s.props[39].mortgaged = true; // interest 20
    P(s, 'b').cash = 5;
    s.debts = [{ from: 'a', to: 'b', amount: 900, reason: 'rent' }];
    P(s, 'a').cash = 0;
    s = ok(s, 'a', { type: 'bankrupt' });
    expect(s.props[39].owner).toBe('b');
    expect(s.debts[0]).toMatchObject({ from: 'b', to: null, amount: 20 });
  });
  it('host forfeit: an absent current player leaves, assets go to the bank, the turn moves on', () => {
    let s = give(setup(3, { auctions: false }), 'a', 6);
    s = ok(s, '__system__', { type: 'forfeit', pid: 'a' });
    expect(P(s, 'a').bankrupt).toBe(true);
    expect(s.props[6].owner).toBe(null);
    expect(s.players[s.turn].id).toBe('b');
    expect(s.phase).toBe('roll');
    bad(s, 'b', { type: 'forfeit', pid: 'c' }); // players cannot use it
  });
  it('host forfeit during the absent player\'s own auction: the turn moves on after it', () => {
    let s = setup(3);
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    s = ok(s, 'a', { type: 'decline' });
    s = ok(s, '__system__', { type: 'forfeit', pid: 'a' });
    expect(s.phase).toBe('auction');
    expect(s.auction.active).not.toContain('a');
    s = ok(s, 'b', { type: 'bid', amount: 10 });
    s = ok(s, '__system__', { type: 'auctionClose' });
    expect(s.props[3].owner).toBe('b');
    expect(s.players[s.turn].id).toBe('b');
    expect(s.phase).toBe('roll');
  });
  it('F5: every roll bumps rollNo (the server restarts the turn clock on it)', () => {
    let s = setup();
    s = ok(s, 'a', { type: 'roll' }, dice(2, 2));
    expect(s.rollNo).toBe(1);
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    expect(s.rollNo).toBe(2);
  });
  it('F4: the turn timer is on (90 s) by default', () => {
    expect(setup().settings.turnTimer).toBe(90);
  });
});

describe('clock and ending', () => {
  it('timeout auto-rolls, auto-declines and auto-ends', () => {
    let s = setup();
    s = ok(s, '__system__', { type: 'timeout' }, dice(1, 2));
    expect(s.phase).toBe('buy');
    s = ok(s, '__system__', { type: 'timeout' });
    expect(s.phase).toBe('auction');
    s = ok(s, '__system__', { type: 'auctionClose' });
    s = ok(s, '__system__', { type: 'timeout' });
    expect(s.players[s.turn].id).toBe('b');
  });
  it('host can end early: highest net worth wins', () => {
    let s = give(setup(3), 'c', 39);
    s = ok(s, '__system__', { type: 'endEarly' });
    expect(s.phase).toBe('over');
    expect(s.winner).toBe('c');
    expect(netWorth(s, THEME, 'c')).toBe(1500 + 200);
  });
  it('bankrupt players are skipped in turn order', () => {
    let s = setup(3);
    P(s, 'b').bankrupt = true;
    s = ok(s, 'a', { type: 'roll' }, dice(1, 3));
    s = ok(s, 'a', { type: 'endTurn' });
    expect(s.players[s.turn].id).toBe('c');
  });
});

describe('purity', () => {
  it('act never mutates the input state', () => {
    const s = setup();
    const before = JSON.stringify(s);
    act(s, 'a', { type: 'roll' }, THEME, dice(1, 2));
    act(s, 'b', { type: 'roll' }, THEME, dice(1, 2));
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe('final standings (v0.3.0 history)', () => {
  it('records the order players go out, and places the last one out higher', () => {
    let s = setup(4, { auctions: false });
    s = ok(s, '__system__', { type: 'forfeit', pid: 'c' });
    s = ok(s, '__system__', { type: 'forfeit', pid: 'a' });
    expect(P(s, 'c').outNo).toBe(1);
    expect(P(s, 'a').outNo).toBe(2);
    s = ok(s, '__system__', { type: 'forfeit', pid: 'b' });
    expect(s.phase).toBe('over');
    expect(s.winner).toBe('d');
    expect(finalStandings(s, THEME)).toEqual([
      { id: 'd', place: 1, netWorth: 1500, bankrupt: false },
      { id: 'b', place: 2, netWorth: 0, bankrupt: true },
      { id: 'a', place: 3, netWorth: 0, bankrupt: true },
      { id: 'c', place: 4, netWorth: 0, bankrupt: true },
    ]);
  });
  it('ended early: the winner first, then the players still in by net worth, then the bankrupt', () => {
    let s = give(setup(4, { auctions: false }), 'c', 39); // c: 1500 + 200 mortgage value
    P(s, 'b').cash = 1600;
    s = ok(s, '__system__', { type: 'forfeit', pid: 'a' });
    s = ok(s, '__system__', { type: 'endEarly' });
    expect(s.winner).toBe('c');
    expect(s.endedBy).toBe('host');
    expect(s.log.at(-1).text).toMatch(/^The host ended the game\. C wins/);
    expect(finalStandings(s, THEME).map((r) => [r.id, r.place, r.netWorth])).toEqual([['c', 1, 1700], ['b', 2, 1600], ['d', 3, 1500], ['a', 4, 0]]);
  });
  it('everyone out ends the game with no winner (removals only)', () => {
    let s = setup(2, { auctions: false });
    P(s, 'b').bankrupt = true; // b already out
    s = ok(s, '__system__', { type: 'forfeit', pid: 'a' });
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(null);
    expect(finalStandings(s, THEME).map((r) => r.place)).toEqual([1, 2]);
  });
});

describe('resign (v0.3.2)', () => {
  it('out of turn, owing a player: that player takes everything', () => {
    let s = give(setup(3), 'b', ...GREEN);
    s.props[GREEN[0]].houses = 1; // a building goes back to the bank; its half value joins the estate
    s.debts = [{ from: 'b', to: 'c', amount: 900, reason: 'rent' }];
    P(s, 'b').cash = 100;
    s = ok(s, 'b', { type: 'resign' });
    expect(P(s, 'b').bankrupt).toBe(true);
    expect(GREEN.map((i) => s.props[i].owner)).toEqual(['c', 'c', 'c']);
    expect(P(s, 'c').cash).toBe(1500 + 100 + Math.floor(THEME.squares[GREEN[0]].house / 2));
    expect(s.log.some((l) => l.text === 'B resigned.')).toBe(true);
    expect(s.players[s.turn].id).toBe('a'); // not b's turn: nothing else moves
    expect(s.debts).toEqual([]);
  });
  it('owing nobody: the bank takes it and auctions the properties one by one', () => {
    let s = give(setup(3), 'b', 6, 8);
    s = ok(s, 'b', { type: 'resign' });
    expect(s.phase).toBe('auction');
    expect(s.auction.square).toBe(6);
    expect(s.auctionQueue).toEqual([8]);
    expect(s.auction.active).not.toContain('b');
  });
  it('on your own turn with auctions off: properties go back unowned and the turn moves on', () => {
    let s = give(setup(3, { auctions: false }), 'a', 6);
    s = ok(s, 'a', { type: 'resign' });
    expect(s.props[6].owner).toBe(null);
    expect(s.players[s.turn].id).toBe('b');
    expect(s.phase).toBe('roll');
  });
  it('the second-to-last player resigning ends the game; an out player cannot resign again', () => {
    let s = setup(2);
    s = ok(s, 'b', { type: 'resign' });
    expect(s.phase).toBe('over');
    expect(s.winner).toBe('a');
    let t = setup(3, { auctions: false });
    t = ok(t, 'c', { type: 'resign' });
    expect(bad(t, 'c', { type: 'resign' })).toMatch(/out of the game/);
  });
  it('during an auction, the top bidder resigning is dropped from it', () => {
    let s = setup(3);
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    s = ok(s, 'a', { type: 'decline' });
    s = ok(s, 'c', { type: 'bid', amount: 40 });
    s = ok(s, 'c', { type: 'resign' });
    expect(s.auction.bidder).toBe(null);
    expect(s.auction.active).not.toContain('c');
  });
});

describe('Business rules: colours, colourless tickets, rest house, first lap', () => {
  const COLOURS = ['red', 'blue', 'green', 'yellow'];
  it('has four colours, every side of the board has all four, and neighbours never match', () => {
    const companies = THEME.squares.map((sq, i) => ({ ...sq, i })).filter((sq) => sq.type === 'property');
    expect(new Set(companies.map((c) => c.group))).toEqual(new Set(COLOURS));
    for (let side = 0; side < 4; side++) expect(new Set(companies.filter((c) => Math.floor(c.i / 10) === side).map((c) => c.group)).size).toBe(4);
    companies.forEach((c, k) => expect(c.group).not.toBe(companies[(k + 1) % companies.length].group));
  });
  it('colourless tickets cost more than the average company, start at a higher rent, and cannot be built on', () => {
    const co = THEME.squares.filter((sq) => sq.type === 'property');
    const avg = co.reduce((n, sq) => n + sq.price, 0) / co.length;
    const s = give(setup(), 'a', ...STATIONS, ...UTILS);
    for (const i of [...STATIONS, ...UTILS]) {
      expect(THEME.squares[i].price).toBeGreaterThan(avg);
      expect(buildProblem(s, THEME, 'a', i)).toMatch(/Only company/);
    }
    expect(THEME.stationRent[0]).toBeGreaterThanOrEqual(Math.max(...co.map((sq) => sq.rent[0])));
  });
  it('two players can hold three of one colour each, and their buildings do not block each other', () => {
    let s = give(setup(), 'a', 1, 9, 16);
    give(s, 'b', 23, 29, 37);
    P(s, 'a').cash = 9000; P(s, 'b').cash = 9000;
    for (const i of [1, 9, 16, 1]) s = ok(s, 'a', { type: 'build', square: i });
    s = ok(s, 'b', { type: 'mortgage', square: 37 }); // a's buildings do not matter to b
    s = ok(s, 'b', { type: 'unmortgage', square: 37 });
    s = ok(s, 'b', { type: 'build', square: 23 });
    s = ok(s, 'a', { type: 'sell', square: 1 });
    expect([s.props[1].houses, s.props[23].houses]).toEqual([1, 1]);
  });
  it('the rest square costs the next turn once; the rule can be switched off', () => {
    let s = setup(2);
    P(s, 'a').pos = 15;
    s = ok(s, 'a', { type: 'roll' }, dice(2, 3));
    s = ok(s, 'a', { type: 'endTurn' });
    for (const back of ['b', 'a']) { // b plays twice, then a is back
      s = ok(s, 'b', { type: 'roll' }, dice(1, 3));
      s = ok(s, 'b', { type: 'endTurn' });
      expect(s.players[s.turn].id).toBe(back);
      P(s, 'b').pos = 0;
    }
    let off = setup(2, { restSkip: false });
    P(off, 'a').pos = 15;
    off = ok(off, 'a', { type: 'roll' }, dice(2, 3));
    expect(P(off, 'a').skipNext).toBeFalsy();
  });
  it('when everyone is resting the game still moves on', () => {
    let s = setup(2);
    s.players.forEach((p) => { p.skipNext = true; });
    s.phase = 'end';
    s = ok(s, 'a', { type: 'endTurn' });
    expect(s.phase).toBe('roll');
  });
  it('first lap rule: no buying until you have passed Start', () => {
    let s = setup(2, { firstLap: true });
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    expect(s.phase).toBe('end');
    s = ok(s, 'a', { type: 'endTurn' });
    P(s, 'b').pos = 38;
    s = ok(s, 'b', { type: 'roll' }, dice(1, 2)); // 38 -> 1, past Start
    expect(s.phase).toBe('buy');
  });
});
