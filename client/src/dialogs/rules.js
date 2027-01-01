// Read-only helpers for the Folonomy dialogs: money, colours, grouping. Every rule (rent, mortgage values and
// interest, build/sell/mortgage checks, net worth) is the server's own engine, through ../rules/live.js; nothing
// here re-implements one. Reasons are reworded for players with words() (offices/HQs).
// scripts/rules.selftest.mjs checks this file against the current shared/engine.js.
//
// Every function takes the protocol's game state (room.game from a {t:'room'} snapshot) and the theme
// (shared/theme.js). Nothing here mutates its inputs.

import * as L from '../rules/live.js';
import { words } from '../words.js';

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
  if (theme.groups[sq.type]) return theme.groups[sq.type].color; // Cloud and Infra: white and silver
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

// ---------- rules: the engine's, through live bindings ----------
export const groupSquares = (theme, group) => L.groupSquares(theme, group);
export const ownsSet = (game, theme, pid, group) => L.ownsSet(game, theme, pid, group);
export const ownedInGroup = (game, theme, pid, group) => L.ownedInGroup(game, theme, pid, group);
export const setNeed = (theme, group) => L.setNeed(theme, group);
export function countOwned(game, theme, pid, type) {
  let n = 0;
  theme.squares.forEach((sq, i) => { if (sq.type === type && game.props[i] && game.props[i].owner === pid) n += 1; });
  return n;
}
export const rentFor = (game, theme, idx, diceTotal = 7) => L.rentFor(game, theme, idx, diceTotal);
export const mortgageValue = (sq) => L.mortgageValue(sq);
export const unmortgageCost = (sq) => L.unmortgageCost(sq);
export const mortgageInterest = (sq) => L.mortgageInterest(sq);
// Both numbers before a player mortgages (v0.4.2): what they get now and exactly what lifting will cost, from the engine.
export const mortgageTerms = (theme, sq) => `You get ${money(theme, mortgageValue(sq))} now · to lift the mortgage later you pay ${money(theme, unmortgageCost(sq))}`;
export const sellValue = (sq) => Math.floor(sq.house / 2); // one office level back to the bank
// What selling one step on this square pays right now, as the engine would pay it (an HQ sold while the bank is
// short of offices is bought back as several levels). Falls back to one level when the sale is not allowed.
export function sellGain(game, theme, pid, idx) {
  const r = L.dryRun(game, theme, pid, { type: 'sell', square: idx });
  return r.error ? sellValue(theme.squares[idx]) : r.cash;
}
export const dryRun = (game, theme, pid, action) => L.dryRun(game, theme, pid, action);

export const netWorth = (game, theme, pid) => (playerOf(game, pid) ? L.netWorth(game, theme, pid) : 0);

// The engine refuses any of these while an auction runs; the dialogs say so first.
const waitAuction = (game) => (game.phase === 'auction' ? 'Wait for the auction to finish.' : null);
// v0.4.4: a player still bidding may sell offices and mortgage during the auction (to raise money for a bid)
const bidding = (game, pid) => !!(game.phase === 'auction' && game.auction && game.auction.active.includes(pid));
const waitAuctionUnlessBidding = (game, pid) => (bidding(game, pid) ? null : waitAuction(game));
export const buildProblem = (game, theme, pid, idx) => waitAuction(game) || words(L.buildProblem(game, theme, pid, idx));
export const sellProblem = (game, theme, pid, idx) => waitAuctionUnlessBidding(game, pid) || words(L.sellProblem(game, theme, pid, idx));
export const mortgageProblem = (game, theme, pid, idx) => waitAuctionUnlessBidding(game, pid) || words(L.mortgageProblem(game, theme, pid, idx));
export const unmortgageProblem = (game, theme, pid, idx) => waitAuction(game) || words(L.unmortgageProblem(game, theme, pid, idx));
// Why a property cannot go into a trade (null = it can).
export function tradeProblem(game, theme, idx) {
  const sq = theme.squares[idx];
  if (sq.type === 'property' && ownedInGroup(game, theme, game.props[idx].owner, sq.group).some((j) => game.props[j].houses > 0)) {
    return `Sell the offices on ${theme.groups[sq.group].name} before trading it.`;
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
