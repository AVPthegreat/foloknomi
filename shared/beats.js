// How long each game event stays on screen. The client plays the engine's fx in order, one "beat" at a time (dice, the
// walk, then what the square did). The server adds up the same numbers, so a turn never ends, and a computer never
// moves, while a player is still reading what happened to them.
export const HOP_MS = 130;

// One throw of two dice. `hits` are the ms at which each die strikes the table: a die that keeps about 60% of its speed
// is in the air 60% as long after every bounce. The picture (ui/Dice.jsx) and the sound (sound.js) both use these numbers.
const bounces = (first, air) => [0, 1, 2, 3].reduce((t, k) => [...t, Math.round(t[k] + air * 0.6 ** k)], [first]);
export const DICE = [{ hits: bounces(250, 300) }, { hits: bounces(315, 330) }];
export const DICE_MS = Math.max(...DICE.map((d) => d.hits[d.hits.length - 1]));

// Walking time: dice-sized moves hop square by square, longer jumps are one arc (the same rule as boardGeometry.hopPath).
export function moveMs({ from, to }) {
  const fwd = (to - from + 40) % 40;
  const back = (from - to + 40) % 40;
  const hops = fwd <= 12 ? fwd : back <= 3 ? back : 0;
  return (hops ? hops * HOP_MS : 460) + 140;
}

// kind: [ms for people watching, ms for the player it happens to]
const MS = {
  dice: [DICE_MS + 420, DICE_MS + 420], card: [3000, 7000], tax: [2200, 4500], rest: [2300, 5000], outage: [1500, 2800], jail: [2300, 5500],
  visit: [1400, 3000], pass: [900, 1200], rent: [1800, 3000], own: [1200, 1800], norent: [1400, 2400], locked: [1400, 2600],
  nobuildings: [1200, 1800], buy: [1800, 1900], won: [1900, 1900], nobids: [1300, 1300], auction: [600, 600], owes: [1300, 900],
  miss: [1800, 2600], freed: [1300, 1700], stuck: [1500, 3000], triples: [1600, 2800], trade: [1800, 1800], tradeNo: [900, 1500],
  build: [900, 0], sellb: [800, 0], mortgage: [800, 0], unmortgage: [700, 0], out: [2400, 2600],
};
export function beatMs(f, own) {
  if (f.kind === 'move') return moveMs(f);
  if (f.kind === 'pass' && f.landed) return own ? 2600 : 1300;
  const m = MS[f.kind];
  return m ? m[own ? 1 : 0] : 0;
}
export const showMs = (list, isPerson) => (list || []).reduce((n, f) => n + beatMs(f, isPerson(f.pid)), 0);
