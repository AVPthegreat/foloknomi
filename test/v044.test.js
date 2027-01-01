// v0.4.4 rules: mortgage and sell offices during an auction (bidders only), test mode (host-picked dice, announced),
// the debt clock switch (autoRaise, default OFF), and the IPO rule taken out of play (OFF, hidden, forced off on restore).
import { describe, it, expect } from 'vitest';
import THEME from '../shared/theme.js';
import {
  createGame, act, cleanSettings, defaultSettings, migrateGame, mortgageValue, ruleOn, inAuction,
  HOUSE_RULES, RULE_KEYS, HIDDEN_RULES, ROOM_SWITCHES, IPO_PAY,
} from '../shared/engine.js';

const IDS = ['a', 'b', 'c'];
const setup = (settings = {}, n = 3) => createGame({ players: IDS.slice(0, n).map((id) => ({ id, name: id.toUpperCase() })), settings, theme: THEME, rng: () => 0.3 });
const P = (s, id) => s.players.find((p) => p.id === id);
const ok = (r) => { if (r.error) throw new Error(r.error); return r.state; };
const props = Object.keys(THEME.squares).map(Number).filter((i) => THEME.squares[i].type === 'property');
const groupOf = (g) => props.filter((i) => THEME.squares[i].group === g);
const GROUP = THEME.squares[props[0]].group;

// an auction on a free square, started by 'a' declining it; a, b, c all bidding
function auction(settings = {}) {
  let s = setup({ auctions: true, ...settings });
  s.turn = 0;
  const free = props.find((i) => !groupOf(GROUP).includes(i));
  s.phase = 'buy'; s.pendingBuy = free; P(s, s.players[0].id).pos = free;
  s = ok(act(s, s.players[0].id, { type: 'decline' }, THEME));
  return { s, free };
}

describe('v0.4.4 mortgage and sell during an auction', () => {
  it('a bidder mortgages a company mid-auction (cash up by the mortgage value), then can bid more than before', () => {
    const { s: s0 } = auction();
    expect(s0.phase).toBe('auction');
    const bidder = s0.auction.active[1];
    const mine = groupOf(GROUP)[0];
    s0.props[mine].owner = bidder;
    P(s0, bidder).cash = 100;
    const before = P(s0, bidder).cash;
    expect(inAuction(s0, bidder)).toBe(true);
    const s1 = ok(act(s0, bidder, { type: 'mortgage', square: mine }, THEME));
    expect(s1.props[mine].mortgaged).toBe(true);
    expect(P(s1, bidder).cash).toBe(before + mortgageValue(THEME.squares[mine]));
    expect(s1.phase).toBe('auction');
    expect(s1.auction.bidSeq || 0).toBe(s0.auction.bidSeq || 0); // the auction clock (reset by bids only) keeps running
    const bid = before + 10;
    const s2 = ok(act(s1, bidder, { type: 'bid', amount: bid }, THEME));
    expect(s2.auction.high).toBe(bid);
    expect(s2.auction.bidder).toBe(bidder);
  });
  it('a bidder sells an office mid-auction; building, unmortgaging and trading still wait', () => {
    const { s: s0 } = auction();
    const bidder = s0.auction.active[1];
    const set = groupOf(GROUP);
    for (const i of set) { s0.props[i].owner = bidder; s0.props[i].houses = 1; }
    s0.bank.houses -= set.length;
    const cash = P(s0, bidder).cash;
    const s1 = ok(act(s0, bidder, { type: 'sell', square: set[0] }, THEME));
    expect(s1.props[set[0]].houses).toBe(0);
    expect(P(s1, bidder).cash).toBe(cash + Math.floor(THEME.squares[set[0]].house / 2));
    expect(act(s1, bidder, { type: 'build', square: set[0] }, THEME).error).toMatch(/auction/);
    expect(act(s1, bidder, { type: 'proposeTrade', to: 'a', give: { cash: 1 }, get: {} }, THEME).error).toMatch(/auction/);
  });
  it('a player who dropped out (or was never in) cannot mortgage while the auction runs', () => {
    const { s: s0 } = auction();
    const quitter = s0.auction.active.find((x) => x !== s0.auction.bidder);
    const s1 = ok(act(s0, quitter, { type: 'auctionPass' }, THEME));
    if (s1.phase !== 'auction') return; // (an auction of two ends when one drops out)
    const mine = groupOf(GROUP)[0];
    s1.props[mine].owner = quitter;
    expect(act(s1, quitter, { type: 'mortgage', square: mine }, THEME).error).toMatch(/Wait for the auction/);
  });
});

describe('v0.4.4 test mode', () => {
  it('OFF by default; the system action picks the next roll only when test mode is on; the roll uses it once, logged', () => {
    expect(defaultSettings(THEME).testMode).toBe(false);
    const off = setup();
    expect(act(off, '__system__', { type: 'pickDice', dice: [4, 3] }, THEME).error).toMatch(/Test mode is off/);
    let s = setup({ testMode: true });
    expect(s.settings.testMode).toBe(true);
    expect(act(s, 'a', { type: 'pickDice', dice: [4, 3] }, THEME).error).toMatch(/Only the host/);
    expect(act(s, '__system__', { type: 'pickDice', dice: [0, 7] }, THEME).error).toMatch(/1 to 6/);
    expect(act(s, '__system__', { type: 'pickDice', dice: [2] }, THEME).error).toMatch(/1 to 6/);
    s = ok(act(s, '__system__', { type: 'pickDice', dice: [4, 3] }, THEME));
    expect(s.testPick).toEqual({ dice: [4, 3] });
    expect(s.log.at(-1).text).toBe('Test mode: host picked 4+3 for the next roll.');
    const mover = s.players[s.turn].id;
    s = ok(act(s, mover, { type: 'roll' }, THEME, () => 0.99));
    expect(s.dice).toEqual([4, 3]);
    expect(s.pickedRoll).toEqual({ rollNo: s.rollNo, dice: [4, 3] });
    expect(s.testPick).toBe(null);
    expect(s.log.some((l) => /rolls 4 and 3 \(test mode: host picked\)/.test(l.text))).toBe(true);
    expect(P(s, mover).pos).toBe(7);
  });
  it('a picked double works like a double; the next roll without a pick is random again', () => {
    let s = setup({ testMode: true });
    s = ok(act(s, '__system__', { type: 'pickDice', dice: [2, 2] }, THEME));
    const mover = s.players[s.turn].id;
    s = ok(act(s, mover, { type: 'roll' }, THEME));
    expect(s.doubles).toBe(1);
    expect(s.rollAgain).toBe(true);
    if (s.phase === 'buy') s = ok(act(s, mover, { type: 'buy' }, THEME));
    if (s.phase === 'roll') {
      s = ok(act(s, mover, { type: 'roll' }, THEME, () => 0.5));
      expect(s.dice).toEqual([4, 4]);
      expect(s.pickedRoll).toBe(null);
    }
  });
  it('cleanSettings takes testMode and autoRaise as booleans', () => {
    const c = cleanSettings({ testMode: 1, autoRaise: 'yes' }, defaultSettings(THEME));
    expect([c.testMode, c.autoRaise]).toEqual([true, true]);
    expect(ROOM_SWITCHES.map((r) => r.key)).toEqual(['autoRaise', 'testMode']);
  });
});

describe('v0.4.4 no automatic mortgage: autoRaise', () => {
  it('OFF for new rooms and for games restored from v0.4.3 (missing key)', () => {
    expect(defaultSettings(THEME).autoRaise).toBe(false);
    expect(setup().settings.autoRaise).toBe(false);
    const old = setup();
    delete old.settings.autoRaise; delete old.settings.testMode; delete old.testPick;
    migrateGame(old, THEME);
    expect(old.settings.autoRaise).toBe(false);
    expect(old.settings.testMode).toBe(false);
    expect(old.testPick).toBe(null);
  });
  it('a room that switched it on keeps it through a restore', () => {
    const s = setup({ autoRaise: true });
    migrateGame(s, THEME);
    expect(s.settings.autoRaise).toBe(true);
  });
});

describe('v0.4.4 IPO out of play', () => {
  it('not listed (lobby and rules sheet read HOUSE_RULES), OFF by default, no IPO money when 3 of a colour are bought', () => {
    expect(RULE_KEYS).not.toContain('ipo');
    expect(HOUSE_RULES.map((r) => r.key)).not.toContain('ipo');
    expect(HIDDEN_RULES.map((r) => r.key)).toEqual(['ipo']);
    expect(defaultSettings(THEME).ipo).toBe(false);
    const s = setup();
    expect(ruleOn(s, 'ipo')).toBe(false);
    expect(JSON.stringify(THEME.rulesPanel || THEME.rules_panel || [])).not.toMatch(/"IPO"/);
    expect(THEME.rulesText).not.toMatch(/\nIPO:/);
    // buy the third company of a colour: nobody pays IPO money
    const set = groupOf(GROUP);
    let g = setup({}, 2);
    g.turn = 0;
    const me = g.players[0].id;
    set.slice(0, 2).forEach((i) => { g.props[i].owner = me; });
    g.phase = 'buy'; g.pendingBuy = set[2]; P(g, me).pos = set[2];
    const other = g.players[1].id;
    const cashOther = P(g, other).cash;
    g = ok(act(g, me, { type: 'buy' }, THEME));
    expect(P(g, other).cash).toBe(cashOther);
    expect(g.log.some((l) => /^IPO!/.test(l.text))).toBe(false);
    expect(IPO_PAY).toBe(1000); // the code path stays
  });
  it('a restored game that had IPO on gets it forced OFF', () => {
    const s = setup({ ipo: true });
    expect(s.settings.ipo).toBe(true); // an explicit setting still reaches the (hidden) code path
    migrateGame(s, THEME);
    expect(s.settings.ipo).toBe(false);
    expect(ruleOn(s, 'ipo')).toBe(false);
  });
});

describe('v0.4.4 builds: costs shown first, no centre takeover for others', async () => {
  const { beatMs } = await import('../shared/beats.js');
  const { buildPillText } = await import('../client/src/game/buildNote.js');
  const { dryRun, sellProblem: uiSell, mortgageProblem: uiMort } = await import('../client/src/dialogs/rules.js');
  it('build and office-sale beats take no centre time for anyone (watchers and the builder)', () => {
    for (const own of [true, false]) {
      expect(beatMs({ kind: 'build', square: 1, pid: 'a' }, own)).toBe(0);
      expect(beatMs({ kind: 'sellb', square: 1, pid: 'a' }, own)).toBe(0);
    }
    expect(beatMs({ kind: 'rent' }, true)).toBe(3000); // your own reading time is unchanged
  });
  it('one combined line for a run of builds', () => {
    const set = groupOf(GROUP);
    const g = setup();
    const name = (i) => THEME.squares[i].name;
    expect(buildPillText({ pid: 'b', kind: 'build', count: 1, squares: [set[0]] }, g, 'a')).toBe(`B built an office on ${name(set[0])}`);
    expect(buildPillText({ pid: 'a', kind: 'build', count: 3, squares: set.slice(0, 3) }, g, 'a')).toBe(`You built 3 offices on ${set.slice(0, 3).map(name).join(', ')}`);
    g.props[set[0]].houses = 5;
    expect(buildPillText({ pid: 'b', kind: 'build', count: 1, squares: [set[0]] }, g, 'a')).toBe(`B built an HQ on ${name(set[0])}`);
    expect(buildPillText({ pid: 'b', kind: 'sellb', count: 2, squares: [set[0]] }, g, 'a')).toBe(`B sold 2 buildings on ${name(set[0])}`);
  });
  it('the Build dialog cost is the engine\'s real cost (a dry run), office and HQ', () => {
    const set = groupOf(GROUP);
    const s = setup();
    for (const i of set) s.props[i].owner = 'a';
    const r = dryRun(s, THEME, 'a', { type: 'build', square: set[0] });
    expect(-r.cash).toBe(THEME.squares[set[0]].house);
    for (const i of set) s.props[i].houses = 4;
    const hq = dryRun(s, THEME, 'a', { type: 'build', square: set[0] });
    expect(-hq.cash).toBe(THEME.squares[set[0]].house);
  });
  it('the dialogs let a bidder sell and mortgage during an auction, and nobody else', () => {
    const { s } = auction();
    const bidder = s.auction.active[1];
    const out = 'zz';
    const mine = groupOf(GROUP)[0];
    s.props[mine].owner = bidder;
    expect(uiMort(s, THEME, bidder, mine)).toBe(null);
    expect(uiMort(s, THEME, out, mine)).toMatch(/Wait for the auction/);
    expect(uiSell(s, THEME, out, mine)).toMatch(/Wait for the auction/);
  });
});
