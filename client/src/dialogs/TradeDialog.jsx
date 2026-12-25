// TradeDialog: make, answer and counter trade offers.
//
//   Compose   pick a player, pick properties / cash / get-out cards on both sides, send.
//   Incoming  an offer sent to you: what you get, what you give, the 10% interest you would owe on any
//             mortgaged property you receive, and Accept / Decline / Counter.
//   Outgoing  your own open offer, waiting for an answer, with Cancel (the server allows one open offer
//             per player, so composing shows this view while one is open).
//
// Show it when: the player opens Trade, or taps an offer in game.trades.
//
// Props
//   game, theme, you   room.game, shared/theme.js, your member id
//   offerId            optional: open on this offer (a game.trades[].id)
//   initialTo          optional: preselect the other player in Compose
//   onAct(action)      sends {t:'act', action}. This dialog sends exactly:
//                        { type: 'proposeTrade', to, give: { cash, props: [squareIdx], cards }, get: { cash, props, cards } }
//                        { type: 'acceptTrade', id }    { type: 'declineTrade', id }    { type: 'cancelTrade', id }
//                      Counter = { type: 'declineTrade', id } then { type: 'proposeTrade', ... } with the sides
//                      swapped and editable (the protocol has no counter message; this is what one means).
//   error              latest server error text
//   onClose()          close the dialog (Escape, close button, backdrop)
import { useId, useMemo, useState } from 'react';
import Dialog, { Avatar, ErrorNote } from './Dialog.jsx';
import { Icon } from './icons.jsx';
import {
  bandOf, money, mortgageInterest, nameOf, ownedBySet, playerOf, readableOn, tradeProblem,
} from './rules.js';

const EMPTY = { cash: '', props: [], cards: 0 };
const toInt = (v) => Math.max(0, Math.floor(Number(v) || 0));

function sideIsEmpty(s) { return !toInt(s.cash) && !s.props.length && !s.cards; }

function describe(theme, side) {
  const parts = side.props.map((i) => theme.squares[i].name);
  if (side.cash) parts.push(money(theme, side.cash));
  if (side.cards) parts.push(`${side.cards} get-out card${side.cards > 1 ? 's' : ''}`);
  return parts.length ? parts.join(', ') : 'nothing';
}

// One side of an offer, read-only
function AssetList({ game, theme, side, empty = 'Nothing' }) {
  const m = (n) => money(theme, n);
  if (sideIsEmpty({ cash: side.cash, props: side.props, cards: side.cards })) return <p className="fo-trade-none">{empty}</p>;
  return (
    <ul className="fo-trade-assets">
      {side.props.map((i) => {
        const sq = theme.squares[i];
        const pr = game.props[i];
        return (
          <li key={i} className="fo-trade-asset">
            <span className="fo-trade-swatch" style={{ background: bandOf(theme, sq) }} aria-hidden="true" />
            <span className="fo-truncate">{sq.name}</span>
            {pr && pr.mortgaged && <span className="fo-tag-mini">Mortgaged</span>}
            <span className="fo-trade-val fo-num">{m(sq.price)}</span>
          </li>
        );
      })}
      {side.cash > 0 && (
        <li className="fo-trade-asset"><Icon name="coins" size={16} /><span>Cash</span><span className="fo-trade-val fo-num">{m(side.cash)}</span></li>
      )}
      {side.cards > 0 && (
        <li className="fo-trade-asset"><Icon name="key" size={16} /><span>{side.cards} get-out card{side.cards > 1 ? 's' : ''}</span></li>
      )}
    </ul>
  );
}

const interestOn = (game, theme, props) => props.reduce((n, i) => n + (game.props[i] && game.props[i].mortgaged ? mortgageInterest(theme.squares[i]) : 0), 0);

// One side of an offer, editable
function SidePicker({ game, theme, owner, side, onChange, label, cashInputId }) {
  const m = (n) => money(theme, n);
  const sets = ownedBySet(game, theme, owner.id);
  const cash = side.cash === '' ? 0 : toInt(side.cash);
  const over = cash > owner.cash;
  const toggle = (i) => onChange({ ...side, props: side.props.includes(i) ? side.props.filter((x) => x !== i) : [...side.props, i] });
  return (
    <fieldset className="fo-trade-side">
      <legend className="fo-trade-legend">
        <Avatar player={owner} size={22} />
        <span>{label}</span>
      </legend>
      {sets.length ? (
        <div className="fo-trade-sets">
          {sets.map((set) => (
            <div key={set.key} className="fo-trade-set" style={{ '--chip': set.color }}>
              <span className="fo-trade-setname">{set.name}</span>
              <div className="fo-trade-chips">
                {set.squares.map((i) => {
                  const sq = theme.squares[i];
                  const why = tradeProblem(game, theme, i);
                  const on = side.props.includes(i);
                  const mort = game.props[i].mortgaged;
                  return (
                    <label key={i} className="fo-trade-chip" data-on={on ? '' : undefined} data-blocked={why ? '' : undefined} title={why || undefined}>
                      <input type="checkbox" checked={on} disabled={!!why} onChange={() => toggle(i)} aria-describedby={why ? `${cashInputId}-why-${i}` : undefined} />
                      <span className="fo-trade-chip-band" style={{ background: set.color, color: readableOn(set.color) }} aria-hidden="true">
                        {on && <Icon name="check" size={14} strokeWidth={2.4} />}
                      </span>
                      <span className="fo-trade-chip-name">{sq.name}</span>
                      {mort && <span className="fo-tag-mini">Mortgaged</span>}
                      {why && <span id={`${cashInputId}-why-${i}`} className="fo-sr">{why}</span>}
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : <p className="fo-trade-none">No properties.</p>}
      {sets.some((s) => s.squares.some((i) => tradeProblem(game, theme, i))) && (
        <p className="fo-dlg-hint">Sets with offices cannot be traded until the offices are sold.</p>
      )}
      <div className="fo-trade-row">
        <label className="fo-dlg-label" htmlFor={cashInputId}>Cash</label>
        <div className="fo-dlg-inputrow fo-dlg-inputrow-sm">
          <span className="fo-dlg-prefix" aria-hidden="true">{theme.currency}</span>
          <input
            id={cashInputId}
            className="fo-dlg-input fo-num"
            type="number"
            inputMode="numeric"
            min="0"
            max={owner.cash}
            step="1"
            placeholder="0"
            value={side.cash}
            aria-invalid={over ? 'true' : undefined}
            aria-describedby={`${cashInputId}-hint`}
            onChange={(e) => onChange({ ...side, cash: e.target.value })}
          />
        </div>
      </div>
      <p id={`${cashInputId}-hint`} className={`fo-dlg-hint ${over ? 'fo-neg' : ''}`}>{over ? `${owner.name} has only ${m(owner.cash)}.` : `Up to ${m(owner.cash)}.`}</p>
      {owner.cards.length > 0 && (
        <div className="fo-trade-row">
          <span className="fo-dlg-label" id={`${cashInputId}-cards`}>Get-out cards</span>
          <div className="fo-stepper" role="group" aria-labelledby={`${cashInputId}-cards`}>
            <button type="button" className="fo-iconbtn" aria-label="One fewer card" disabled={side.cards <= 0} onClick={() => onChange({ ...side, cards: side.cards - 1 })}><Icon name="minus" size={16} /></button>
            <output className="fo-num" aria-live="polite">{side.cards} of {owner.cards.length}</output>
            <button type="button" className="fo-iconbtn" aria-label="One more card" disabled={side.cards >= owner.cards.length} onClick={() => onChange({ ...side, cards: side.cards + 1 })}><Icon name="plus" size={16} /></button>
          </div>
        </div>
      )}
    </fieldset>
  );
}

export default function TradeDialog({ game, theme, you, offerId = null, initialTo = null, onAct, error, onClose }) {
  const me = playerOf(game, you);
  const others = game.players.filter((p) => !p.bankrupt && p.id !== you);
  const [viewId, setViewId] = useState(offerId);
  const [to, setTo] = useState(initialTo && others.some((p) => p.id === initialTo) ? initialTo : others[0]?.id || null);
  const [give, setGive] = useState(EMPTY);
  const [get, setGet] = useState(EMPTY);
  const [counterOf, setCounterOf] = useState(null);
  const [confirmAccept, setConfirmAccept] = useState(false);
  const uid = useId();
  const m = (n) => money(theme, n);

  const viewing = viewId != null ? game.trades.find((t) => t.id === viewId) : null;
  const outgoing = game.trades.find((t) => t.from === you) || null;
  const incoming = game.trades.filter((t) => t.to === you);
  const other = playerOf(game, to);

  const startCounter = (t) => {
    setCounterOf(t.id);
    setTo(t.from);
    setGive({ cash: t.get.cash ? String(t.get.cash) : '', props: [...t.get.props], cards: t.get.cards });
    setGet({ cash: t.give.cash ? String(t.give.cash) : '', props: [...t.give.props], cards: t.give.cards });
    setViewId(null);
  };

  const pickPlayer = (id) => { setTo(id); setGet(EMPTY); };

  const giveClean = useMemo(() => ({ cash: toInt(give.cash), props: give.props, cards: give.cards }), [give]);
  const getClean = useMemo(() => ({ cash: toInt(get.cash), props: get.props, cards: get.cards }), [get]);

  // ---------- an offer ----------
  if (viewing) {
    const forMe = viewing.to === you;
    const fromMe = viewing.from === you;
    const from = playerOf(game, viewing.from);
    const target = playerOf(game, viewing.to);
    const myInterest = forMe ? interestOn(game, theme, viewing.give.props) : fromMe ? interestOn(game, theme, viewing.get.props) : 0;
    const cashDelta = forMe ? viewing.give.cash - viewing.get.cash : viewing.get.cash - viewing.give.cash;
    const footer = forMe ? (
      <div className="fo-dlg-actions fo-dlg-actions-3">
        <button type="button" className="fo-btn fo-btn-ghost" onClick={() => onAct({ type: 'declineTrade', id: viewing.id })}>Decline</button>
        <button type="button" className="fo-btn fo-btn-ghost" onClick={() => startCounter(viewing)}><Icon name="trade" size={18} />Counter</button>
        {confirmAccept ? (
          <button type="button" className="fo-btn fo-btn-primary fo-btn-grow" data-autofocus="" onClick={() => onAct({ type: 'acceptTrade', id: viewing.id })}>
            <Icon name="check" size={18} />Yes, accept
          </button>
        ) : (
          <button type="button" className="fo-btn fo-btn-primary fo-btn-grow" onClick={() => setConfirmAccept(true)}>Accept</button>
        )}
      </div>
    ) : fromMe ? (
      <div className="fo-dlg-actions">
        <button type="button" className="fo-btn fo-btn-danger-ghost" onClick={() => onAct({ type: 'cancelTrade', id: viewing.id })}>Cancel offer</button>
        <button type="button" className="fo-btn fo-btn-ghost fo-btn-grow" onClick={onClose}>Keep waiting</button>
      </div>
    ) : null;
    return (
      <Dialog
        title={forMe ? `${from.name} offers a trade` : fromMe ? `Your offer to ${target.name}` : `${from.name} to ${target.name}`}
        eyebrow={forMe ? 'Trade offer' : fromMe ? 'Waiting for an answer' : 'Trade offer'}
        icon="trade"
        onClose={onClose}
        footer={footer}
        size="md"
      >
        <div className="fo-trade-cols">
          <section className="fo-trade-col" aria-labelledby={`${uid}-a`}>
            <h3 id={`${uid}-a`} className="fo-dlg-subhead"><Avatar player={forMe ? from : target} size={20} />{forMe ? 'You get' : fromMe ? `${target.name} gives` : `${target.name} gives`}</h3>
            <AssetList game={game} theme={theme} side={forMe ? viewing.give : viewing.get} />
          </section>
          <div className="fo-trade-swap" aria-hidden="true"><Icon name="trade" size={18} /></div>
          <section className="fo-trade-col" aria-labelledby={`${uid}-b`}>
            <h3 id={`${uid}-b`} className="fo-dlg-subhead"><Avatar player={forMe ? me : from} size={20} />{forMe ? 'You give' : fromMe ? 'You give' : `${from.name} gives`}</h3>
            <AssetList game={game} theme={theme} side={forMe ? viewing.get : viewing.give} />
          </section>
        </div>
        {(forMe || fromMe) && (
          <dl className="fo-dlg-ledger">
            <dt>Cash change for you</dt>
            <dd className={`fo-num ${cashDelta < 0 ? 'fo-neg' : cashDelta > 0 ? 'fo-pos' : ''}`}>{cashDelta > 0 ? '+' : ''}{m(cashDelta)}</dd>
            {myInterest > 0 && (<><dt>10% interest on mortgaged property you receive</dt><dd className="fo-num fo-neg">-{m(myInterest)}</dd></>)}
          </dl>
        )}
        {forMe && confirmAccept && <p className="fo-dlg-note" role="status">Check once more: you give {describe(theme, viewing.get)} and get {describe(theme, viewing.give)}.</p>}
        {fromMe && <p className="fo-dlg-note">{target.name} can accept, decline or send a counter offer. You can have one open offer at a time.</p>}
        <ErrorNote message={error} />
      </Dialog>
    );
  }

  // ---------- your open offer blocks a new one ----------
  if (outgoing && counterOf == null) {
    return (
      <TradeDialog game={game} theme={theme} you={you} offerId={outgoing.id} onAct={onAct} error={error} onClose={onClose} key={`out-${outgoing.id}`} />
    );
  }

  // ---------- compose ----------
  const empty = sideIsEmpty(giveClean) && sideIsEmpty(getClean);
  const overMine = giveClean.cash > (me ? me.cash : 0);
  const overTheirs = other ? getClean.cash > other.cash : false;
  const auction = game.phase === 'auction';
  const blocked = !other || empty || overMine || overTheirs || auction || !me || me.bankrupt;
  const listValue = (side) => side.props.reduce((n, i) => n + theme.squares[i].price, 0) + side.cash;
  const interest = interestOn(game, theme, getClean.props);
  const why = !other ? 'Nobody else is left to trade with.' : auction ? 'Wait for the auction to finish.' : empty ? 'Add something to either side.' : overMine ? `You have only ${m(me.cash)}.` : overTheirs ? `${other.name} has only ${m(other.cash)}.` : '';

  const send = () => {
    if (blocked) return;
    const action = { type: 'proposeTrade', to: other.id, give: giveClean, get: getClean };
    if (counterOf != null && game.trades.some((t) => t.id === counterOf)) onAct({ type: 'declineTrade', id: counterOf });
    onAct(action);
    setCounterOf(null);
  };

  const footer = (
    <div className="fo-dlg-actions">
      <button type="button" className="fo-btn fo-btn-ghost" onClick={onClose}>Cancel</button>
      <button type="button" className="fo-btn fo-btn-primary fo-btn-grow" disabled={blocked} aria-describedby={`${uid}-why`} onClick={send}>
        <Icon name="trade" size={18} />{counterOf != null ? 'Send counter offer' : 'Send offer'}
      </button>
    </div>
  );

  return (
    <Dialog title={counterOf != null ? `Counter ${nameOf(game, to)}'s offer` : 'Propose a trade'} eyebrow="Trade" icon="trade" onClose={onClose} footer={footer} size="lg">
      {incoming.length > 0 && counterOf == null && (
        <div className="fo-trade-inbox" role="region" aria-label="Offers for you">
          {incoming.map((t) => (
            <button key={t.id} type="button" className="fo-trade-inbox-item" onClick={() => { setViewId(t.id); setConfirmAccept(false); }}>
              <Avatar player={playerOf(game, t.from)} size={22} />
              <span className="fo-truncate">{nameOf(game, t.from)} sent you an offer</span>
              <span className="fo-trade-inbox-cta">View <Icon name="arrowRight" size={14} /></span>
            </button>
          ))}
        </div>
      )}
      {counterOf == null && (
        <div className="fo-trade-players" role="radiogroup" aria-label="Trade with">
          {others.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={p.id === to} className="fo-trade-player" onClick={() => pickPlayer(p.id)}>
              <Avatar player={p} size={26} />
              <span className="fo-trade-player-name fo-truncate">{p.name}</span>
              <span className="fo-trade-player-cash fo-num">{m(p.cash)}</span>
            </button>
          ))}
        </div>
      )}
      {other && me ? (
        <div className="fo-trade-cols fo-trade-cols-edit">
          <SidePicker game={game} theme={theme} owner={me} side={give} onChange={setGive} label="You give" cashInputId={`${uid}-gc`} />
          <SidePicker game={game} theme={theme} owner={other} side={get} onChange={setGet} label={`${other.name} gives`} cashInputId={`${uid}-tc`} />
        </div>
      ) : <p className="fo-dlg-note">Nobody else is left to trade with.</p>}
      {other && !empty && (
        <dl className="fo-dlg-ledger">
          <dt>You give (list value)</dt><dd className="fo-num">{m(listValue(giveClean))}</dd>
          <dt>You get (list value)</dt><dd className="fo-num">{m(listValue(getClean))}</dd>
          {interest > 0 && (<><dt>10% interest you pay on mortgaged property received</dt><dd className="fo-num fo-neg">-{m(interest)}</dd></>)}
        </dl>
      )}
      <p id={`${uid}-why`} className="fo-dlg-hint" aria-live="polite">{why}</p>
      <ErrorNote message={error} />
    </Dialog>
  );
}
