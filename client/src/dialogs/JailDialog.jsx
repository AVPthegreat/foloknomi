// JailDialog: you are serving notice at the Notice Period (theme.squares[10]). Before rolling you can pay
// the fine, use a get-out card, or roll for a double. Three tries: after the third failed roll the fine is
// charged and you move anyway.
//
// Show it when: game.phase === 'roll', the current player is you, and that player's inJail is true.
//
// Props
//   game, theme, you   room.game, shared/theme.js, your member id
//   onAct(action)      sends {t:'act', action}. This dialog sends exactly:
//                        { type: 'roll' }      roll for a double (a double frees you and you move)
//                        { type: 'payFine' }   pay theme.jailFine and leave; then roll as normal
//                        { type: 'useCard' }   use a held get-out card and leave; then roll as normal
//   error              latest server error text
//   onClose()          optional: hide it to build or mortgage first (you still owe a choice)
import Dialog, { ErrorNote, usePending } from './Dialog.jsx';
import { Icon } from './icons.jsx';
import { money, playerOf } from './rules.js';

export default function JailDialog({ game, theme, you, onAct, error, onClose }) {
  const [busy, run] = usePending(game && game.seq, error);
  const me = playerOf(game, you);
  if (!game || !me || game.phase !== 'roll' || game.players[game.turn].id !== you || !me.inJail) return null;
  const m = (n) => money(theme, n);
  const place = theme.squares[10].name;
  const fine = theme.jailFine;
  const tries = me.jailTries; // failed rolls so far (0..2)
  const last = tries === 2;
  const cards = me.cards.length;
  const canPay = me.cash >= fine;

  return (
    <Dialog title={`You are on the ${place}`} eyebrow={`Try ${tries + 1} of 3`} icon="jail" onClose={onClose} size="sm">
      <div className="fo-jail-tries" role="img" aria-label={`${tries} of 3 tries used`}>
        {[0, 1, 2].map((k) => <span key={k} data-used={k < tries ? '' : undefined} data-now={k === tries ? '' : undefined} />)}
      </div>
      <p className="fo-dlg-note">Leave by rolling a double, paying {m(fine)}, or using a get-out card. You keep collecting rent while you wait.</p>
      <div className="fo-jail-options">
        <button type="button" className="fo-option" data-primary="" disabled={busy} onClick={run(() => onAct({ type: 'roll' }))} data-autofocus="">
          <span className="fo-option-icon"><Icon name="dice" size={22} /></span>
          <span className="fo-option-text">
            <span className="fo-option-title">Roll for a double</span>
            <span className="fo-option-sub">{last ? `Last try. No double means you pay ${m(fine)} and move.` : 'A double frees you and you move that many squares.'}</span>
          </span>
        </button>
        <button type="button" className="fo-option" disabled={!canPay || busy} onClick={run(() => onAct({ type: 'payFine' }))}>
          <span className="fo-option-icon"><Icon name="coins" size={22} /></span>
          <span className="fo-option-text">
            <span className="fo-option-title">Pay {m(fine)}</span>
            <span className="fo-option-sub">{canPay ? `Leave now, then roll as usual. You have ${m(me.cash)}.` : `You have only ${m(me.cash)}.`}</span>
          </span>
        </button>
        <button type="button" className="fo-option" disabled={!cards || busy} onClick={run(() => onAct({ type: 'useCard' }))}>
          <span className="fo-option-icon"><Icon name="key" size={22} /></span>
          <span className="fo-option-text">
            <span className="fo-option-title">Use a get-out card</span>
            <span className="fo-option-sub">{cards ? `You hold ${cards}. Leave free, then roll as usual.` : `You hold none. They come from ${Object.values(theme.decks).map((d) => d.name).join(' and ')} cards.`}</span>
          </span>
        </button>
      </div>
      <ErrorNote message={error} />
    </Dialog>
  );
}
