// Folonomy board geometry: 40 squares on the edge of an 11x11 grid.
// Index 0 is the bottom-right corner; play runs clockwise from the player's view:
// bottom row right-to-left (0..10), left column bottom-to-top (10..20),
// top row left-to-right (20..30), right column top-to-bottom (30..39).

export const SQUARE_COUNT = 40;
export const CORNER = 1.6; // corner squares are 1.6x a normal square's width
export const TRACK = 9 + 2 * CORNER; // 12.2 units across the board

/** Grid line (1..11) -> centre as a fraction of the board side. */
function lineCenter(k) {
  if (k === 1) return CORNER / 2 / TRACK;
  if (k === 11) return (TRACK - CORNER / 2) / TRACK;
  return (CORNER + (k - 2) + 0.5) / TRACK;
}

/** Row/column (1-based) of square i in the 11x11 grid. */
export function gridCell(i) {
  if (i <= 10) return { row: 11, col: 11 - i };
  if (i < 20) return { row: 11 - (i - 10), col: 1 };
  if (i <= 30) return { row: 1, col: 1 + (i - 20) };
  return { row: 1 + (i - 30), col: 11 };
}

/** Which edge a square sits on; corners are 'corner'. */
export function sideOf(i) {
  if (i % 10 === 0) return 'corner';
  if (i < 10) return 'bottom';
  if (i < 20) return 'left';
  if (i < 30) return 'top';
  return 'right';
}

/** Centre of square i as {x, y} fractions (0..1) of the board side. */
export function squareCenter(i) {
  const { row, col } = gridCell(((i % SQUARE_COUNT) + SQUARE_COUNT) % SQUARE_COUNT);
  return { x: lineCenter(col), y: lineCenter(row) };
}

/**
 * Where a token stands on square i: pushed toward the outer edge so the
 * colour band and the name stay visible (corners: the centre).
 */
export function tokenPoint(i, inward = 1.0) {
  // v5: tokens stand just inside the open centre, touching their square's inner edge, so the
  // logo, the name and the price of the square stay readable.
  const n = ((i % SQUARE_COUNT) + SQUARE_COUNT) % SQUARE_COUNT;
  const c = squareCenter(n);
  const d = inward / TRACK;
  switch (sideOf(n)) {
    case 'bottom': return { x: c.x, y: c.y - d };
    case 'top': return { x: c.x, y: c.y + d };
    case 'left': return { x: c.x + d, y: c.y };
    case 'right': return { x: c.x - d, y: c.y };
    default: {
      // corners: the inner corner of the square (towards the board's middle), clear of the centred icon and label
      const k = 0.62 / TRACK;
      return { x: c.x + Math.sign(0.5 - c.x) * k, y: c.y + Math.sign(0.5 - c.y) * k };
    }
  }
}

/** Small offsets so several tokens on one square do not cover each other. */
export function clusterOffset(slot, count, isCorner, side) {
  if (count <= 1) return { ox: 0, oy: 0 };
  if (!isCorner && side && side !== 'corner') {
    // along the inner edge, three to a row; further rows step into the open centre
    const perRow = Math.min(3, count);
    const along = ((slot % 3) - (perRow - 1) / 2) * (count === 2 ? 0.36 : 0.32) / TRACK;
    const depth = Math.floor(slot / 3) * 0.46 / TRACK;
    if (side === 'bottom') return { ox: along, oy: -depth };
    if (side === 'top') return { ox: along, oy: depth };
    if (side === 'left') return { ox: depth, oy: along };
    return { ox: -depth, oy: along };
  }
  const unit = (isCorner ? 0.24 : 0.2) / TRACK;
  const pattern = [
    [-1, -1], [1, -1], [-1, 1], [1, 1],
    [0, -1.6], [0, 1.6], [-1.6, 0], [1.6, 0],
  ];
  const [dx, dy] = pattern[slot % pattern.length];
  return { ox: dx * unit, oy: dy * unit };
}

/**
 * Squares a token visits moving from `from` to `to` (excluding `from`).
 * Dice-sized moves hop forward; short backward moves ("go back 3") hop backward;
 * anything longer (a jump to Audit, for example) is a single arc.
 */
export function hopPath(from, to, maxHop = 12) {
  if (from === to) return [];
  const fwd = (to - from + SQUARE_COUNT) % SQUARE_COUNT;
  const back = (from - to + SQUARE_COUNT) % SQUARE_COUNT;
  if (fwd <= maxHop) return Array.from({ length: fwd }, (_, k) => (from + k + 1) % SQUARE_COUNT);
  if (back <= Math.min(maxHop, 3)) return Array.from({ length: back }, (_, k) => (from - k - 1 + SQUARE_COUNT) % SQUARE_COUNT);
  return [to];
}

export function prefersReducedMotion() {
  return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
