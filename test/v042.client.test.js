// v0.4.2 client check (the founder's friend): before mortgaging, the dialogs and the company card show both numbers,
// "You get X now · to lift the mortgage later you pay Y", with Y exactly what the engine charges to unmortgage.
import { describe, it, expect } from 'vitest';
import THEME from '../shared/theme.js';
import { mortgageValue, unmortgageCost, createGame, act } from '../shared/engine.js';
import { mortgageTerms } from '../client/src/dialogs/rules.js';
import fs from 'node:fs';

const money = (n) => `${THEME.currency}${Number(n).toLocaleString('en-IN')}`;

describe('mortgage terms shown before mortgaging', () => {
  it('every buyable square: the text carries the engine\'s own mortgage value and lift cost', () => {
    THEME.squares.forEach((sq, i) => {
      if (!sq.price) return;
      const t = mortgageTerms(THEME, sq);
      expect(t).toBe(`You get ${money(mortgageValue(sq))} now · to lift the mortgage later you pay ${money(unmortgageCost(sq))}`);
      // and the engine really charges that much to lift it
      let s = createGame({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], settings: {}, theme: THEME, rng: () => 0.3 });
      s.props[i].owner = 'a';
      s = act(s, 'a', { type: 'mortgage', square: i }, THEME).state;
      const before = s.players.find((p) => p.id === 'a').cash;
      s = act(s, 'a', { type: 'unmortgage', square: i }, THEME).state;
      expect(before - s.players.find((p) => p.id === 'a').cash).toBe(unmortgageCost(sq));
    });
  });
  it('the Mortgage dialog, the Raise-money (debt) dialog and the company card use it', () => {
    for (const f of ['MortgageDialog.jsx', 'DebtDialog.jsx', 'PropertyCard.jsx']) {
      expect(fs.readFileSync(new URL(`../client/src/dialogs/${f}`, import.meta.url), 'utf8')).toMatch(/mortgageTerms\(theme, sq\)/);
    }
  });
});
