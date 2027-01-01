// MortgageDialog: mortgage a property for half its price, or lift a mortgage for that amount plus 10%.
// A mortgaged property charges no rent. Properties in a set with houses must have the houses sold first.
//
// Show it when: the player opens Mortgage (any turn, not during an auction).
//
// Props
//   game, theme, you   room.game, shared/theme.js, your member id
//   onAct(action)      sends {t:'act', action}. This dialog sends exactly:
//                        { type: 'mortgage', square }     receive the mortgage value
//                        { type: 'unmortgage', square }   pay the lift cost (mortgage value + 10%, rounded up)
//   error              latest server error text
//   onClose()          close
import { useState } from 'react';
import Dialog, { ErrorNote } from './Dialog.jsx';
import { Icon } from './icons.jsx';
import {
  mortgageProblem, mortgageTerms, mortgageValue, money, ownedBySet, playerOf, unmortgageCost, unmortgageProblem,
} from './rules.js';

export default function MortgageDialog({ game, theme, you, onAct, error, onClose }) {
  const me = playerOf(game, you);
  const m = (n) => money(theme, n);
  const sets = ownedBySet(game, theme, you);
  const all = sets.flatMap((s) => s.squares);
  const mortgaged = all.filter((i) => game.props[i].mortgaged);
  const [tab, setTab] = useState(mortgaged.length && mortgaged.length === all.length ? 'lift' : 'raise');
  const canRaise = all.filter((i) => !mortgageProblem(game, theme, you, i)).reduce((n, i) => n + mortgageValue(theme.squares[i]), 0);
  const liftAll = mortgaged.reduce((n, i) => n + unmortgageCost(theme.squares[i]), 0);
  const shown = (i) => (tab === 'raise' ? !game.props[i].mortgaged : game.props[i].mortgaged);

  return (
    <Dialog title="Mortgages" eyebrow={`Your cash ${m(me ? me.cash : 0)}`} icon="mortgage" onClose={onClose} size="md">
      <div
        className="fo-seg"
        role="tablist"
        aria-label="Mortgage or lift"
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          e.preventDefault();
          const next = tab === 'raise' ? 'lift' : 'raise';
          setTab(next);
          e.currentTarget.querySelector(`#fo-mt-${next}`)?.focus();
        }}
      >
        <button type="button" role="tab" id="fo-mt-raise" aria-selected={tab === 'raise'} tabIndex={tab === 'raise' ? 0 : -1} aria-controls="fo-mt-panel" className="fo-seg-btn" onClick={() => setTab('raise')}>
          Mortgage <span className="fo-seg-n fo-num">{all.length - mortgaged.length}</span>
        </button>
        <button type="button" role="tab" id="fo-mt-lift" aria-selected={tab === 'lift'} tabIndex={tab === 'lift' ? 0 : -1} aria-controls="fo-mt-panel" className="fo-seg-btn" onClick={() => setTab('lift')}>
          Lift mortgage <span className="fo-seg-n fo-num">{mortgaged.length}</span>
        </button>
      </div>
      <p className="fo-dlg-hint">
        {tab === 'raise'
          ? `You can raise up to ${m(canRaise)} now. A mortgaged property charges no rent until you lift the mortgage.`
          : mortgaged.length ? `Lifting every mortgage costs ${m(liftAll)} (the mortgage value plus 10%).` : 'Nothing is mortgaged.'}
      </p>
      {game.phase === 'auction' && <p className="fo-dlg-note" role="status">{game.auction && game.auction.active.includes(you) ? 'You can mortgage to raise money for your bid; lifting mortgages waits until the auction ends.' : 'Mortgages are paused until the auction finishes.'}</p>}
      <div id="fo-mt-panel" role="tabpanel" aria-labelledby={tab === 'raise' ? 'fo-mt-raise' : 'fo-mt-lift'}>
        {all.length === 0 && (
          <div className="fo-dlg-empty"><Icon name="mortgage" size={28} /><p><b>You own no properties yet.</b></p><p>Buy a square you land on, win an auction or trade for one.</p></div>
        )}
        {all.length > 0 && !all.some(shown) && (
          <p className="fo-dlg-note">{tab === 'raise' ? 'Everything you own is already mortgaged.' : 'None of your properties are mortgaged.'}</p>
        )}
        {sets.map((set) => {
          const rows = set.squares.filter(shown);
          if (!rows.length) return null;
          return (
            <section key={set.key} className="fo-mt-set" aria-label={`${set.name} set`}>
              <h3 className="fo-mt-setname"><span className="fo-build-swatch" style={{ background: set.color }} aria-hidden="true" />{set.name}</h3>
              <ul className="fo-mt-rows">
                {rows.map((i) => {
                  const sq = theme.squares[i];
                  const pr = game.props[i];
                  const why = tab === 'raise' ? mortgageProblem(game, theme, you, i) : unmortgageProblem(game, theme, you, i);
                  return (
                    <li key={i} className="fo-mt-row" data-mortgaged={pr.mortgaged ? '' : undefined}>
                      <div className="fo-mt-prop">
                        <span className="fo-mt-name">{sq.name}</span>
                        <span className="fo-mt-meta">{why ? <span className="fo-warn">{why}</span> : tab === 'raise' ? mortgageTerms(theme, sq) : `Mortgaged for ${m(mortgageValue(sq))} · lift for ${m(unmortgageCost(sq))}`}</span>
                      </div>
                      {tab === 'raise' ? (
                        <button type="button" className="fo-btn fo-btn-soft fo-btn-sm" disabled={!!why} onClick={() => onAct({ type: 'mortgage', square: i })}>
                          <span className="fo-sr">Mortgage {sq.name} for </span>+{m(mortgageValue(sq))}
                        </button>
                      ) : (
                        <button type="button" className="fo-btn fo-btn-primary fo-btn-sm" disabled={!!why} onClick={() => onAct({ type: 'unmortgage', square: i })}>
                          Pay {m(unmortgageCost(sq))}<span className="fo-sr"> to lift the mortgage on {sq.name}</span>
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
      <ErrorNote message={error} />
    </Dialog>
  );
}
