// Rules helpers come from the shared folder (pure functions). The theme (names, prices, currency, card texts)
// is loaded from the server at start (/api/theme) so the client always shows what the server plays;
// the copy bundled at build time is only the fallback for an older server.
import BUNDLED_THEME from '../../shared/theme.js';
import LOGOS from './logos.json';
import {
  buildProblem, sellProblem, mortgageProblem, unmortgageProblem, rentFor, mortgageValue, unmortgageCost, netWorth, ownsSet, groupSquares,
} from '../../shared/engine.js';

export {
  buildProblem, sellProblem, mortgageProblem, unmortgageProblem, rentFor, mortgageValue, unmortgageCost, netWorth, ownsSet, groupSquares,
};

export let THEME = BUNDLED_THEME;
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

export const slug = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// Company icons fetched once at build time (scripts/fetch-logos.mjs); a monogram when there is none.
const logoKey = (name) => (slug(name).startsWith('faurus') ? 'faurus' : slug(name));
export const logoFor = (sq) => (sq && (sq.type === 'property' || sq.type === 'station') && LOGOS[logoKey(sq.name)] ? `/${LOGOS[logoKey(sq.name)]}` : null);
const monogram = (name) => {
  const words = String(name).replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  if (words[0].length <= 4 && words[0] === words[0].toUpperCase()) return words[0];
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
};

const mapSquares = () => THEME.squares.map((sq) => ({
  name: sq.name,
  logo: logoFor(sq),
  home: logoKey(sq.name) === 'faurus' || undefined,
  monogram: (sq.type === 'property' || sq.type === 'station') && !logoFor(sq) ? monogram(sq.name) : undefined,
  type: kitType(sq),
  color: sq.type === 'property' ? THEME.groups[sq.group].color : undefined,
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
  parking: 'Free square',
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
  THEME = t;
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
  const text = (c && c.text) || fallbackText;
  if (c && c.title) return { title: c.title, text };
  const m = /^(.+?[.!?])\s+(.+)$/.exec(text);
  return m ? { title: m[1], text: m[2] } : { title: THEME.decks?.[deck]?.name || 'Card', text };
}

export function squareColor(i) {
  const sq = THEME.squares[i];
  return sq && sq.group ? THEME.groups[sq.group].color : '#8a8f98';
}

// One plain line about a square: what happens if you land there.
export function squareSummary(g, i) {
  const sq = THEME.squares[i];
  const pr = g && g.props[i];
  switch (sq.type) {
    case 'property': case 'station': case 'utility': {
      if (!pr || pr.owner === null) return `For sale · ${money(sq.price)}`;
      const owner = g.players.find((p) => p.id === pr.owner);
      if (pr.mortgaged) return `${owner?.name || 'Someone'} owns it · mortgaged, no rent`;
      if (sq.type === 'utility') return `${owner?.name || 'Someone'} owns it · rent depends on the dice`;
      return `${owner?.name || 'Someone'} owns it · rent ${money(rentFor(g, THEME, i, 7))}`;
    }
    case 'tax': return `Pay ${money(sq.amount)}`;
    case 'card': return `Draw a ${THEME.decks[sq.deck].name} card`;
    case 'jail': return 'Just visiting, unless you are serving notice';
    case 'gotojail': return `Go straight to the ${JAIL_NAME}`;
    case 'rest': return g?.settings?.jackpot && g.jackpot ? `Collect the ${money(g.jackpot)} pot` : 'Take a break. Nothing happens';
    case 'start': return `Collect ${money(THEME.salary)} each time you pass`;
    default: return '';
  }
}
