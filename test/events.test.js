// What players are told and shown: the engine's events, the words for each one, the pacing, the characters and the colours.
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import THEME from '../shared/theme.js';
import { createGame, act } from '../shared/engine.js';
import { beatMs, showMs, moveMs } from '../shared/beats.js';
import { AVATARS, freeAvatar } from '../shared/avatars.js';
import { beatText } from '../client/src/game/beatText.js';
import { ROOT, procs, startServer, client, isJoined, roomWhere } from './server-helpers.js';

const dice = (...f) => { const q = f.map((x) => (x - 0.5) / 6); return () => (q.length ? q.shift() : 0.5); };
const at = (pos, settings = {}) => {
  const g = createGame({ players: [{ id: 'a', name: 'Asha' }, { id: 'b', name: 'Bilal' }], settings, theme: THEME, rng: () => 0.4 });
  g.players[0].pos = pos;
  return g;
};
const roll = (g, x, y) => act(g, 'a', { type: 'roll' }, THEME, dice(x, y)).state;
const kinds = (g) => g.fxList.map((f) => f.kind);
const say = (g, kind, you = 'a') => beatText(g.fxList.find((f) => f.kind === kind), g, you);

describe('every special square says what happens', () => {
  const cases = [
    ['tax', 1, 1, 2, /You pay ₹200/, /pays ₹200 to the bank/],
    ['visit', 7, 1, 2, /just visiting/, /Not locked in/],
    ['rest', 17, 1, 2, /take a break/, /miss your next turn/],
    ['outage', 27, 1, 2, /broke production/, /straight to the Server Room/],
    ['jail', 27, 1, 2, /You are locked in/, /roll a double, pay ₹50/],
    ['pass', 37, 1, 2, /You collect ₹200/, /start square/],
    ['tax', 35, 1, 2, /You pay ₹100/, /bill square/],
  ];
  it.each(cases)('%s from %i', (kind, from, x, y, main, sub) => {
    const g = roll(at(from), x, y);
    const t = say(g, kind);
    expect(t.main).toMatch(main);
    expect(t.sub).toMatch(sub);
    expect(say(g, kind, 'b').main).toMatch(/^Asha /);
  });
  it('all five card squares draw a card that is shown', () => {
    for (const sq of [2, 7, 17, 22, 33, 36]) {
      const t = say(roll(at(sq - 3 < 0 ? sq + 37 : sq - 3), 1, 2), 'card');
      expect(t.main.length).toBeGreaterThan(3);
    }
  });
  it('locked in: a miss says which try it was', () => {
    const g = at(10);
    g.players[0].inJail = true;
    const n = roll(g, 1, 2);
    expect(kinds(n)).toContain('stuck');
    expect(say(n, 'stuck').eyebrow).toBe('Server Room · try 1 of 3');
  });
  it('a finished trade and a refused one are both announced', () => {
    let g = at(0);
    g.props[1].owner = 'a';
    g = act(g, 'a', { type: 'proposeTrade', to: 'b', give: { cash: 0, props: [1], cards: 0 }, get: { cash: 90, props: [], cards: 0 } }, THEME).state;
    expect(kinds(g)).toContain('offer');
    const id = g.trades[0].id;
    expect(say(act(g, 'b', { type: 'acceptTrade', id }, THEME).state, 'trade')).toMatchObject({ eyebrow: 'Trade done', main: 'You and Bilal' });
    expect(say(act(g, 'b', { type: 'declineTrade', id }, THEME).state, 'tradeNo').sub).toBe("Bilal said no to your offer.");
  });
  it('no message leaves a hole, for the player or for the others, in 40 computer games', async () => {
    const { botAction, botFallback } = await import('../shared/bot.js');
    const seen = new Set();
    let seed = 7;
    const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let n = 0; n < 40; n++) {
      let g = createGame({ players: ['a', 'b', 'c'].map((id) => ({ id, name: id.toUpperCase() })), settings: { jackpot: n % 2 === 0, firstLap: n % 5 === 0 }, theme: THEME, rng });
      for (let k = 0; k < 500 && g.phase !== 'over'; k++) {
        const pid = g.debts[0]?.from || (g.phase === 'auction' ? g.auction.active.find((id) => id !== g.auction.bidder) : g.players[g.turn].id);
        let r = pid ? act(g, pid, botAction(g, THEME, pid) || botFallback(g, pid), THEME, rng) : act(g, '__system__', { type: 'auctionClose' }, THEME, rng);
        if (r.error) r = act(g, pid, botFallback(g, pid), THEME, rng);
        if (r.error) break;
        g = r.state;
        for (const f of g.fxList || []) for (const you of [f.pid, 'zz']) {
          const t = beatText(f, g, you);
          if (!t) continue;
          seen.add(f.kind);
          expect(JSON.stringify(t), f.kind).not.toMatch(/undefined|null|NaN/);
        }
      }
    }
    for (const k of ['card', 'tax', 'rest', 'outage', 'jail', 'visit', 'rent', 'own', 'buy', 'pass', 'miss', 'stuck', 'freed']) expect([...seen]).toContain(k);
  });
});

describe('pacing', () => {
  it('you get longer to read your own events, and walking time follows the squares', () => {
    for (const kind of ['tax', 'rest', 'jail', 'card', 'visit']) expect(beatMs({ kind }, true)).toBeGreaterThan(beatMs({ kind }, false));
    expect(moveMs({ from: 0, to: 6 })).toBeGreaterThan(moveMs({ from: 0, to: 2 }));
    expect(showMs([{ kind: 'dice', pid: 'a' }, { kind: 'tax', pid: 'a' }], (id) => id === 'a')).toBe(beatMs({ kind: 'dice' }, true) + 4500);
  });
});

describe('turns', () => {
  afterAll(() => { for (const p of procs) if (p.exitCode === null) p.kill('SIGKILL'); });
  it('the dice pass to the next player at once, even while messages are on screen', async () => {
    const srv = await startServer({ AUTO_END_MS: '', PACE: '1' }, fs.mkdtempSync(path.join(os.tmpdir(), 'folonomy-turn-')));
    const a = client(srv.port); await a.open();
    const ja = await a.req({ t: 'create', name: 'Asha' }, isJoined);
    const b = client(srv.port); await b.open();
    const jb = await b.req({ t: 'join', code: ja.code, name: 'Bilal' }, isJoined);
    let r = await a.req({ t: 'start' }, roomWhere((m) => m.game));
    const first = r.game.turn;
    const me = r.game.players[first].id === ja.you ? a : b;
    expect([ja.you, jb.you]).toContain(r.game.players[first].id);
    let t = 0;
    for (let k = 0; k < 12 && r.game.turn === first; k++) {
      const g = r.game;
      const action = g.phase === 'buy' ? { type: 'buy' } : { type: 'roll' };
      t = Date.now();
      r = await me.req({ t: 'act', action }, roomWhere((m) => m.game && (m.game.turn !== first || (m.game.seq > g.seq && m.game.phase !== 'end'))));
    }
    expect(r.game.turn).not.toBe(first);
    expect(Date.now() - t).toBeLessThan(800);
    await a.close(); await b.close(); await srv.stop();
  });
});

describe('characters', () => {
  afterAll(() => { for (const p of procs) if (p.exitCode === null) p.kill('SIGKILL'); });
  it('there is always a free one', () => {
    expect(freeAvatar(['fox'], 'fox')).not.toBe('fox');
    expect(new Set(AVATARS.map((a) => a.id)).size).toBe(AVATARS.length);
    expect(AVATARS.length).toBeGreaterThanOrEqual(8);
  });
  it('pick one, nobody else can take it, computers get their own, and it survives the start', async () => {
    const srv = await startServer({}, fs.mkdtempSync(path.join(os.tmpdir(), 'folonomy-av-')));
    const a = client(srv.port); await a.open();
    const ja = await a.req({ t: 'create', name: 'Asha', avatar: 'panda' }, isJoined);
    const b = client(srv.port); await b.open();
    const jb = await b.req({ t: 'join', code: ja.code, name: 'Bilal', avatar: 'panda' }, isJoined);
    const face = (r, id) => r.members.find((m) => m.id === id).avatar;
    let r = await a.req({ t: 'addBot' }, roomWhere((m) => m.members.some((x) => x.bot)));
    expect(face(r, ja.you)).toBe('panda');
    expect(new Set(r.members.map((m) => m.avatar)).size).toBe(3);
    const isErr = (m) => m.t === 'error';
    expect((await b.req({ t: 'avatar', id: 'panda' }, isErr)).message).toMatch(/already has that character/);
    expect((await b.req({ t: 'avatar', id: '<img>' }, isErr)).message).toMatch(/does not exist/);
    r = await b.req({ t: 'avatar', id: 'cat' }, roomWhere((m) => face(m, jb.you) === 'cat'));
    r = await a.req({ t: 'start' }, roomWhere((m) => m.game));
    expect(face(r, jb.you)).toBe('cat');
    expect(r.game.settings.autoEndTurn).toBe(true);
    await a.close(); await b.close(); await srv.stop();
  });
});

describe('colours', () => {
  const css = fs.readFileSync(path.join(ROOT, 'client/src/faurus.css'), 'utf8');
  const v = (n) => new RegExp(`--f-${n}: (#[0-9a-f]{6})`).exec(css)[1];
  const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((n, c, i) => n + c * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  it('text reads at 4.5:1 or better on every surface, and on the main button', () => {
    for (const bg of ['b1', 'b2', 'b3']) for (const fg of ['text', 'text2', 'muted', 'faint', 'accent', 'ok', 'bad', 'warn', 'pivot', 'funding']) expect(ratio(v(fg), v(bg)), `${fg} on ${bg}`).toBeGreaterThan(4.5);
    for (const bg of ['accent', 'accent-2']) expect(ratio(v('ink'), v(bg))).toBeGreaterThan(4.5);
  });
  it('text reads at 4.5:1 or better on the ground, and everywhere in dark mode', () => {
    const block = (start) => { const i = css.indexOf(start); expect(i, start).toBeGreaterThan(-1); const t = css.slice(i, css.indexOf('}', i)); return (n) => new RegExp(`--f-${n}: (#[0-9a-f]{6})`).exec(t)[1]; };
    for (const start of ['.site, .game, .site .fo-lb {', ':root[data-mode="dark"] {\n', ':root[data-mode="dark"] :is(.site', ':root[data-mode="dark"] :is(.fo-board']) {
      const f = block(start);
      for (const bg of ['b1', 'b2', 'b3']) for (const fg of ['text', 'text2', 'muted', 'faint', 'accent', 'ok', 'bad', 'warn', 'pivot', 'funding']) expect(ratio(f(fg), f(bg)), `${start} ${fg} on ${bg}`).toBeGreaterThan(4.5);
      for (const bg of ['accent', 'accent-2']) expect(ratio(f('ink'), f(bg))).toBeGreaterThan(4.5);
    }
  });
  it('player colours stand out from the paper at 3:1 or better, and the ink line round every ticket band does too', () => {
    for (const c of THEME.playerColors) { expect(ratio(c, v('b2')), c).toBeGreaterThan(3); expect(ratio(c, '#1d1f1d'), `${c} in dark mode`).toBeGreaterThan(3); }
    for (const c of [v('b2'), ...Object.values(THEME.groups).map((x) => x.color)]) expect(ratio('#161816', c), c).toBeGreaterThan(3);
  });
});
