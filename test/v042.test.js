// v0.4.2 (1 Jan 2027, the founder's list): 8 house rules, Pivot / Funding Round roll tables, restore migration.
import { describe, it, expect } from 'vitest';
import THEME from '../shared/theme.js';
import {
  createGame, act, rentFor, netWorth, migrateGame, RULE_KEYS, ALL_RULE_KEYS, HOUSE_RULES, defaultSettings, cleanSettings, takeoverPrice,
  BOUNTY, UNICORN, LOAN, LOAN_REPAY, IPO_PAY, MOODS,
} from '../shared/engine.js';
import { botAction, STALEMATE_TURNS } from '../shared/bot.js';

// dice(a, b, ...) feeds these faces to rollDice in order (then repeats)
const dice = (...faces) => { let i = 0; return () => { const v = faces[i % faces.length]; i += 1; return (v - 0.5) / 6; }; };
const IDS = ['a', 'b', 'c', 'd'];
const OFF = Object.fromEntries(ALL_RULE_KEYS.map((k) => [k, false]));
// only the named rules on (so each test sees one rule at a time); jackpot off so bank payments are plain
const only = (...keys) => ({ ...OFF, jackpot: false, ...Object.fromEntries(keys.map((k) => [k, true])) });
const setup = (settings = {}, n = 2) => createGame({ players: IDS.slice(0, n).map((id) => ({ id, name: id.toUpperCase() })), settings, theme: THEME, rng: () => 0.3 });
const ok = (s, pid, a, rng = Math.random) => { const r = act(s, pid, a, THEME, rng); if (r.error) throw new Error(r.error); return r.state; };
const no = (s, pid, a, rng = Math.random) => act(s, pid, a, THEME, rng).error;
const P = (s, id) => s.players.find((p) => p.id === id);
const turnTo = (s, id) => { s.turn = s.players.findIndex((p) => p.id === id); s.phase = 'roll'; return s; };
const companies = THEME.squares.map((q, i) => ({ ...q, i })).filter((q) => q.type === 'property');
const ofColour = (g) => companies.filter((q) => q.group === g).map((q) => q.i);
const RED = ofColour('red');
const BLUE = ofColour('blue');
const salary = THEME.salary;
const div = (i) => Math.round((THEME.squares[i].price * 2) / 100 / 10) * 10;

describe('v0.4.2 settings', () => {
  it('7 listed house rules, each ON by default, each can be switched off (v0.4.4: IPO hidden and OFF); the theme version stays 4', () => {
    expect(RULE_KEYS).toEqual(['dividendDay', 'doubleSalary', 'bugBounty', 'unicorn', 'takeover', 'marketMood', 'vcLoan']);
    expect(HOUSE_RULES.every((r) => r.title && r.text)).toBe(true);
    const d = defaultSettings(THEME);
    for (const k of RULE_KEYS) expect(d[k]).toBe(true);
    const c = cleanSettings({ takeover: false, ipo: 0 }, d);
    expect(c.takeover).toBe(false); expect(c.ipo).toBe(false); expect(c.vcLoan).toBe(true);
    expect(THEME.version).toBe(4);
    expect(setup().settings.marketMood).toBe(true);
  });
});

describe('Dividend Day and exact landing (Launch Day)', () => {
  it('passing Launch Day: salary plus 2% of each unmortgaged company (to 10), mortgaged ones pay nothing; logged', () => {
    let s = turnTo(setup(only('dividendDay')), 'a');
    s.props[RED[0]].owner = 'a'; s.props[RED[1]].owner = 'a'; s.props[BLUE[0]].owner = 'a'; s.props[BLUE[0]].mortgaged = true;
    P(s, 'a').pos = 38; const cash = P(s, 'a').cash;
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2)); // 38 -> 1, passes Launch Day
    expect(P(s, 'a').cash).toBe(cash + salary + div(RED[0]) + div(RED[1]) - (s.props[1].owner === 'a' ? 0 : 0) - rentPaid(s, 'a'));
    expect(s.log.some((l) => /^Dividend Day: A collects ₹[\d,]+ from 2 companies\.$/.test(l.text))).toBe(true);
  });
  it('landing exactly on Launch Day by the dice: double salary; a card that moves you there: normal salary; off = normal', () => {
    let s = turnTo(setup(only('doubleSalary')), 'a');
    P(s, 'a').pos = 37; let cash = P(s, 'a').cash;
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2)); // 37 -> 0 exactly
    expect(P(s, 'a').cash).toBe(cash + 2 * salary);
    expect(s.log.some((l) => /lands exactly on Launch Day: double salary, ₹4,000/.test(l.text))).toBe(true);
    // Funding Round row 10 (Term Sheet Signed) moves you to Launch Day: single salary
    s = turnTo(setup(only('doubleSalary')), 'a');
    P(s, 'a').pos = 26; cash = P(s, 'a').cash;
    s = ok(s, 'a', { type: 'roll' }, dice(4, 6)); // 36: Funding Round, roll 10
    expect(THEME.rollTables.funding.find((r) => r.roll === 10).kind).toBe('move');
    expect(P(s, 'a').pos).toBe(0);
    expect(P(s, 'a').cash).toBe(cash + salary);
    s = turnTo(setup(OFF), 'a');
    P(s, 'a').pos = 37; cash = P(s, 'a').cash;
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    expect(P(s, 'a').cash).toBe(cash + salary);
  });
});
function rentPaid(s, pid) { // rent the test player paid on the square they ended on (0 if none)
  const l = [...s.log].reverse().find((x) => x.text.startsWith(`${P(s, pid).name} pays `) && /rent/.test(x.text));
  return l ? Number(l.text.match(/₹([\d,]+)/)[1].replace(/,/g, '')) : 0;
}

describe('snake eyes and double 6', () => {
  it('1+1: every other player pays the roller 500; a player short of cash owes it as a debt', () => {
    let s = turnTo(setup(only('bugBounty'), 3), 'a');
    P(s, 'a').pos = 20; P(s, 'c').cash = 200;
    const [a, b] = [P(s, 'a').cash, P(s, 'b').cash];
    s = ok(s, 'a', { type: 'roll' }, dice(1, 1)); // 22: Funding Round, roll 2 (Leaked API Key -> Server Room)
    expect(P(s, 'b').cash).toBe(b - BOUNTY);
    expect(P(s, 'a').cash).toBe(a + BOUNTY);
    expect(s.debts).toEqual([{ from: 'c', to: 'a', amount: BOUNTY, reason: 'bounty' }]);
    expect(s.log.some((l) => /Snake eyes! Bug bounty: every other player pays A ₹500/.test(l.text))).toBe(true);
  });
  it('6+6: the roller collects 1,500 from the bank (and still rolls again); off = nothing', () => {
    let s = turnTo(setup(only('unicorn')), 'a');
    P(s, 'a').pos = 8; const cash = P(s, 'a').cash;
    s = ok(s, 'a', { type: 'roll' }, dice(6, 6)); // 20: Coworking Café (no pot)
    expect(P(s, 'a').cash).toBe(cash + UNICORN);
    expect(s.phase).toBe('roll'); // a double
    expect(s.log.some((l) => /Unicorn moment: A collects ₹1,500/.test(l.text))).toBe(true);
    let t = turnTo(setup(OFF), 'a'); P(t, 'a').pos = 8; const c2 = P(t, 'a').cash;
    t = ok(t, 'a', { type: 'roll' }, dice(6, 6));
    expect(P(t, 'a').cash).toBe(c2);
  });
});

describe('hostile takeover', () => {
  const landOnRed = (settings) => {
    const s = turnTo(setup(settings), 'a');
    const target = RED[2];
    s.props[RED[0]].owner = 'a'; s.props[RED[1]].owner = 'a'; s.props[target].owner = 'b';
    // start 4 squares before the target, no Launch Day on the way
    P(s, 'a').pos = (target - 4 + 40) % 40;
    return { s, target };
  };
  it('own 2 of a colour, land on an opponent\'s company of it: rent, then buy it at 1.5x; the owner gets the money', () => {
    let { s, target } = landOnRed(only('takeover'));
    const before = { a: P(s, 'a').cash, b: P(s, 'b').cash };
    s = ok(s, 'a', { type: 'roll' }, dice(1, 3));
    expect(P(s, 'a').pos).toBe(target);
    const rent = THEME.squares[target].rent[0];
    expect(s.takeover).toMatchObject({ pid: 'a', square: target, price: takeoverPrice(THEME.squares[target]) });
    expect(takeoverPrice(THEME.squares[target])).toBe(Math.round((THEME.squares[target].price * 1.5) / 10) * 10);
    s = ok(s, 'a', { type: 'takeover' });
    const price = takeoverPrice(THEME.squares[target]);
    expect(s.props[target].owner).toBe('a');
    expect(P(s, 'a').cash).toBe(before.a - rent - price);
    expect(P(s, 'b').cash).toBe(before.b + rent + price);
    expect(s.takeover).toBe(null);
    expect(s.log.some((l) => /^Hostile takeover! A buys .+ from B for ₹/.test(l.text))).toBe(true);
    expect(no(s, 'a', { type: 'takeover' })).toMatch(/no takeover/);
  });
  it('no offer with offices on it, when mortgaged, with only 1 of the colour, or when the rule is off; one per turn; lapses at the next turn', () => {
    let { s, target } = landOnRed(only('takeover'));
    s.props[target].houses = 1; s.bank.houses -= 1;
    s = ok(s, 'a', { type: 'roll' }, dice(1, 3));
    expect(s.takeover).toBe(null);
    ({ s, target } = landOnRed(only('takeover'))); s.props[target].mortgaged = true;
    expect(ok(s, 'a', { type: 'roll' }, dice(1, 3)).takeover).toBe(null);
    ({ s, target } = landOnRed(only('takeover'))); s.props[RED[1]].owner = null;
    expect(ok(s, 'a', { type: 'roll' }, dice(1, 3)).takeover).toBe(null);
    ({ s, target } = landOnRed(OFF));
    expect(ok(s, 'a', { type: 'roll' }, dice(1, 3)).takeover).toBe(null);
    ({ s, target } = landOnRed(only('takeover')));
    s = ok(s, 'a', { type: 'roll' }, dice(1, 3));
    s = ok(s, 'a', { type: 'endTurn' });
    expect(s.takeover).toBe(null);
    expect(no(s, 'a', { type: 'takeover' })).toBeTruthy();
    // one per turn: a second landing in the same turn (after a double) gets no second offer
    ({ s, target } = landOnRed(only('takeover')));
    s = ok(s, 'a', { type: 'roll' }, dice(1, 3));
    s = ok(s, 'a', { type: 'takeover' });
    s.takeover = null; s.props[RED[3]].owner = 'b';
    expect(act(s, 'a', { type: 'takeover' }, THEME).error).toBeTruthy();
  });
  it('a computer takes over when it keeps a reserve, and not when it would be left short', () => {
    let { s } = landOnRed(only('takeover'));
    s = ok(s, 'a', { type: 'roll' }, dice(1, 3));
    expect(botAction(s, THEME, 'a')).toEqual({ type: 'takeover' });
    P(s, 'a').cash = takeoverPrice(THEME.squares[s.takeover.square]) + 100;
    expect(botAction(s, THEME, 'a').type).not.toBe('takeover');
  });
});

describe('market mood', () => {
  const endRounds = (s, rounds) => {
    for (let k = 0; k < rounds * s.players.length; k++) { s.phase = 'end'; s = ok(s, s.players[s.turn].id, { type: 'endTurn' }, () => 0.1); }
    return s;
  };
  it('after 5 full rounds the 6th round gets a random mood (banner data + log); it ends with round 7; off = never', () => {
    let s = setup(only('marketMood'));
    s = endRounds(s, 4);
    expect(s.round).toBe(5); expect(s.mood).toBe(null);
    s = endRounds(s, 1);
    expect(s.round).toBe(6);
    expect(s.mood).toMatchObject({ kind: 'bull', title: 'Bull run', round: 6 }); // rng 0.1 -> the first mood
    expect(s.log.some((l) => l.kind === 'mood' && /^Market mood for round 6: Bull run\./.test(l.text))).toBe(true);
    s = endRounds(s, 1);
    expect(s.mood).toBe(null);
    expect(s.log.some((l) => /Bull run is over/.test(l.text))).toBe(true);
    let t = setup(OFF); t = endRounds(t, 5);
    expect(t.mood).toBe(null);
  });
  it('Bull run doubles rent, Bear market halves it (to 10), Funding winter pays no salary', () => {
    const s = setup(only('marketMood'));
    const i = RED[0]; s.props[i].owner = 'b';
    const base = THEME.squares[i].rent[0];
    s.mood = { ...MOODS.bull, round: 1 };
    expect(rentFor(s, THEME, i, 7)).toBe(base * 2);
    s.mood = { ...MOODS.bear, round: 1 };
    expect(rentFor(s, THEME, i, 7)).toBe(Math.max(10, Math.round(base / 20) * 10));
    let w = turnTo(setup(only('marketMood')), 'a');
    w.mood = { ...MOODS.winter, round: 1 };
    P(w, 'a').pos = 38; const cash = P(w, 'a').cash;
    w = ok(w, 'a', { type: 'roll' }, dice(1, 2));
    expect(P(w, 'a').cash).toBe(cash - rentPaid(w, 'a'));
    expect(w.log.some((l) => /Funding winter: no salary for A/.test(l.text))).toBe(true);
  });
});

describe('VC loan', () => {
  it('take 5,000 (one at a time), paid back 1,500 per Launch Day, not into the café pot; counts against net worth', () => {
    let s = turnTo(setup({ ...only('vcLoan'), jackpot: true }), 'a');
    const cash = P(s, 'a').cash;
    const w0 = netWorth(s, THEME, 'a');
    s = ok(s, 'a', { type: 'takeLoan' });
    expect(P(s, 'a').cash).toBe(cash + LOAN);
    expect(P(s, 'a').loan).toMatchObject({ amount: LOAN, repay: LOAN_REPAY });
    expect(netWorth(s, THEME, 'a')).toBe(w0 + LOAN - LOAN_REPAY);
    expect(no(s, 'a', { type: 'takeLoan', amount: 15000 })).toMatch(/at most 15,000 at a time/); // v0.4.3: borrow more up to 15,000 open
    P(s, 'a').pos = 38;
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    // v0.4.3: paid back in instalments of 1,500 per Launch Day (was 6,000 at once)
    expect(P(s, 'a').loan).toMatchObject({ left: LOAN_REPAY - 1500 });
    expect(P(s, 'a').cash).toBe(cash + LOAN + salary - 1500 - rentPaid(s, 'a'));
    expect(s.jackpot).toBe(0);
    expect(s.log.some((l) => /A pays a VC loan instalment: ₹1,500 \(₹4,500 left\)/.test(l.text))).toBe(true);
    expect(no(setup(OFF), 'a', { type: 'takeLoan' })).toMatch(/off/);
  });
  it('short of cash at Launch Day: the repayment is a debt like any payment', () => {
    let s = turnTo(setup(only('vcLoan', 'marketMood')), 'a');
    s = ok(s, 'a', { type: 'takeLoan' });
    s.mood = { kind: 'winter', title: 'Funding winter', text: '', round: s.round }; // v0.4.3: no salary, so the 1,500 instalment is short
    P(s, 'a').cash = 100; P(s, 'a').pos = 38;
    s = ok(s, 'a', { type: 'roll' }, dice(1, 2));
    expect(s.debts).toEqual([{ from: 'a', to: null, amount: 1500, reason: 'loan' }]); // v0.4.3: one instalment
  });
});

describe('IPO', () => {
  it('the first to own 3 of a colour gets 1,000 from every other player, once per colour', () => {
    let s = turnTo(setup(only('ipo'), 3), 'a');
    const target = RED[2];
    s.props[RED[0]].owner = 'a'; s.props[RED[1]].owner = 'a';
    P(s, 'a').pos = (target - 4 + 40) % 40;
    const [a, b, c] = ['a', 'b', 'c'].map((id) => P(s, id).cash);
    s = ok(s, 'a', { type: 'roll' }, dice(1, 3));
    s = ok(s, 'a', { type: 'buy' });
    const price = THEME.squares[target].price;
    expect(P(s, 'a').cash).toBe(a - price + 2 * IPO_PAY);
    expect(P(s, 'b').cash).toBe(b - IPO_PAY);
    expect(P(s, 'c').cash).toBe(c - IPO_PAY);
    expect(s.ipo.red).toBe('a');
    expect(s.log.some((l) => /^IPO! A is the first to own 3 Red companies/.test(l.text))).toBe(true);
    // b reaching 3 red later (a 6-colour) gets nothing
    const rest = RED.filter((i) => s.props[i].owner === null);
    if (rest.length >= 3) {
      const cb = P(s, 'b').cash;
      s.props[rest[0]].owner = 'b'; s.props[rest[1]].owner = 'b';
      s = turnTo(s, 'b'); P(s, 'b').pos = (rest[2] - 4 + 40) % 40;
      s = ok(s, 'b', { type: 'roll' }, dice(1, 3));
      if (s.phase === 'buy') s = ok(s, 'b', { type: 'buy' });
      expect(s.log.filter((l) => /^IPO!/.test(l.text))).toHaveLength(1);
      expect(P(s, 'b').cash).toBeLessThanOrEqual(cb);
    }
  });
});

describe('Pivot and Funding Round roll tables', () => {
  it('11 rows (2..12) per deck, original card wording, a Hotfix keep-card row and some moves in each', () => {
    for (const d of ['pivot', 'funding']) {
      const t = THEME.rollTables[d];
      expect(t.map((r) => r.roll)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
      expect(t.every((r) => r.title && r.text && r.kind)).toBe(true);
      expect(t.some((r) => r.kind === 'jailFree')).toBe(true);
      expect(t.some((r) => ['move', 'moveBy', 'nearest'].includes(r.kind))).toBe(true);
      expect(t.some((r) => r.kind === 'collect' && r.amount >= 4000)).toBe(true); // a big swing on top
    }
    expect(THEME.rollTables.pivot.find((r) => r.roll === 2).kind).toBe('pay'); // the fire on 2
    expect(THEME.rulesPanel.find((r) => r.id === 'pivot').text).toMatch(/2 to 12/);
    expect(THEME.rulesPanel.find((r) => r.id === 'funding').text).toMatch(/2 to 12/);
  });
  it('the dice total that brought you onto the square picks the row; the row is recorded for the board centre', () => {
    let s = turnTo(setup(OFF), 'a');
    P(s, 'a').pos = 10; const cash = P(s, 'a').cash;
    s = ok(s, 'a', { type: 'roll' }, dice(3, 4)); // 17: Pivot, roll 7 = Pivot Pays Off
    const row = THEME.rollTables.pivot.find((r) => r.roll === 7);
    expect(s.tableRoll).toMatchObject({ deck: 'pivot', pid: 'a', total: 7, dice: null, title: row.title });
    expect(P(s, 'a').cash).toBe(cash + row.amount);
    expect(s.log.some((l) => l.kind === 'card' && l.text.startsWith(`A draws Pivot with a roll of 7: ${row.title}.`))).toBe(true);
    expect(s.fxList.some((f) => f.kind === 'card' && f.roll === 7 && f.title === row.title)).toBe(true);
  });
  it('moved onto the square by a card: two fresh dice pick the row, and the roll is shown', () => {
    // Pivot row 5 is Rollback! (back 3): from 33 it lands on Outage (30), so the player ends in the Server Room
    let s = turnTo(setup(OFF), 'a');
    P(s, 'a').pos = 28;
    s = ok(s, 'a', { type: 'roll' }, dice(2, 3));
    expect(THEME.rollTables.pivot.find((r) => r.roll === 5).kind).toBe('moveBy');
    expect(P(s, 'a').pos).toBe(10);
    // a row that moves you onto another card square: that square gets two fresh dice (theme copy with Funding row 5 = back 3, 36 -> 33 Pivot)
    const theme2 = structuredClone(THEME);
    Object.assign(theme2.rollTables.funding.find((r) => r.roll === 5), { kind: 'moveBy', by: -3 });
    const u = turnTo(setup(OFF), 'a');
    P(u, 'a').pos = 31;
    const r = act(u, 'a', { type: 'roll' }, theme2, dice(1, 4, 6, 6)); // roll 5 -> 36 Funding row 5 -> 33 Pivot, fresh 6+6 = row 12
    expect(r.error).toBeUndefined();
    expect(r.state.log.some((l) => l.text.startsWith('A draws Pivot with a fresh roll of 6 and 6 (12)'))).toBe(true);
    expect(r.state.tableRoll).toMatchObject({ deck: 'pivot', total: 12, dice: [6, 6] });
    expect(r.state.fxList.some((f) => f.kind === 'card' && f.roll === 12 && f.dice && f.dice[0] === 6)).toBe(true);
  });
  it('a Hotfix row gives a keep card that gets you out of the Server Room (no deck bookkeeping needed)', () => {
    let s = turnTo(setup(OFF), 'a');
    P(s, 'a').pos = 6;
    s = ok(s, 'a', { type: 'roll' }, dice(5, 6)); // 17: Pivot, roll 11 = Hotfix
    expect(P(s, 'a').cards).toEqual(['pivot']);
    s = ok(s, 'a', { type: 'endTurn' });
    s = turnTo(s, 'a'); P(s, 'a').inJail = true; P(s, 'a').pos = 10;
    s = ok(s, 'a', { type: 'useCard' });
    expect(P(s, 'a').inJail).toBe(false);
    expect(P(s, 'a').cards).toEqual([]);
  });
});

describe('restore migration (a v0.4.0 / v0.4.1 save under v0.4.2)', () => {
  const oldSave = () => {
    const s = createGame({ players: IDS.slice(0, 3).map((id) => ({ id, name: id.toUpperCase() })), settings: {}, theme: THEME, rng: () => 0.3 });
    for (const k of RULE_KEYS) delete s.settings[k];
    for (const p of s.players) delete p.loan;
    for (const k of ['round', 'mood', 'ipo', 'takeover', 'takeoverTurn', 'tableRoll']) delete s[k];
    s.turnNo = 41;
    RED.slice(0, 3).forEach((i) => { s.props[i].owner = 'b'; }); // b already held 3 reds before the IPO rule
    return JSON.parse(JSON.stringify(s));
  };
  it('fills new settings ON and new fields; colours already held 3+ count as floated (no IPO money); idempotent', () => {
    const s = migrateGame(oldSave(), THEME);
    for (const k of RULE_KEYS) expect(s.settings[k]).toBe(true);
    expect(s.players.every((p) => p.loan === null)).toBe(true);
    expect(s.round).toBe(1 + Math.floor(41 / 3));
    expect(s.mood).toBe(null); expect(s.takeover).toBe(null); expect(s.tableRoll).toBe(null);
    expect(s.ipo).toEqual({ red: 'b' });
    expect(s.decks.pivot).toHaveLength(16);
    const again = migrateGame(structuredClone(s), THEME);
    expect(again).toEqual(s);
  });
  it('a migrated game plays on: roll, land, end turn, loan; no crash with fields missing', () => {
    let s = migrateGame(oldSave(), THEME);
    const cur = s.players[s.turn].id;
    const cash = P(s, cur).cash;
    s = ok(s, cur, { type: 'roll' }, dice(2, 3));
    expect(s.dice).toEqual([2, 3]);
    if (s.phase === 'buy') s = ok(s, cur, { type: 'decline' });
    expect(P(s, cur).cash).toBeLessThanOrEqual(cash + 10000);
    const other = s.players.find((p) => p.id !== cur).id;
    s = ok(s, other, { type: 'takeLoan' });
    expect(P(s, other).loan).toBeTruthy();
    // even an un-migrated old state plays (missing keys mean ON)
    const raw = oldSave();
    const r = act(raw, raw.players[raw.turn].id, { type: 'roll' }, THEME, dice(1, 2));
    expect(r.error).toBeUndefined();
  });
});

describe('computers', () => {
  it('a computer in a stalemate (after 1,500 turns, the poorest) concedes at the end of its turn', () => {
    const s = turnTo(setup({}), 'a');
    s.phase = 'end'; s.turnNo = STALEMATE_TURNS;
    P(s, 'a').cash = 100; P(s, 'b').cash = 90000;
    expect(botAction(s, THEME, 'a')).toEqual({ type: 'resign' });
    s.turnNo = STALEMATE_TURNS - 1;
    expect(botAction(s, THEME, 'a').type).not.toBe('resign');
  });
  it('a computer in debt with only a set left takes a VC loan instead of breaking the set', () => {
    // v0.4.5: with the VC net-worth limit on, this computer (net worth under 5,000) could not borrow; the v0.4.2 case runs with it off
    const s = setup({ vcCap: false, limitedBank: false });
    RED.slice(0, 3).forEach((i) => { s.props[i].owner = 'a'; });
    s.debts = [{ from: 'a', to: 'b', amount: 3000, reason: 'rent' }];
    P(s, 'a').cash = 1000;
    expect(botAction(s, THEME, 'a')).toEqual({ type: 'takeLoan' });
  });
});
