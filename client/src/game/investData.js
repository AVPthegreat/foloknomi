// v0.4.6 invest in companies: pure view helpers (no React). The engine is the judge; these only describe.
import {
  investProblem, sellShareProblem, sharePrice, shareSellValue, shareholders, sharesOf, sharesPaying, dividendPerShare, SHARES_MAX, rentFor,
} from '../../../shared/engine.js';
import { THEME, money } from '../theme.js';

const nameOf = (g, id) => g.players.find((p) => p.id === id)?.name || 'someone';
export const investOn = (g) => !!(g && g.settings && g.settings.invest === true);

// "Shares: Dark x2, panda man x1" (null when nobody holds any)
export function shareholdersText(g, i) {
  const rows = shareholders(g, i);
  if (!rows.length) return null;
  return `Shares: ${rows.map((r) => `${nameOf(g, r.holder)} x${r.n}`).join(', ')}`;
}

// The companies you could invest in now (or soon): owned by someone else, at least 1 office or an HQ, not mortgaged.
export function investRows(g, you) {
  const rows = [];
  THEME.squares.forEach((sq, i) => {
    const pr = g.props[i];
    if (sq.type !== 'property' || !pr || !pr.owner || pr.owner === you || pr.mortgaged || (pr.houses || 0) < 1) return;
    const rent = rentFor(g, THEME, i, 7);
    const mine = shareholders(g, i).find((r) => r.holder === you)?.n || 0;
    rows.push({
      i, name: sq.name, owner: nameOf(g, pr.owner), houses: pr.houses, price: sharePrice(g, THEME, i), rent, perShare: dividendPerShare(rent),
      mine, max: SHARES_MAX, why: investProblem(g, THEME, you, i), holders: shareholdersText(g, i),
    });
  });
  return rows.sort((a, b) => (a.why ? 1 : 0) - (b.why ? 1 : 0) || b.perShare / b.price - a.perShare / a.price);
}

// Your shares, grouped by company, with what selling one gives back now.
export function myShares(g, you) {
  const by = new Map();
  for (const x of sharesOf(g, you)) {
    const r = by.get(x.square) || { i: x.square, name: THEME.squares[x.square].name, n: 0, paid: 0, last: null };
    r.n += 1; r.paid += x.price; r.last = x;
    by.set(x.square, r);
  }
  return [...by.values()].map((r) => ({
    ...r, worth: sharesOf(g, you).filter((x) => x.square === r.i).reduce((n, x) => n + shareSellValue(x), 0), sellFor: shareSellValue(r.last),
    paying: sharesPaying(g, r.i) && g.props[r.i].owner !== you, owner: nameOf(g, g.props[r.i].owner), why: sellShareProblem(g, THEME, you, r.i),
  }));
}

export const shareLabel = (n) => `${n} ${n === 1 ? 'share' : 'shares'}`;
export { money };
