// DebtDialog: you owe more cash than you have. Shows the debt, the shortfall, every way to raise cash right
// here (sell houses, mortgage), Pay once you can, and bankruptcy as a last step with a second confirmation.
// Play is blocked until the debt is settled, so this dialog cannot be dismissed with Escape unless the
// app passes onClose (e.g. to let the player open Trade and sell something to another player).
//
// Show it when: game.debts[0] exists. If game.debts[0].from === you it is yours to settle; everyone else
// sees a read-only "waiting" version.
//
// Props
//   game, theme, you   room.game, shared/theme.js, your member id
//   onAct(action)      sends {t:'act', action}. This dialog sends exactly:
//                        { type: 'sell', square }        sell one house level (half its cost)
//                        { type: 'mortgage', square }    mortgage for half the price
//                        { type: 'payDebt' }             pay game.debts[0] in full
//                        { type: 'bankrupt' }            give up: you leave the game
//   onTrade()          optional: open the TradeDialog (selling to another player is another way to raise cash)
//   error              latest server error text
//   onClose()          optional hide
import { useState } from 'react';
import Dialog, { ErrorNote, Levels } from './Dialog.jsx';
import { Icon } from './icons.jsx';
import { debtTo, debtWhy } from '../../../shared/engine.js';
import {
  HOTEL, money, mortgageProblem, mortgageTerms, mortgageValue, nameOf, ownedBySet, playerOf, raisableCash, sellGain, sellProblem,
} from './rules.js';


export default function DebtDialog({ game, theme, you, onAct, onTrade, error, onClose }) {
  const [confirming, setConfirming] = useState(false);
  const d = game && game.debts && game.debts[0];
  if (!d) return null;
  const mine = d.from === you;
  const me = playerOf(game, d.from);
  const m = (n) => money(theme, n);
  const creditor = d.to ? playerOf(game, d.to) : null;
  const short = Math.max(0, d.amount - me.cash);
  const can = raisableCash(game, theme, me.id);
  const hopeless = me.cash + can.total < d.amount;
  const later = game.debts.slice(1).filter((x) => x.from === me.id);
  // 2 Jan (founder 11640): say in simple words who owes whom, how much, and why
  const to = debtTo(game, d);
  const whyText = debtWhy(d);
  const why = whyText ? ` for ${whyText}` : '';
  const others = game.debts.filter((x) => x !== d);

  if (!mine) {
    return (
      <Dialog title={`${me.name} is raising cash`} eyebrow="Play is paused" icon="coins" onClose={onClose} size="sm">
        <p className="fo-dlg-note" role="status">{me.name} owes {m(d.amount)} to {to}{why} and has {m(me.cash)}. The game goes on once they pay or leave.</p>
        {others.length > 0 && <p className="fo-dlg-hint">Also waiting: {others.map((x) => `${nameOf(game, x.from)} owes ${m(x.amount)} to ${debtTo(game, x)}${debtWhy(x) ? ` for ${debtWhy(x)}` : ''}`).join('; ')}.</p>}
      </Dialog>
    );
  }

  // one row per property with its best next step: sell a house first, else mortgage
  const rows = ownedBySet(game, theme, you).flatMap((set) => set.squares.map((i) => ({ i, set })));

  const footer = confirming ? (
    <div className="fo-dlg-actions">
      <button type="button" className="fo-btn fo-btn-ghost" onClick={() => setConfirming(false)} data-autofocus="">Go back</button>
      <button type="button" className="fo-btn fo-btn-danger fo-btn-grow" onClick={() => onAct({ type: 'bankrupt' })}>Yes, declare bankruptcy</button>
    </div>
  ) : (
    <div className="fo-dlg-actions">
      <button type="button" className="fo-btn fo-btn-danger-ghost" onClick={() => setConfirming(true)}>Declare bankruptcy</button>
      <button type="button" className="fo-btn fo-btn-primary fo-btn-grow" disabled={short > 0} onClick={() => onAct({ type: 'payDebt' })} data-autofocus={short === 0 ? '' : undefined}>
        Pay {m(d.amount)}
      </button>
    </div>
  );

  return (
    <Dialog
      title={`You owe ${m(d.amount)}`}
      eyebrow={`To ${to}`}
      icon="alert"
      onClose={onClose}
      dismissible={!!onClose}
      footer={footer}
      role="alertdialog"
      describedBy="fo-debt-sum"
      size="md"
      className="fo-dlg-debt"
    >
      <p className="fo-dlg-note fo-debt-why">You owe <b>{m(d.amount)}</b> to <b>{to}</b>{whyText ? <>, for {whyText}</> : null}.</p>
      <div id="fo-debt-sum" className="fo-debt-meter">
        <div className="fo-debt-nums">
          <div><span className="fo-dlg-k">You have</span><span className="fo-dlg-v fo-num">{m(me.cash)}</span></div>
          <div><span className="fo-dlg-k">You owe</span><span className="fo-dlg-v fo-num">{m(d.amount)}</span></div>
          <div><span className="fo-dlg-k">{short > 0 ? 'Still needed' : 'Ready'}</span><span className={`fo-dlg-v fo-num ${short > 0 ? 'fo-neg' : 'fo-pos'}`}>{short > 0 ? m(short) : 'Pay now'}</span></div>
        </div>
        <div className="fo-debt-bar" role="progressbar" aria-label="Cash raised toward the debt" aria-valuemin={0} aria-valuemax={d.amount} aria-valuenow={Math.min(d.amount, me.cash)} aria-valuetext={`${m(Math.min(d.amount, me.cash))} of ${m(d.amount)}`}>
          <span style={{ width: `${Math.min(100, (me.cash / d.amount) * 100)}%` }} />
        </div>
        {later.length > 0 && <p className="fo-dlg-hint">After this you also owe {later.map((x) => `${m(x.amount)} to ${debtTo(game, x)}${debtWhy(x) ? `, for ${debtWhy(x)}` : ''}`).join('; ')}.</p>}
      </div>

      {confirming ? (
        <div className="fo-debt-confirm" role="alert">
          <h3 className="fo-dlg-subhead"><Icon name="flag" size={16} />Leave the game?</h3>
          <p>
            {creditor
              ? `${creditor.name} takes your cash, every property you own (mortgages stay, and they pay the 10% interest) and any get-out cards. Your offices go back to the bank for half their cost first.`
              : 'Your properties go back to the bank and are auctioned to the other players. Your offices go back to the bank.'}
          </p>
          <p>You cannot rejoin this game, but you can stay and watch.</p>
        </div>
      ) : (
        <>
          <h3 className="fo-dlg-subhead">Ways to raise cash</h3>
          {hopeless ? (
            <p className="fo-dlg-note fo-warn">Even after selling every office and mortgaging everything you would have {m(me.cash + can.total)}, which is {m(d.amount - me.cash - can.total)} short. A trade could still help; otherwise bankruptcy is the way out.</p>
          ) : (
            <p className="fo-dlg-hint">Selling offices could raise {m(can.buildings)} and mortgages {m(can.mortgages)}.</p>
          )}
          {rows.length === 0 && <p className="fo-dlg-note">You own no properties to sell or mortgage.</p>}
          <ul className="fo-debt-rows">
            {rows.map(({ i, set }) => {
              const sq = theme.squares[i];
              const pr = game.props[i];
              const sellWhy = sq.type === 'property' && pr.houses > 0 ? sellProblem(game, theme, you, i) : 'none';
              const mortWhy = mortgageProblem(game, theme, you, i);
              let btn = null;
              let note = '';
              if (pr.houses > 0) {
                btn = (
                  <button type="button" className="fo-btn fo-btn-soft fo-btn-sm" disabled={!!sellWhy} onClick={() => onAct({ type: 'sell', square: i })}>
                    {pr.houses === HOTEL ? 'Sell HQ' : 'Sell office'} +{m(sellGain(game, theme, you, i))}<span className="fo-sr"> on {sq.name}</span>
                  </button>
                );
                if (sellWhy) note = sellWhy;
              } else if (pr.mortgaged) {
                note = 'Mortgaged';
              } else {
                btn = (
                  <button type="button" className="fo-btn fo-btn-soft fo-btn-sm" disabled={!!mortWhy} onClick={() => onAct({ type: 'mortgage', square: i })}>
                    Mortgage +{m(mortgageValue(sq))}<span className="fo-sr"> {sq.name}</span>
                  </button>
                );
                note = mortWhy || mortgageTerms(theme, sq);
              }
              return (
                <li key={i} className="fo-debt-row" data-done={pr.mortgaged ? '' : undefined}>
                  <span className="fo-build-swatch" style={{ background: set.color }} aria-hidden="true" />
                  <span className="fo-debt-prop">
                    <span className="fo-truncate">{sq.name}</span>
                    {(pr.houses > 0 || note) && <span className="fo-debt-meta">{pr.houses > 0 && <Levels houses={pr.houses} />}{note && <span>{note}</span>}</span>}
                  </span>
                  {btn}
                </li>
              );
            })}
          </ul>
          {onTrade && (
            <button type="button" className="fo-btn fo-btn-ghost fo-btn-block" onClick={onTrade}><Icon name="trade" size={18} />Sell something to a player</button>
          )}
        </>
      )}
      <ErrorNote message={error} />
    </Dialog>
  );
}
