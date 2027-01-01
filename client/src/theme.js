// The theme (names, prices, currency, card texts)
// is loaded from the server at start (/api/theme) so the client always shows what the server plays;
// the copy bundled at build time is only the fallback for an older server.
import BUNDLED_THEME from '../../shared/theme.js';
import { brandKey } from './logos/brands.js';
import { words } from './words.js';
// Rules (checks, rent, mortgage maths) are the server's own engine, loaded at start: see rules/live.js.
import {
  buildProblem, sellProblem, mortgageProblem, unmortgageProblem, rentFor, mortgageValue, unmortgageCost, mortgageInterest, netWorth, ownsSet, groupSquares, ownedInGroup, setNeed,
} from './rules/live.js';

export {
  buildProblem, sellProblem, mortgageProblem, unmortgageProblem, rentFor, mortgageValue, unmortgageCost, mortgageInterest, netWorth, ownsSet, groupSquares, ownedInGroup, setNeed,
};

// The design reads a few rent tables by the names of an older theme: fill them in from ours (utilityMult, setThreshold).
// Read-only additions; the engine never sees different numbers.
function withTables(t) {
  const mult = t.utilityTimes || t.utilityMult || [4, 10];
  return { ...t, utilityTimes: mult, nearestUtilityTimes: t.nearestUtilityTimes ?? mult[mult.length - 1], stationRent: t.stationRent || [25, 50, 100, 200],
    buildNeed: t.setThreshold ?? t.buildNeed };
}
export let THEME = withTables(BUNDLED_THEME);
const fmt = new Intl.NumberFormat('en-IN');
export const money = (n) => `${THEME.currency}${fmt.format(Math.round(Number(n) || 0))}`;

// The kit's square kinds: go, jail, parking, gotojail, chance, chest, tax, station, utility, property.
function kitType(sq) {
  switch (sq.type) {
    case 'start': return 'go';
    case 'rest': return 'parking';
    case 'card': return sq.deck === 'pivot' ? 'chance' : 'chest';
    default: return sq.type;
  }
}

// Company marks (logos/brands.js): every company or cloud square gets a brand key; null means a monogram fallback.
const isCompany = (sq) => sq && (sq.type === 'property' || sq.type === 'station');
// A square may name its mark with `logo` (theme v0.4) when the key differs from its name.
export const brandOf = (sq) => (isCompany(sq) ? (sq.logo && brandKey(sq.logo)) || brandKey(sq.name) || `name:${sq.name}` : null);

const mapSquares = () => THEME.squares.map((sq) => ({
  name: sq.name,
  brand: brandOf(sq),
  home: (sq.logo ? brandKey(sq.logo) : brandKey(sq.name)) === 'faurus' || undefined,
  type: kitType(sq),
  color: sq.type === 'property' ? THEME.groups[sq.group].color : undefined,
  // colourless tickets (Cloud, Infra) get a white or silver band; `color` stays empty so nothing treats it as a company colour
  band: sq.type === 'station' || sq.type === 'utility' ? THEME.groups[sq.type].color : undefined,
  groupName: sq.group ? THEME.groups[sq.group].name : undefined,
  price: sq.price ?? (sq.type === 'tax' ? sq.amount : undefined),
  rent: sq.type === 'property' ? sq.rent : undefined,
}));

const makeLabels = () => ({
  property: 'Company',
  station: 'Cloud',
  utility: 'Infra',
  tax: 'Bill to pay',
  chance: THEME.decks.pivot.name,
  chest: THEME.decks.funding.name,
  go: 'Start',
  jail: THEME.squares[10].name,
  parking: 'Rest house',
  gotojail: 'Go to the ' + THEME.squares[10].name,
});

export let SQUARES = mapSquares();
export let TYPE_LABELS = makeLabels();
export let JAIL_NAME = THEME.squares[10].name;
export let START_NAME = THEME.squares[0].name;

function valid(t) {
  return t && Array.isArray(t.squares) && t.squares.length === 40 && t.groups && t.cards && t.decks && typeof t.currency === 'string';
}
export function setTheme(t) {
  if (!valid(t)) return false;
  THEME = withTables(t);
  SQUARES = mapSquares();
  TYPE_LABELS = makeLabels();
  JAIL_NAME = THEME.squares[10].name;
  START_NAME = THEME.squares[0].name;
  return true;
}
export async function loadTheme() {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 3000);
    const res = await fetch('/api/theme', { signal: ctl.signal, headers: { accept: 'application/json' } });
    clearTimeout(timer);
    if (res.ok) setTheme(await res.json());
  } catch { /* older server: keep the bundled theme */ }
}

// Card title: the theme's own title (v0.2), else the first sentence of the text.
export function cardParts(deck, idx, fallbackText = '') {
  const c = THEME.cards?.[deck]?.[idx];
  const text = words((c && c.text) || fallbackText);
  if (c && c.title) return { title: words(c.title), text };
  const m = /^(.+?[.!?])\s+(.+)$/.exec(text);
  return m ? { title: m[1], text: m[2] } : { title: THEME.decks?.[deck]?.name || 'Card', text };
}

export function squareColor(i) {
  const sq = THEME.squares[i];
  return sq && sq.group ? THEME.groups[sq.group].color : '#8a8f98';
}

// One plain line about a square: what happens if you land there.
export function squareSummary(g, i, you) {
  const sq = THEME.squares[i];
  const pr = g && g.props[i];
  switch (sq.type) {
    case 'property': case 'station': case 'utility': {
      if (!pr || pr.owner === null) return `For sale · ${money(sq.price)}`;
      const owner = g.players.find((p) => p.id === pr.owner);
      const has = owner && owner.id === you ? 'You own it' : `${owner?.name || 'Someone'} owns it`;
      if (pr.mortgaged) return `${has} · mortgaged, no rent`;
      if (sq.type === 'utility') return `${has} · rent depends on the dice`;
      return `${has} · rent ${money(rentFor(g, THEME, i, 7))}`;
    }
    case 'tax': return `Pay ${money(sq.amount)}`;
    case 'card': return `Draw a ${THEME.decks[sq.deck].name} card`;
    case 'jail': return 'Just visiting: nothing to pay';
    case 'gotojail': return `Go straight to the ${JAIL_NAME}`;
    case 'rest': return `${g?.settings?.jackpot && g.jackpot ? `Collect the ${money(g.jackpot)} pot. ` : ''}${g?.settings?.restSkip ? 'Rest: miss your next turn' : 'Take a break. Nothing happens'}`;
    case 'start': return `Collect ${money(THEME.salary)} each time you pass`;
    default: return '';
  }
}
