// v0.4.0 (1 Jan 2027): the real tech board and the rules that come with it.
import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import THEME from '../shared/theme.js';
import {
  RULE_KEYS, ALL_RULE_KEYS, createGame, act, rentFor, buildProblem, mortgageProblem, cleanSettings, defaultSettings, rollDice, ownsSet, buildableGroups,
} from '../shared/engine.js';
import { ROOT } from './server-helpers.js';

const dice = (...faces) => { let i = 0; return () => { const v = faces[i % faces.length]; i += 1; return (v - 0.5) / 6; }; };
const IDS = ['a', 'b', 'c', 'd'];
const RULES_OFF = Object.fromEntries(ALL_RULE_KEYS.map((k) => [k, false])); // v0.4.2 house rules off: these tests pin the older rules
const setup = (n = 2, settings = {}) => createGame({ players: IDS.slice(0, n).map((id) => ({ id, name: id.toUpperCase() })), settings: { ...RULES_OFF, ...settings }, theme: THEME, rng: () => 0.3 });
const ok = (s, pid, a, rng = Math.random) => { const r = act(s, pid, a, THEME, rng); if (r.error) throw new Error(r.error); return r.state; };
const P = (s, id) => s.players.find((p) => p.id === id);
const give = (s, pid, ...idx) => { idx.forEach((i) => { s.props[i].owner = pid; }); return s; };
const companies = THEME.squares.map((q, i) => ({ ...q, i })).filter((q) => q.type === 'property');
const ofColour = (g) => companies.filter((q) => q.group === g).map((q) => q.i);
const RED = ofColour('red');

describe('v0.4 board data', () => {
  it('four colours with the contract colours; clouds and utilities keep their greys', () => {
    expect(THEME.groups.red).toEqual({ name: 'Red', color: '#FF5A36' });
    expect(THEME.groups.blue).toEqual({ name: 'Blue', color: '#3D5AFE' });
    expect(THEME.groups.green).toEqual({ name: 'Green', color: '#1FAF6E' });
    expect(THEME.groups.yellow).toEqual({ name: 'Yellow', color: '#FFE600' });
    expect(THEME.groups.station.name).toBe('Cloud');
    expect(THEME.groups.utility.name).toBe('Utility');
    expect(new Set(companies.map((q) => q.group))).toEqual(new Set(['red', 'blue', 'green', 'yellow']));
    expect(['red', 'blue', 'green', 'yellow'].map((g) => ofColour(g).length).sort()).toEqual([5, 5, 6, 6]);
    expect(THEME.squares.filter((q) => q.type === 'station')).toHaveLength(4);
    expect(THEME.squares.filter((q) => q.type === 'utility')).toHaveLength(2);
  });
  it('Faurus is the dearest company (4,000); companies run about 600 to 4,000; Meta is off the board', () => {
    const faurus = companies.find((q) => q.name === 'Faurus');
    expect(faurus.price).toBe(4000);
    expect(companies.filter((q) => q.name !== 'Faurus').every((q) => q.price < 4000 && q.price >= 600)).toBe(true);
    expect(companies.some((q) => q.name === 'Meta')).toBe(false);
    expect(THEME.cards.pivot.find((c) => c.kind === 'move' && c.to === faurus.i).text).toMatch(/Faurus/);
  });
  it('prices are mixed around the board: no 3 rising prices in a row, no 3 of one colour in a row', () => {
    const seq = companies; // board order
    for (let k = 0; k < seq.length; k++) {
      const [x, y, z] = [seq[k], seq[(k + 1) % seq.length], seq[(k + 2) % seq.length]];
      expect(x.price < y.price && y.price < z.price, `${x.name} ${y.name} ${z.name}`).toBe(false);
      expect(x.group === y.group && y.group === z.group, `${x.name} ${y.name} ${z.name}`).toBe(false);
    }
  });
  it('base rent is 8% to 14% of the price (to the nearest 10); offices 5/15/35/45x, tower 55x; office cost about half the price', () => {
    for (const q of companies) {
      expect(q.rent[0] % 10).toBe(0);
      expect(q.rent[0]).toBeGreaterThanOrEqual(Math.round((q.price * 0.08) / 10) * 10);
      expect(q.rent[0]).toBeLessThanOrEqual(Math.round((q.price * 0.14) / 10) * 10);
      expect(q.rent.slice(1)).toEqual([5, 15, 35, 45, 55].map((m) => q.rent[0] * m));
      expect(q.house).toBe(Math.round(q.price / 2 / 100) * 100);
    }
    expect(new Set(companies.map((q) => (q.rent[0] / q.price).toFixed(2))).size).toBeGreaterThan(4); // the rate varies
  });
  it('economy x10: salary 2,000, hotfix fee 500, clouds 2,000, utilities 1,500, taxes 2,000 and 1,000', () => {
    expect(THEME.salary).toBe(2000);
    expect(THEME.jailFine).toBe(500);
    expect(THEME.squares.filter((q) => q.type === 'station').every((q) => q.price === 2000)).toBe(true);
    expect(THEME.squares.filter((q) => q.type === 'utility').every((q) => q.price === 1500)).toBe(true);
    expect(THEME.squares.filter((q) => q.type === 'tax').map((q) => q.amount)).toEqual([2000, 1000]);
    expect(THEME.setThreshold).toBe(3);
  });
  it('starting cash: Rs 15,000 by default (Recommended · Business classic), options 10,000 / 12,500 / 15,000 / 17,500', () => {
    const total = THEME.squares.reduce((n, q) => n + (q.price || 0), 0);
    expect(THEME.boardValue).toBe(total);
    expect(THEME.startingCash).toBe(15000);
    const opts = THEME.startingCashOptions;
    expect(opts.map((o) => o.value)).toEqual([10000, 12500, 15000, 17500]);
    expect(opts.filter((o) => o.recommended)).toEqual([{ value: 15000, label: 'Recommended · Business classic', recommended: true }]);
    expect(THEME.rulesText).not.toMatch(/22%/);
    for (const o of opts) expect(cleanSettings({ startingCash: o.value }).startingCash).toBe(o.value);
    expect(setup().players[0].cash).toBe(THEME.startingCash);
    expect(defaultSettings(THEME)).toMatchObject({ startingCash: THEME.startingCash, jackpot: true });
  });
  it('rules panel in the contract order, with the real numbers', () => {
    expect(THEME.rulesPanel.map((r) => r.id).slice(0, 7)).toEqual(['launch', 'cafe', 'server_room', 'outage', 'pivot', 'funding', 'tax']);
    const byId = Object.fromEntries(THEME.rulesPanel.map((r) => [r.id, r.text]));
    expect(byId.launch).toMatch(/₹2,000/);
    expect(byId.server_room).toMatch(/₹500 hotfix fee/);
    expect(byId.tax).toMatch(/₹2,000/);
    for (const r of THEME.rulesPanel) { expect(r.title).toBeTruthy(); expect(r.text).not.toMatch(/\{\w+\}/); }
    expect(THEME.rulesText).not.toMatch(/\{\w+\}/);
    expect(THEME.squares[10]).toMatchObject({ type: 'jail', name: 'Server Room' });
    expect(THEME.squares[30]).toMatchObject({ type: 'gotojail', name: 'Outage' });
  });
  it('decks: 16 cards each, supported kinds only, big swings, Funding mostly gains, original wording', () => {
    const kinds = new Set(['move', 'moveBy', 'nearest', 'collect', 'pay', 'payPercent', 'collectEach', 'payEach', 'repairs', 'jailFree', 'gotojail']);
    for (const d of ['pivot', 'funding']) {
      expect(THEME.cards[d]).toHaveLength(16);
      for (const c of THEME.cards[d]) { expect(kinds.has(c.kind)).toBe(true); expect(c.text).not.toMatch(/\{\w+\}/); }
      expect(THEME.cards[d].filter((c) => c.kind === 'jailFree')).toHaveLength(1);
    }
    const f = THEME.cards.funding;
    expect(f.filter((c) => c.kind === 'collect' || c.kind === 'collectEach').length).toBeGreaterThanOrEqual(10);
    expect(Math.max(...f.filter((c) => c.kind === 'collect').map((c) => c.amount))).toBeGreaterThanOrEqual(3000);
    expect(Math.max(...THEME.cards.pivot.filter((c) => c.kind === 'pay').map((c) => c.amount))).toBeGreaterThanOrEqual(3000);
    const text = JSON.stringify(THEME).toLowerCase();
    for (const w of ['monopoly', 'boardwalk', 'park place', 'community chest', 'go to jail', 'free parking', 'do not collect', 'take a trip',
      'keep this card until', 'if nobody owns it', 'bank error', 'get out of jail']) expect(text.includes(w), w).toBe(false);
    expect(/"chance"/.test(text)).toBe(false);
  });
  it('the import script is reproducible (same seed, same board)', () => {
    const before = fs.readFileSync(`${ROOT}/shared/theme.js`, 'utf8');
    execFileSync(process.execPath, ['scripts/import-theme.mjs', 'themes/tech.source.json'], { cwd: ROOT, stdio: 'ignore' });
    expect(fs.readFileSync(`${ROOT}/shared/theme.js`, 'utf8')).toBe(before);
  });
});

describe('v0.4 rules on the real board', () => {
  it('3 of a colour: base rent doubles on your companies of that colour; 2 do not', () => {
    const s = give(setup(), 'a', RED[0], RED[1]);
    expect(rentFor(s, THEME, RED[0], 7)).toBe(THEME.squares[RED[0]].rent[0]);
    expect(buildProblem(s, THEME, 'a', RED[0])).toMatch(/need 3 Red companies/);
    give(s, 'a', RED[2]);
    expect(ownsSet(s, THEME, 'a', 'red')).toBe(true);
    for (const i of RED.slice(0, 3)) expect(rentFor(s, THEME, i, 7)).toBe(THEME.squares[i].rent[0] * 2);
    expect(rentFor(s, THEME, RED[3], 7)).toBe(0); // unowned
  });
  it('two players can each own 3 of a 6-company colour and both build, evenly across their own squares', () => {
    let s = give(setup(), 'a', ...RED.slice(0, 3));
    give(s, 'b', ...RED.slice(3, 6));
    P(s, 'a').cash = 100000; P(s, 'b').cash = 100000;
    s.phase = 'end';
    s = ok(s, 'a', { type: 'build', square: RED[0] });
    expect(buildProblem(s, THEME, 'a', RED[0])).toMatch(/Build evenly/);
    expect(buildProblem(s, THEME, 'b', RED[3])).toBe(null); // b's squares are b's own set
    s = ok(s, 'b', { type: 'build', square: RED[3] });
    expect(rentFor(s, THEME, RED[0], 7)).toBe(THEME.squares[RED[0]].rent[1]);
    // a's buildings do not block b from mortgaging b's own squares once b sells
    s = ok(s, 'b', { type: 'sell', square: RED[3] });
    expect(mortgageProblem(s, THEME, 'b', RED[4])).toBe(null);
    expect(mortgageProblem(s, THEME, 'a', RED[1])).toMatch(/Sell the buildings on your Red companies/);
    // a company cannot be traded while its owner has buildings on that colour
    const r = act(s, 'a', { type: 'proposeTrade', to: 'b', give: { props: [RED[1]] }, get: { cash: 1 } }, THEME);
    expect(r.error).toMatch(/Sell the buildings/);
  });
  it('buildableGroups lists the colours where a player holds a set, with their own squares', () => {
    const s = give(setup(), 'a', ...RED.slice(0, 3));
    give(s, 'b', RED[3], RED[4]);
    expect(buildableGroups(s, THEME, 'a')).toEqual([{ group: 'red', need: 3, squares: RED.slice(0, 3), mortgaged: false }]);
    expect(buildableGroups(s, THEME, 'b')).toEqual([]);
    s.props[RED[1]].mortgaged = true;
    expect(buildableGroups(s, THEME, 'a')[0].mortgaged).toBe(true);
  });
  it('a mortgaged company of yours in the colour stops building on that colour', () => {
    const s = give(setup(), 'a', ...RED.slice(0, 4));
    s.props[RED[3]].mortgaged = true;
    P(s, 'a').cash = 100000;
    expect(buildProblem(s, THEME, 'a', RED[0])).toMatch(/Unmortgage your Red companies/);
  });
  it('clouds 250/500/1,000/2,000; utilities 40x or 100x the dice', () => {
    const st = THEME.squares.map((q, i) => (q.type === 'station' ? i : -1)).filter((i) => i >= 0);
    const ut = THEME.squares.map((q, i) => (q.type === 'utility' ? i : -1)).filter((i) => i >= 0);
    const s = setup();
    const seen = [];
    for (const i of st) { give(s, 'a', i); seen.push(rentFor(s, THEME, st[0], 7)); }
    expect(seen).toEqual([250, 500, 1000, 2000]);
    give(s, 'a', ut[0]);
    expect(rentFor(s, THEME, ut[0], 7)).toBe(280);
    give(s, 'a', ut[1]);
    expect(rentFor(s, THEME, ut[0], 7)).toBe(700);
  });
  it('the café pot is on by default: tax goes in, the next lander takes it', () => {
    let s = setup();
    expect(s.settings.jackpot).toBe(true);
    s = ok(s, 'a', { type: 'roll' }, dice(1, 3)); // square 4: GST Filing
    expect(s.jackpot).toBe(2000);
    s = ok(s, 'a', { type: 'endTurn' });
    P(s, 'b').pos = 14;
    const before = P(s, 'b').cash;
    s = ok(s, 'b', { type: 'roll' }, dice(2, 4)); // 14 + 6 = 20: the café
    expect(P(s, 'b').cash).toBe(before + 2000);
    expect(s.jackpot).toBe(0);
  });
  it('Advance Tax card: pay 10% of your cash (to the nearest 10), into the pot', () => {
    let s = setup();
    expect(THEME.rollTables.pivot.find((r) => r.roll === 6).kind).toBe('payPercent'); // v0.4.2: row 6 of the Pivot table
    P(s, 'a').cash = 12345;
    P(s, 'a').pos = 11;
    s = ok(s, 'a', { type: 'roll' }, dice(2, 4)); // square 17: Pivot, roll 6
    expect(P(s, 'a').cash).toBe(12345 - 1230);
    expect(s.jackpot).toBe(1230);
    expect(s.log.some((l) => /pays ₹1,230 \(10% of their cash\)/.test(l.text))).toBe(true);
  });
  it('Server Room: leave by paying the ₹500 hotfix fee; Outage sends you there with no salary', () => {
    let s = setup();
    P(s, 'a').pos = 25;
    s = ok(s, 'a', { type: 'roll' }, dice(2, 3)); // 30: Outage
    expect(P(s, 'a')).toMatchObject({ pos: 10, inJail: true });
    s = ok(s, 'a', { type: 'endTurn' });
    s = ok(s, 'b', { type: 'roll' }, dice(1, 3));
    if (s.phase === 'buy') s = ok(s, 'b', { type: 'decline' });
    if (s.phase === 'auction') s = act(s, '__system__', { type: 'auctionClose' }, THEME).state;
    s = ok(s, 'b', { type: 'endTurn' });
    const before = P(s, 'a').cash;
    s = ok(s, 'a', { type: 'payFine' });
    expect(P(s, 'a').cash).toBe(before - 500);
    expect(s.log.at(-1).text).toMatch(/pays the ₹500 hotfix fee and leaves the Server Room/);
  });
  it('new games carry the board version (a saved game from another board is closed by the server)', () => {
    expect(THEME.version).toBe(4);
    expect(setup().themeVersion).toBe(4);
  });
});

describe('turn order by roll and fair dice', () => {
  it('everyone rolls, highest first; ties roll again among themselves; one "order" log line', () => {
    // a 3+4=7, b 6+5=11, c 4+3=7 -> tie a/c: a 2+2=4, c 6+6=12 -> order b, c, a
    const s = createGame({ players: ['a', 'b', 'c'].map((id) => ({ id, name: id.toUpperCase() })), theme: THEME, rng: (() => {
      // the two 16-card deck shuffles take the first 30 rng values; the turn-order rolls come next
      const faces = [3, 4, 6, 5, 4, 3, 2, 2, 6, 6];
      let calls = 0;
      return () => { calls += 1; if (calls <= 30) return 0.5; const v = faces[(calls - 31) % faces.length]; return (v - 0.5) / 6; };
    })() });
    expect(s.order).toEqual(['b', 'c', 'a']);
    expect(s.players.map((p) => p.id)).toEqual(['b', 'c', 'a']);
    expect(s.turn).toBe(0);
    const line = s.log.find((l) => l.kind === 'order');
    expect(line.text).toBe('Turn order by roll: B 11, C 7 then 12, A 7 then 4.');
    // player colours and tokens stay with the seat they joined in
    expect(s.players.find((p) => p.id === 'a').color).toBe(THEME.playerColors[0]);
  });
  it('an rng that always ties still gives a game (seat order after 20 tied rounds)', () => {
    expect(setup(4).order).toEqual(['a', 'b', 'c', 'd']);
  });
  it('every roll takes two fresh values from the rng (nothing cached or reused)', () => {
    let calls = 0;
    const rng = () => { calls += 1; return ((calls * 0.37) % 1); };
    let s = setup();
    const start = calls;
    s = ok(s, 'a', { type: 'roll' }, rng);
    expect(calls - start).toBe(2);
  });
  it('60,000 rolls with the server rng: each face about 1/6, doubles about 1/6', () => {
    const rng = () => crypto.randomInt(0, 2 ** 32) / 2 ** 32; // the same rng the server passes
    const N = 60000;
    const faces = [0, 0, 0, 0, 0, 0, 0];
    let doubles = 0;
    let sameAsLast = 0;
    let last = null;
    for (let k = 0; k < N; k++) {
      const d = rollDice(rng);
      faces[d[0]] += 1; faces[d[1]] += 1;
      if (d[0] === d[1]) doubles += 1;
      if (last && last[0] === d[0] && last[1] === d[1]) sameAsLast += 1;
      last = d;
    }
    for (let f = 1; f <= 6; f++) expect(Math.abs(faces[f] / (2 * N) - 1 / 6)).toBeLessThan(0.01);
    expect(Math.abs(doubles / N - 1 / 6)).toBeLessThan(0.015);
    expect(Math.abs(sameAsLast / N - 1 / 36)).toBeLessThan(0.01); // the same pair again: 1 in 36, no more
  });
});
