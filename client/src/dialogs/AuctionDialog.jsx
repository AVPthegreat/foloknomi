// AuctionDialog: a live auction. Current top bid and bidder, who is still in, quick bids (+10 / +50 / +100),
// a custom bid, Drop out, and the room clock: the server closes the auction AUCTION_SECONDS (default 12)
// after the last bid, so the countdown restarts on every new bid.
//
// Show it when: game.phase === 'auction' && game.auction (to every player and spectator).
//
// Props
//   game              room.game
//   theme             shared/theme.js
//   you               your member id (spectators and players who dropped out watch read-only)
//   auctionDeadline   snapshot.auctionDeadline (server ms) or null
//   serverNow         snapshot.serverNow (server ms when that snapshot was sent), to correct clock skew
//   onAct(action)     sends {t:'act', action}. This dialog sends exactly:
//                       { type: 'bid', amount }     amount = a whole number above game.auction.high, at most your cash
//                       { type: 'auctionPass' }     drop out (not allowed while you are the top bidder)
//   error             latest server error text
//   onClose()         optional: hide the dialog (the auction keeps running)
import { useEffect, useId, useRef, useState } from 'react';
import Dialog, { Avatar, ErrorNote } from './Dialog.jsx';
import PropertyCard from './PropertyCard.jsx';
import { Icon } from './icons.jsx';
import { HOTEL, bandOf, money, playerOf, ownedBySet, sellProblem, mortgageProblem, sellGain, mortgageValue } from './rules.js';

const STEPS = [10, 50, 100];

function useCountdown(deadline, serverNow) {
  // local deadline = now + (server deadline - server now), fixed when a new snapshot arrives
  const [local, setLocal] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [key, setKey] = useState(null);
  const k = `${deadline}|${serverNow}`;
  if (k !== key) {
    setKey(k);
    setLocal(deadline && serverNow ? Date.now() + (deadline - serverNow) : null);
  }
  useEffect(() => {
    if (!local) return undefined;
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, [local]);
  if (!local) return null;
  return Math.max(0, local - now);
}

export default function AuctionDialog({ game, theme, you, auctionDeadline, serverNow, onAct, error, onClose, totalSeconds = 12 }) {
  const a = game && game.auction;
  const msLeft = useCountdown(auctionDeadline, serverNow);
  const [custom, setCustom] = useState('');
  const [localErr, setLocalErr] = useState('');
  const inputId = useId();
  const hintId = useId();
  const lastHigh = useRef(a ? a.high : 0);
  const [bumped, setBumped] = useState(0);
  useEffect(() => {
    if (!a) return;
    if (a.high !== lastHigh.current) { lastHigh.current = a.high; setBumped((n) => n + 1); }
  }, [a]);

  if (!game || game.phase !== 'auction' || !a) return null;
  const sq = theme.squares[a.square];
  const me = playerOf(game, you);
  const m = (n) => money(theme, n);
  const inIt = !!me && !me.bankrupt && a.active.includes(me.id);
  const top = a.bidder === you;
  const min = a.high + 1;
  const secs = msLeft == null ? null : Math.ceil(msLeft / 1000);
  const frac = msLeft == null ? 1 : Math.min(1, msLeft / (totalSeconds * 1000));
  const urgent = secs != null && secs <= 3;
  const leader = playerOf(game, a.bidder);

  const bid = (amount) => {
    setLocalErr('');
    const v = Math.floor(Number(amount));
    if (!Number.isFinite(v) || v < min) { setLocalErr(`Bid at least ${m(min)}.`); return; }
    if (v > me.cash) { setLocalErr(`You have ${m(me.cash)}, so you cannot bid ${m(v)}.`); return; }
    onAct({ type: 'bid', amount: v });
    setCustom('');
  };

  const footer = inIt ? (
    <div className="fo-dlg-actions">
      <button type="button" className="fo-btn fo-btn-ghost" disabled={top} onClick={() => onAct({ type: 'auctionPass' })} title={top ? 'You are the top bidder' : undefined}>
        Drop out
      </button>
      <p className="fo-dlg-foot-note">{top ? 'You are winning. You cannot drop out while you lead.' : `Your cash ${m(me.cash)}`}</p>
    </div>
  ) : null;

  return (
    <Dialog
      title={`Auction: ${sq.name}`}
      eyebrow={`List price ${m(sq.price)}`}
      icon="auction"
      band={bandOf(theme, sq)}
      onClose={onClose}
      footer={footer}
      size="sm"
    >
      <div className="fo-auc-top">
        <div className="fo-auc-bid" aria-live="polite" aria-atomic="true">
          <p className="fo-auc-label">{a.bidder ? 'Top bid' : 'No bids yet'}</p>
          <p className="fo-auc-amount fo-num" key={bumped} data-bump={bumped ? '' : undefined}>{m(a.high)}</p>
          <p className="fo-auc-leader">
            {leader ? (<><Avatar player={leader} size={22} /><span>{leader.id === you ? 'You lead' : `${leader.name} leads`}</span></>) : <span>Opening bid is {m(1)} or more</span>}
          </p>
        </div>
        {secs != null && (
          <div className="fo-auc-clock" data-urgent={urgent ? '' : undefined} role="timer" aria-label={`${secs} seconds left`}>
            <svg viewBox="0 0 44 44" width="64" height="64" aria-hidden="true">
              <circle cx="22" cy="22" r="19" className="fo-auc-ring-bg" />
              <circle cx="22" cy="22" r="19" className="fo-auc-ring" style={{ strokeDasharray: 119.4, strokeDashoffset: 119.4 * (1 - frac) }} />
            </svg>
            <span className="fo-auc-secs fo-num" aria-hidden="true">{secs}</span>
          </div>
        )}
      </div>

      <PropertyCard theme={theme} index={a.square} game={game} viewer={inIt ? you : null} compact />

      {inIt ? (
        <div className="fo-auc-controls">
          <div className="fo-auc-quick" role="group" aria-label="Quick bids">
            {STEPS.map((k) => {
              const v = a.high + k;
              const ok = v <= me.cash;
              return (
                <button key={k} type="button" className="fo-btn fo-btn-bid" disabled={!ok} onClick={() => bid(v)} data-autofocus={k === STEPS[0] ? '' : undefined}>
                  <span className="fo-num"><span className="fo-sr">Bid </span>+{k}</span>
                  <small className="fo-num">{m(v)}</small>
                </button>
              );
            })}
          </div>
          <form className="fo-auc-custom" onSubmit={(e) => { e.preventDefault(); bid(custom); }}>
            <label htmlFor={inputId} className="fo-dlg-label">Your bid</label>
            <div className="fo-dlg-inputrow">
              <span className="fo-dlg-prefix" aria-hidden="true">{theme.currency}</span>
              <input
                id={inputId}
                className="fo-dlg-input fo-num"
                type="number"
                inputMode="numeric"
                min={min}
                max={me.cash}
                step="1"
                placeholder={String(min)}
                value={custom}
                aria-describedby={hintId}
                onChange={(e) => setCustom(e.target.value)}
              />
              <button type="submit" className="fo-btn fo-btn-primary" disabled={!custom}>Bid</button>
            </div>
            <p id={hintId} className="fo-dlg-hint">From {m(min)} up to {m(me.cash)}.</p>
          </form>
        </div>
      ) : (
        <p className="fo-dlg-note" role="status">{me && !me.bankrupt ? 'You have dropped out of this auction. You can watch the rest.' : 'You are watching this auction.'}</p>
      )}

      {inIt ? <RaiseForBid game={game} theme={theme} you={you} onAct={onAct} m={m} /> : null}

      <div className="fo-auc-bidders">
        <h3 className="fo-dlg-subhead">Still bidding</h3>
        <ul className="fo-auc-list">
          {game.players.filter((p) => !p.bankrupt).map((p) => {
            const active = a.active.includes(p.id);
            return (
              <li key={p.id} data-out={active ? undefined : ''}>
                <Avatar player={p} size={22} />
                <span className="fo-truncate">{p.id === you ? `${p.name} (you)` : p.name}</span>
                <span className="fo-auc-state">{a.bidder === p.id ? <><Icon name="crown" size={14} /> Top bid</> : active ? 'In' : 'Out'}</span>
              </li>
            );
          })}
        </ul>
      </div>
      <ErrorNote message={localErr || error} />
      {a.bidder == null && secs === 0 && <p className="fo-dlg-note">Closing. With no bids, {sq.name} stays with the bank.</p>}
    </Dialog>
  );
}

// v0.4.4: raise money for a bid without leaving the auction (the clock keeps running): sell an office, or mortgage.
// One row per company with its best next step, like the debt dialog; folded so the bid buttons stay in view.
function RaiseForBid({ game, theme, you, onAct, m }) {
  const rows = ownedBySet(game, theme, you).flatMap((set) => set.squares.map((i) => ({ i, set })))
    .filter(({ i }) => game.props[i].houses > 0 || !game.props[i].mortgaged);
  if (!rows.length) return null;
  return (
    <details className="fo-auc-raise">
      <summary>Raise money for a bid <span className="fo-dlg-hint">(sell offices or mortgage; the clock keeps running)</span></summary>
      <ul className="fo-debt-rows">
        {rows.map(({ i, set }) => {
          const sq = theme.squares[i];
          const pr = game.props[i];
          const sell = pr.houses > 0;
          const why = sell ? sellProblem(game, theme, you, i) : mortgageProblem(game, theme, you, i);
          return (
            <li key={i} className="fo-debt-row">
              <span className="fo-build-swatch" style={{ background: set.color }} aria-hidden="true" />
              <span className="fo-debt-prop">
                <span className="fo-truncate">{sq.name}</span>
                {why ? <span className="fo-debt-meta"><span>{why}</span></span> : null}
              </span>
              <button type="button" className="fo-btn fo-btn-soft fo-btn-sm" disabled={!!why}
                onClick={() => onAct(sell ? { type: 'sell', square: i } : { type: 'mortgage', square: i })}>
                {sell ? `${pr.houses === HOTEL ? 'Sell HQ' : 'Sell office'} +${m(sellGain(game, theme, you, i))}` : `Mortgage +${m(mortgageValue(sq))}`}
                <span className="fo-sr"> {sq.name}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
