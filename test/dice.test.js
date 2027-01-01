import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import { createGame, act } from '../shared/engine.js';
import { THEME } from '../shared/theme.js';
import { DICE, DICE_MS, beatMs } from '../shared/beats.js';
import { ORIENT, FACES } from '../client/src/ui/diceFaces.js';

const rad = (a) => (a * Math.PI) / 180;
const rx = ([x, y, z], a) => [x, y * Math.cos(rad(a)) - z * Math.sin(rad(a)), y * Math.sin(rad(a)) + z * Math.cos(rad(a))];
const ry = ([x, y, z], a) => [x * Math.cos(rad(a)) + z * Math.sin(rad(a)), y, -x * Math.sin(rad(a)) + z * Math.cos(rad(a))];
const facing = (v, [x, y]) => { const f = FACES.find((q) => q.v === v); return rx(ry(rx(ry([0, 0, 1], f.y), f.x), y), x)[2]; };

describe('dice', () => {
  it('the number rolled is the face you see, for all six, and opposite faces add up to 7', () => {
    for (let v = 1; v <= 6; v++) {
      for (let q = 1; q <= 6; q++) expect(facing(q, ORIENT[v]), `face ${q} when ${v} is rolled`).toBeCloseTo(q === v ? 1 : q === 7 - v ? -1 : 0, 6);
    }
  });
  it('both dice are fair and independent: every one of the 36 results comes up about equally often', () => {
    const rng = () => crypto.randomInt(0, 2 ** 32) / 2 ** 32; // the server's own source
    const g = createGame({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], theme: THEME, rng });
    const n = 14400;
    const seen = {};
    for (let i = 0; i < n; i++) { const d = act(g, g.players[g.turn].id, { type: 'roll' }, THEME, rng).state.fxList.find((f) => f.kind === 'dice').dice; seen[d] = (seen[d] || 0) + 1; }
    expect(Object.keys(seen)).toHaveLength(36);
    const chi = Object.values(seen).reduce((t, c) => t + (c - n / 36) ** 2 / (n / 36), 0);
    expect(chi).toBeLessThan(90); // 35 degrees of freedom: a fair pair goes over this about once in a million runs
  });
  it('each bounce is shorter than the one before, and nobody moves until the dice lie still', () => {
    for (const { hits } of DICE) for (let k = 2; k < hits.length; k++) expect(hits[k] - hits[k - 1]).toBeLessThan(hits[k - 1] - hits[k - 2]);
    expect(beatMs({ kind: 'dice' }, true)).toBeGreaterThan(DICE_MS);
  });
});
