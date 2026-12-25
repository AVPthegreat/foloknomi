// Read-only helpers for the Folonomy dialogs: money, colours, and a MIRROR of the rule checks in
// folonomy/shared/engine.js (rent, mortgage values, build/sell/mortgage problems). The server is the only
// authority: these are here only so a dialog can grey out a button and say why before the player taps it.
// If engine.js changes a rule, change it here too (rules.selftest.mjs compares the two on random states).
//
// Every function takes the protocol's game state (room.game from a {t:'room'} snapshot) and the theme
// (shared/theme.js). Nothing here mutates its inputs.

export const BANK_HOUSES = 32;
export const BANK_HOTELS = 12;
export const HOTEL = 5; // houses === 5 means a hotel (the engine calls it a hotel)
// Words: the engine's houses/hotels are shown to players as offices/HQs (see src/words.js).

// ---------- money and names ----------
export function money(theme, n) {
  const v = Math.round(Number(n) || 0);
  const sign = v < 0 ? '-' : '';
  return `${sign}${(theme && theme.currency) || ''}${Math.abs(v).toLocaleString('en-IN')}`;
}
export const playerOf = (game, id) => (game && id ? game.players.find((p) => p.id === id) : null) || null;
export const nameOf = (game, id) => playerOf(game, id)?.name || 'the bank';
export const initialOf = (name) => (String(name || '?').trim()[0] || '?').toUpperCase();

// Black or white text, whichever reads better on a background colour (WCAG relative luminance).
export function readableOn(color) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(color || '').trim());
  if (!m) return '#0b0d12';
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const [r, g, b] = [0, 2, 4].map((k) => {
    const c = parseInt(h.slice(k, k + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return L > 0.179 ? '#0b0d12' : '#ffffff'; // 0.179: where black and white text give equal contrast
}

// The colour band of a square: its set colour, or the theme's Cloud / Infra colour.
export function bandOf(theme, sq) {
  if (!sq) return '#3a4257';
  if (sq.group && theme.groups[sq.group]) return theme.groups[sq.group].color;
  if (sq.type === 'station') return '#5b657d';
  if (sq.type === 'utility') return (theme.groups.utility && theme.groups.utility.color) || '#8a8f98';
  return '#3a4257';
}
export function setNameOf(theme, sq) {
  if (!sq) return '';
  if (sq.group && theme.groups[sq.group]) return theme.groups[sq.group].name;
  if (sq.type === 'station') return (theme.groups.station && theme.groups.station.name) || 'Station';
  if (sq.type === 'utility') return (theme.groups.utility && theme.groups.utility.name) || 'Utility';
  return '';
}
// A stable key for "the set this square belongs to" (stations and utilities are sets too).
export const setKeyOf = (sq) => (sq.group ? sq.group : sq.type);

// ---------- rules mirror (keep in step with shared/engine.js) ----------
export function groupSquares(theme, group) {
  const out = [];
  theme.squares.forEach((sq, i) => { if (sq.group === group) out.push(i); });
  return out;
}
export function ownsSet(game, theme, pid, group) {
  return groupSquares(theme, group).every((i) => game.props[i] && game.props[i].owner === pid);
}
export function countOwned(game, theme, pid, type) {
  let n = 0;
  theme.squares.forEach((sq, i) => { if (sq.type === type && game.props[i] && game.props[i].owner === pid) n += 1; });
  return n;
}
export function rentFor(game, theme, idx, diceTotal = 7) {
  const sq = theme.squares[idx];
  const pr = game.props[idx];
  if (!pr || pr.owner === null || pr.mortgaged) return 0;
  if (sq.type === 'property') {
    if (pr.houses > 0) return sq.rent[pr.houses];
    return ownsSet(game, theme, pr.owner, sq.group) ? sq.rent[0] * 2 : sq.rent[0];
  }
  if (sq.type === 'station') return 25 * 2 ** (countOwned(game, theme, pr.owner, 'station') - 1);
  if (sq.type === 'utility') return diceTotal * (countOwned(game, theme, pr.owner, 'utility') >= 2 ? 10 : 4);
  return 0;
}
export const mortgageValue = (sq) => Math.floor(sq.price / 2);
export const unmortgageCost = (sq) => Math.ceil(mortgageValue(sq) * 1.1);
export const mortgageInterest = (sq) => unmortgageCost(sq) - mortgageValue(sq);
export const sellValue = (sq) => Math.floor(sq.house / 2);

export function netWorth(game, theme, pid) {
  const p = playerOf(game, pid);
  if (!p) return 0;
  let w = p.cash;
  theme.squares.forEach((sq, i) => {
    const pr = game.props[i];
    if (!pr || pr.owner !== pid) return;
    w += pr.mortgaged ? 0 : mortgageValue(sq);
    if (pr.houses) w += Math.floor((pr.houses * sq.house) / 2);
  });
  return w;
}

export function buildProblem(game, theme, pid, idx) {
  const sq = theme.squares[idx];
  const pr = game.props[idx];
  if (game.phase === 'auction') return 'Wait for the auction to finish.';
  if (!sq || sq.type !== 'property') return 'Only company squares can have offices.';
  if (pr.owner !== pid) return 'You do not own this.';
  if (!ownsSet(game, theme, pid, sq.group)) return 'You need the whole colour set first.';
  const set = groupSquares(theme, sq.group);
  if (set.some((i) => game.props[i].mortgaged)) return 'Unmortgage every property in the set first.';
  if (pr.houses >= HOTEL) return 'This already has an HQ.';
  const min = Math.min(...set.map((i) => game.props[i].houses));
  if (pr.houses > min) return 'Build evenly: add to the emptier companies in this set first.';
  if (pr.houses === 4 && game.bank.hotels < 1) return 'The bank has no HQs left (all 12 are on the board). Wait until someone sells one.';
  if (pr.houses < 4 && game.bank.houses < 1) return 'The bank has no offices left (all 32 are on the board). Wait until someone sells or upgrades to an HQ.';
  if (playerOf(game, pid).cash < sq.house) return 'Not enough cash.';
  return null;
}
export function sellProblem(game, theme, pid, idx) {
  const sq = theme.squares[idx];
  const pr = game.props[idx];
  if (game.phase === 'auction') return 'Wait for the auction to finish.';
  if (!sq || sq.type !== 'property' || pr.owner !== pid) return 'You do not own this.';
  if (pr.houses === 0) return 'There is nothing built here.';
  const set = groupSquares(theme, sq.group);
  const max = Math.max(...set.map((i) => game.props[i].houses));
  if (pr.houses < max) return 'Sell evenly: sell from the fuller properties in this set first.';
  if (pr.houses === HOTEL && game.bank.houses < 4) return `The bank has only ${game.bank.houses} offices, so this HQ cannot be broken up yet (it needs 4).`;
  return null;
}
export function mortgageProblem(game, theme, pid, idx) {
  const sq = theme.squares[idx];
  const pr = game.props[idx];
  if (game.phase === 'auction') return 'Wait for the auction to finish.';
  if (!pr || pr.owner !== pid) return 'You do not own this.';
  if (pr.mortgaged) return 'Already mortgaged.';
  if (sq.type === 'property' && groupSquares(theme, sq.group).some((i) => game.props[i].houses > 0)) return 'Sell the offices in this set first.';
  return null;
}
export function unmortgageProblem(game, theme, pid, idx) {
  const sq = theme.squares[idx];
  const pr = game.props[idx];
  if (game.phase === 'auction') return 'Wait for the auction to finish.';
  if (!pr || pr.owner !== pid) return 'You do not own this.';
  if (!pr.mortgaged) return 'It is not mortgaged.';
  if (playerOf(game, pid).cash < unmortgageCost(sq)) return 'Not enough cash.';
  return null;
}
// Why a property cannot go into a trade (null = it can).
export function tradeProblem(game, theme, idx) {
  const sq = theme.squares[idx];
  if (sq.type === 'property' && groupSquares(theme, sq.group).some((j) => game.props[j].houses > 0)) {
    return `Sell the offices in the ${theme.groups[sq.group].name} set before trading it.`;
  }
  return null;
}

// ---------- grouping for lists ----------
// The squares a player owns, grouped by set in board order: [{ key, name, color, squares:[idx] }].
export function ownedBySet(game, theme, pid) {
  const sets = new Map();
  theme.squares.forEach((sq, i) => {
    const pr = game.props[i];
    if (!pr || pr.owner !== pid) return;
    const key = setKeyOf(sq);
    if (!sets.has(key)) sets.set(key, { key, name: setNameOf(theme, sq), color: bandOf(theme, sq), squares: [] });
    sets.get(key).squares.push(i);
  });
  return [...sets.values()];
}

// The most cash a player could raise right now: sell every house and hotel, then mortgage everything.
export function raisableCash(game, theme, pid) {
  let buildings = 0;
  let mortgages = 0;
  theme.squares.forEach((sq, i) => {
    const pr = game.props[i];
    if (!pr || pr.owner !== pid) return;
    if (pr.houses) buildings += pr.houses * sellValue(sq);
    if (!pr.mortgaged) mortgages += mortgageValue(sq);
  });
  return { buildings, mortgages, total: buildings + mortgages };
}

// Theme cards have one text; the first sentence reads as a headline, the rest as the body.
export function splitCardText(text) {
  const t = String(text || '').trim();
  const m = /^(.+?[.!?])\s+(.+)$/s.exec(t);
  return m ? { title: m[1], body: m[2] } : { title: t, body: '' };
}

// Build the protocol message for an action (what the plain client sends): {t:'act', action}.
export const actMessage = (action) => ({ t: 'act', action });
