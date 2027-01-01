// The rule numbers and checks the client shows come from the SERVER's own engine: /shared/engine.js, the file the
// server plays by, loaded once at start (the plain client imports it the same way). The client never re-implements
// a rule. Until it loads (or if a server does not serve it) the engine bundled at build time is used, except for the
// mortgage maths, which uses integer arithmetic exactly like the engine: 200 * 1.1 is 220.00000000000003 in floating
// point and would round up to 221.
//
// These are live bindings (`export let`): modules that import them see the server's version once loadRules() is done.
import * as BUNDLED from '../../../shared/engine.js';

const intMortgageValue = (sq) => Math.floor(sq.price / 2);
const intMortgageInterest = (sq) => Math.ceil(intMortgageValue(sq) / 10);

export let mortgageValue = intMortgageValue;
export let mortgageInterest = intMortgageInterest;
export let unmortgageCost = (sq) => intMortgageValue(sq) + intMortgageInterest(sq);
export let rentFor = BUNDLED.rentFor;
export let netWorth = BUNDLED.netWorth;
export let ownsSet = BUNDLED.ownsSet;
export let groupSquares = BUNDLED.groupSquares;
export let ownedInGroup = BUNDLED.ownedInGroup;
export let setNeed = BUNDLED.setNeed;
export let buildProblem = BUNDLED.buildProblem;
export let sellProblem = BUNDLED.sellProblem;
export let mortgageProblem = BUNDLED.mortgageProblem;
export let unmortgageProblem = BUNDLED.unmortgageProblem;
export let act = BUNDLED.act;
export let BANK_HOUSES = BUNDLED.BANK_HOUSES ?? 32;
export let BANK_HOTELS = BUNDLED.BANK_HOTELS ?? 12;
export let source = 'bundled'; // 'bundled' | 'server'

const NEEDED = ['act', 'mortgageValue', 'unmortgageCost', 'rentFor', 'netWorth', 'ownsSet', 'groupSquares', 'ownedInGroup', 'setNeed', 'buildProblem', 'sellProblem', 'mortgageProblem', 'unmortgageProblem'];

// Use an engine module's rules (the server's at runtime; a test passes one in). Returns false if it lacks any.
export function setRules(E, from = 'server') {
  if (!E || NEEDED.some((k) => typeof E[k] !== 'function')) return false;
  mortgageValue = E.mortgageValue;
  unmortgageCost = E.unmortgageCost;
  // older engines have no mortgageInterest: it is whatever lifting costs over the mortgage value
  mortgageInterest = typeof E.mortgageInterest === 'function' ? E.mortgageInterest : (sq) => E.unmortgageCost(sq) - E.mortgageValue(sq);
  rentFor = E.rentFor;
  netWorth = E.netWorth;
  ownsSet = E.ownsSet;
  groupSquares = E.groupSquares;
  ownedInGroup = E.ownedInGroup;
  setNeed = E.setNeed;
  buildProblem = E.buildProblem;
  sellProblem = E.sellProblem;
  mortgageProblem = E.mortgageProblem;
  unmortgageProblem = E.unmortgageProblem;
  act = E.act;
  if (typeof E.BANK_HOUSES === 'number') BANK_HOUSES = E.BANK_HOUSES;
  if (typeof E.BANK_HOTELS === 'number') BANK_HOTELS = E.BANK_HOTELS;
  source = from;
  return true;
}

// Run an action through the engine on a copy of the game, without sending anything: what the server would do.
// Returns { error } or { state, cash } (cash = how much the player's cash changes). The room snapshot is the engine
// state minus its effects list, so the engine reads it as is. Used to show exact amounts (an HQ sold while the bank
// is short of offices pays for several levels) and to plan whole-set steps.
export function dryRun(game, theme, pid, action) {
  try {
    const r = act(game, pid, action, theme, () => 0.5);
    if (!r || r.error) return { error: (r && r.error) || 'Not now.' };
    const cashOf = (g) => (g.players.find((p) => p.id === pid) || { cash: 0 }).cash;
    return { state: r.state, cash: cashOf(r.state) - cashOf(game) };
  } catch {
    return { error: 'Not now.' };
  }
}

// Load the server's engine (same origin, so the page's CSP allows it). Gives up after 4 s and keeps the fallback.
export async function loadRules() {
  if (typeof location === 'undefined') return false;
  const url = `${location.origin}/shared/engine.js`;
  try {
    const E = await Promise.race([
      import(/* @vite-ignore */ url),
      new Promise((_, no) => { setTimeout(() => no(new Error('timeout')), 4000); }),
    ]);
    return setRules(E, 'server');
  } catch {
    return false;
  }
}
