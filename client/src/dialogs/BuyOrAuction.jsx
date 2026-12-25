// BuyOrAuction: the square you landed on is for sale. Shows its deed, your cash before and after, and
// Buy / Auction (or Pass when the room has auctions off).
//
// Show it when: game.phase === 'buy' (the square is game.pendingBuy). The player whose turn it is
// (game.players[game.turn]) decides; everyone else sees the same card read-only ("Ravi is deciding").
//
// Props
//   game      room.game from the latest {t:'room'} snapshot
//   theme     shared/theme.js
//   you       your member id (snapshot.you)
//   onAct(action)  send {t:'act', action} over the socket. This dialog sends exactly:
//                    { type: 'buy' }       buy game.pendingBuy at its list price
//                    { type: 'decline' }   send it to auction (or pass when settings.auctions is false)
//   error     latest server error text ({t:'error', message}) to show inside the dialog
//   onClose() optional: lets the player hide the card to look at the board (Escape / close). The choice
//             is still owed, so give the player a way to reopen it.
import { useId, useRef } from 'react';
import Dialog, { ErrorNote, usePending } from './Dialog.jsx';
import PropertyCard from './PropertyCard.jsx';
import { Icon } from './icons.jsx';
import { bandOf, money, nameOf } from './rules.js';

export default function BuyOrAuction({ game, theme, you, onAct, error, onClose }) {
  const shortId = useId();
  const buyRef = useRef(null);
  const auctionRef = useRef(null);
  const [busy, run] = usePending(game && game.seq, error);
  if (!game || game.phase !== 'buy' || game.pendingBuy == null) return null;
  const idx = game.pendingBuy;
  const sq = theme.squares[idx];
  const cur = game.players[game.turn];
  const mine = cur.id === you;
  const me = game.players.find((p) => p.id === you);
  const m = (n) => money(theme, n);
  const auctions = game.settings.auctions;
  const short = mine ? sq.price - me.cash : 0;
  const canBuy = mine && short <= 0;

  const footer = mine ? (
    <div className="fo-dlg-actions">
      <button
        type="button"
        ref={auctionRef}
        className="fo-btn fo-btn-ghost"
        disabled={busy}
        onClick={run(() => onAct({ type: 'decline' }))}
        data-autofocus={!canBuy ? '' : undefined}
      >
        <Icon name={auctions ? 'auction' : 'arrowRight'} size={18} />
        {auctions ? 'Auction' : 'Pass'}
      </button>
      <button
        type="button"
        ref={buyRef}
        className="fo-btn fo-btn-primary fo-btn-grow"
        disabled={!canBuy || busy}
        aria-describedby={mine && short > 0 ? shortId : undefined}
        onClick={run(() => onAct({ type: 'buy' }))}
        data-autofocus={canBuy ? '' : undefined}
      >
        <Icon name="buy" size={18} />
        Buy for {m(sq.price)}
      </button>
    </div>
  ) : null;

  return (
    <Dialog
      title={mine ? `Buy ${sq.name}?` : `${sq.name} is for sale`}
      eyebrow={mine ? 'For sale' : `${nameOf(game, cur.id)} is deciding`}
      icon="buy"
      band={bandOf(theme, sq)}
      onClose={onClose}
      footer={footer}
      size="sm"
    >
      <PropertyCard theme={theme} index={idx} game={game} viewer={mine ? you : null} />
      {mine && (
        <dl className="fo-dlg-ledger" aria-label="Your cash">
          <dt>Your cash</dt><dd className="fo-num">{m(me.cash)}</dd>
          <dt>After buying</dt><dd className={`fo-num ${short > 0 ? 'fo-neg' : ''}`}>{short > 0 ? `${m(short)} short` : m(me.cash - sq.price)}</dd>
        </dl>
      )}
      {mine && short > 0 && (
        <p id={shortId} className="fo-dlg-note">
          You need {m(short)} more to buy it. Mortgage or sell houses first, or {auctions ? 'put it up for auction, where you can still bid' : 'pass on it'}.
        </p>
      )}
      {mine && auctions && short <= 0 && (
        <p className="fo-dlg-note">If you choose Auction, every player still in the game can bid on it, you included.</p>
      )}
      {!mine && <p className="fo-dlg-note" role="status">Waiting for {nameOf(game, cur.id)} to buy it{auctions ? ' or send it to auction' : ' or pass'}.</p>}
      <ErrorNote message={error} />
    </Dialog>
  );
}
