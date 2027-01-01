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
// v0.4.4 ("make it soft and smooth"): watchers' beats about 25-30% shorter; your own reading time is unchanged
// (the dice settle 120 ms sooner). The client also fast-forwards other people's beats when it falls behind (useGameFx).
const MS = {
  dice: [DICE_MS + 200, DICE_MS + 300], card: [2400, 7000], tax: [1600, 4500], rest: [1700, 5000], outage: [1100, 2800], jail: [1800, 5500],
  visit: [1000, 3000], pass: [700, 1200], rent: [1300, 3000], own: [900, 1800], norent: [1000, 2400], locked: [1000, 2600],
  nobuildings: [900, 1800], buy: [1300, 1900], won: [1400, 1900], nobids: [1000, 1300], auction: [500, 600], owes: [1000, 900],
  miss: [1300, 2600], freed: [1000, 1700], stuck: [1100, 3000], triples: [1300, 2800], trade: [1400, 1800], tradeNo: [700, 1500],
  build: [0, 0], sellb: [0, 0], mortgage: [600, 0], unmortgage: [500, 0], out: [2000, 2600], // v0.4.4: builds and office sales never take over the centre (a small pill instead)
};
export function beatMs(f, own) {
  if (f.kind === 'move') return moveMs(f);
  if (f.kind === 'pass' && f.landed) return own ? 2600 : 1000;
  const m = MS[f.kind];
  return m ? m[own ? 1 : 0] : 0;
}
export const showMs = (list, isPerson) => (list || []).reduce((n, f) => n + beatMs(f, isPerson(f.pid)), 0);
