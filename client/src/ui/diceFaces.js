// The die as a cube: where each face sits, and the turn [x, y] in degrees that brings it to the front.
// Opposite faces add up to 7, like a real die. test/dice.test.js checks that every number really ends up in front.
export const ORIENT = { 1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180] };
export const FACES = [
  { v: 1, x: 0, y: 0 }, { v: 6, x: 0, y: 180 }, { v: 3, x: 0, y: 90 }, { v: 4, x: 0, y: -90 }, { v: 2, x: 90, y: 0 }, { v: 5, x: -90, y: 0 },
];
export const PIPS = { 1: [5], 2: [3, 7], 3: [3, 5, 7], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
