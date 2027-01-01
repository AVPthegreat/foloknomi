// The board centre: whose turn it is, the dice, and below them one of: what just happened (a "beat", with the character it
// happened to), a ticket for sale (name, Buy, Auction; its rents one tap away) (the only place they are), the live auction, or where
// the mover stands.
import { buildPillText } from './buildNote.js';
import { testNote } from './TestMode.jsx';
import { useState } from 'react';
import Dice from '../ui/Dice.jsx';
import Buddy from '../ui/Buddy.jsx';
import { act, toast } from '../net.js';
import { Icon, iconForType } from '../ui/icons.jsx';
import BrandLogo from '../logos/BrandLogo.jsx';
import { BRANDS } from '../logos/brands.js';
import { THEME, SQUARES, money, JAIL_NAME } from '../theme.js';
import { useNow, isOrderLine, TurnOrder } from '../bits.jsx';
import { squareSummary, playerById, actionModel, SHORTCUTS } from './logic.js';
import { W } from '../words.js';
import { handoverSummary, cciSummary } from './FairPlay.jsx';

const bandOf = (i) => { const sq = THEME.squares[i]; return SQUARES[i]?.band || (sq && sq.group ? THEME.groups[sq.group].color : null); };

// The company's mark, or the square's own icon.
function Mark({ i, className = 'landed-mark', always = false }) {
  const sq = SQUARES[i];
  if (!always && sq?.brand && BRANDS[sq.brand]?.text === sq.name) return null; // the mark is just the name again
  if (sq?.brand) return <BrandLogo brand={sq.brand.startsWith('name:') ? null : sq.brand} name={THEME.squares[i].name} className={className} />;
  return iconForType(sq?.type) ? <Icon name={iconForType(sq.type)} className={className} size={24} /> : null;
}

export default function Centre({ g, view, room, you, roll, dieSize, shownPos, skew, beat, moods, playing, big, paused, onOpen, onDetail, onHandover, buildNote }) {
  const over = g.phase === 'over' && !playing;
  const cur = view.players[view.turn] || view.players[0];
  const pos = shownPos[cur.id] ?? cur.pos;
  const debtor = !playing && g.debts[0] ? playerById(g, g.debts[0].from) : null;
  const mine = cur.id === you;
  const auction = g.phase === 'auction' && !playing ? g.auction : null;
  let line;
  if (over) line = 'Game over';
  else if (debtor) line = debtor.id === you ? 'You must raise money' : `${debtor.name} is raising money`;
  else if (auction) line = 'Auction';
  else line = mine ? 'Your turn' : `${cur.name}'s turn`;
  const now = useNow(!!room.auctionDeadline && !!auction, 250);
  const left = room.auctionDeadline ? Math.max(0, Math.ceil((room.auctionDeadline - skew - now) / 1000)) : null;

  // Your roll: the dice themselves are the button (once per snapshot, so a double tap cannot roll twice).
  const canRoll = g.players[g.turn].id === you && g.phase === 'roll' && !g.debts[0] && !paused && !playing;
  const [rolledAt, setRolledAt] = useState(null);
  const ready = canRoll && rolledAt !== g.seq;
  const sale = !beat && !playing && !debtor && g.phase === 'buy' && g.pendingBuy != null ? g.pendingBuy : null;
  const deciding = sale != null && g.players[g.turn].id === you && !paused;

  // First round: before each player's roll, the order decided by the opening roll ("Turn order by roll: ...").
  const alive = g.players.filter((p) => !p.bankrupt).length;
  const orderLine = !over && !beat && !playing && !debtor && g.phase === 'roll' && (g.turnNo || 0) < alive ? g.log.find(isOrderLine) : null;

  let body = null;
  if (beat?.buy) body = <BuyMoment beat={beat} you={you} g={g} mood={moods[beat.pid]} />;
  else if (orderLine) {
    body = (
      <div className="landed order-banner" key={`order-${orderLine.seq}`}>
        <p className="landed-eyebrow">Turn order by roll</p>
        <TurnOrder text={orderLine.text} players={g.players} current={cur.name} />
      </div>
    );
  }
  else if (beat) {
    const p = playerById(g, beat.pid);
    body = (
      <div className="landed headline beat" data-band="true" style={{ '--band': beat.band || p?.color || 'var(--fo-line-strong)' }} key={beat.id} aria-live="polite">
        {p ? <Buddy id={p.avatar} color={p.color} mood={beat.mood} size={big ? 104 : 58} /> : null}
        <div className="beat-text">
          <p className="landed-eyebrow">{beat.icon ? <Icon name={beat.icon} size={16} /> : null}{beat.eyebrow}</p>
          <p className="landed-name">{beat.main}</p>
          {beat.sub ? <p className="landed-sub">{beat.sub}</p> : null}
        </div>
      </div>
    );
  } else if (deciding) {
    body = <Sale g={g} room={room} you={you} i={sale} onOpen={onOpen} onDetail={onDetail} />;
  } else if (auction) {
    const leader = auction.bidder ? playerById(g, auction.bidder) : null;
    body = (
      <div className="landed" data-band="true" style={{ '--band': bandOf(auction.square) || 'transparent' }} key={`auc-${auction.square}`}>
        <p className="landed-eyebrow">Up for auction{left != null ? ` · ${left}s` : ''}</p>
        <p className="landed-name landed-with-mark"><Mark i={auction.square} />{THEME.squares[auction.square].name}</p>
        <p className="landed-sub">{leader ? <>Top bid <b className="fo-num">{money(auction.high)}</b> · {leader.id === you ? 'you' : leader.name}</> : <>No bids yet · list {money(THEME.squares[auction.square].price)}</>}</p>
      </div>
    );
  } else if (!over && !playing) {
    body = (
      <div className="landed" data-band={bandOf(pos) ? 'true' : undefined} style={{ '--band': bandOf(pos) || 'transparent' }} key={`${cur.id}-${pos}`} aria-live="polite">
        <p className="landed-eyebrow">{sale != null ? `${cur.name} is deciding` : mine ? 'You are on' : `${cur.name} is on`}</p>
        <p className="landed-name landed-with-mark"><Mark i={pos} />{THEME.squares[pos].name}</p>
        <p className="landed-sub">{cur.inJail && pos === 10
          ? mine ? `Locked in, try ${Math.min(3, cur.jailTries + 1)} of 3. Roll a double, or pay ${money(THEME.jailFine)} first.` : `Locked in ${JAIL_NAME}, try ${Math.min(3, cur.jailTries + 1)} of 3`
          : squareSummary(g, pos, you)}</p>
      </div>
    );
  }
  const who = debtor || cur;
  // v0.4.2: the market mood of this round, and the Pivot / Funding Round row that applied this turn
  const mood = !over && g.mood && g.settings?.marketMood !== false ? g.mood : null;
  const lastTurnSeq = [...g.log].reverse().find((l) => l.kind === 'turn')?.seq || 0;
  const tr = !over && !playing && g.tableRoll && g.tableRoll.seq > lastTurnSeq ? g.tableRoll : null;
  const trWho = tr ? playerById(g, tr.pid) : null;
  const cci = cciSummary(g, you); // v0.4.3 fair play notes
  const hoLine = handoverSummary(g, you);
  const testLine = testNote(g); // v0.4.4: every host-picked roll is shown to everyone
  return (
    <div className="centre" data-deciding={deciding ? 'true' : undefined}>
      {mood ? (
        <div className="mood-banner" data-mood={mood.kind} role="status">
          <span className="mood-kicker">Market mood · round {mood.round}</span>
          <b className="mood-title">{mood.title}</b>
          <span className="mood-text">{mood.text}</span>
        </div>
      ) : null}
      <div className="centre-top">
        <p className="centre-turn" style={{ '--pc': who.color }}>
          <span>{line}</span>
        </p>
        {deciding ? null : (
          <div className="dice-spot" data-ready={ready ? 'true' : undefined}>
            <Dice values={roll.values} rollId={roll.id} size={dieSize} label="Last roll" showTotal={!ready && (roll.id > 0 || !!g.dice)} />
            {ready ? (
              <button type="button" className="dice-btn" onClick={() => { if (act({ type: 'roll' })) setRolledAt(g.seq); }}>
                <span>{cur.inJail ? 'Tap to try for a double' : g.rollAgain ? 'Double! Tap to roll again' : 'Tap the dice to roll'}</span>
              </button>
            ) : null}
          </div>
        )}
      </div>
      {testLine && !deciding ? <p className="fair-note" data-kind="test" aria-live="polite"><b>Test mode:</b> {testLine}</p> : null}
      {body}
      {tr && !beat && !deciding ? (
        <p className="table-roll" aria-live="polite">
          <span className="table-roll-num" aria-label={`roll ${tr.total}`}>{tr.total}</span>
          <span><b>{THEME.decks[tr.deck]?.name} row {tr.total}</b>{tr.dice ? ` (fresh roll ${tr.dice[0]}+${tr.dice[1]})` : ''} · {trWho?.id === you ? 'you' : trWho?.name}: <b>{tr.title}</b>. {tr.text}</span>
        </p>
      ) : null}
      {!playing && !deciding && !beat && cci ? (
        <p className="fair-note" data-kind="cci" aria-live="polite"><b>{cci.title}:</b> {cci.text}</p>
      ) : null}
      {!playing && !deciding && !beat && hoLine ? (
        <p className="fair-note" data-kind="handover" aria-live="polite">
          {hoLine}
          {g.handover.to === you && (g.handover.mortgaged || []).length && onHandover ? <> <button type="button" className="link-btn" onClick={onHandover}>Lift mortgages</button></> : null}
        </p>
      ) : null}
      {buildNote && !deciding ? <BuildPill note={buildNote} g={g} you={you} /> : null}
      {!over && !deciding && !beat && (g.bank.houses <= 4 || g.bank.hotels <= 1) ? (
        <p className="bank-stock" data-low="true">Bank is low: <b className="fo-num">{g.bank.houses}</b> {g.bank.houses === 1 ? W.office : W.offices}, <b className="fo-num">{g.bank.hotels}</b> {g.bank.hotels === 1 ? W.hq : W.hqs} left</p>
      ) : null}
    </div>
  );
}

// Buy it or auction it: the actions come from the same model as the panel's (and share its B and A keys).
function Sale({ g, room, you, i, onOpen, onDetail }) {
  const model = actionModel(g, room, you);
  const [sent, setSent] = useState(null);
  const busy = sent === g.seq;
  const run = (a) => {
    if (a.disabled) { toast(a.reason, 'info'); return; }
    if (a.open) onOpen(a.open); else if (!busy && act(a.action)) setSent(g.seq);
  };
  const short = model.main.find((a) => a.key === 'buy' && a.disabled);
  return (
    <section className="sale" style={{ '--band': bandOf(i) || 'transparent' }} aria-label={`${THEME.squares[i].name} is for sale`}>
      <p className="landed-name landed-with-mark"><Mark i={i} />{THEME.squares[i].name}</p>
      <p className="sale-note">{short ? short.reason : model.note}</p>
      <div className="sale-btns">
        {model.main.map((a) => (
          <button key={a.key} type="button" className={a.key === 'buy' ? 'btn btn-primary sale-buy' : 'btn'} aria-disabled={a.disabled || busy ? 'true' : undefined}
            aria-keyshortcuts={SHORTCUTS[a.key]?.toUpperCase()} onClick={() => run(a)}>
            {a.label}
          </button>
        ))}
      </div>
      <button type="button" className="link-btn sale-more" onClick={() => onDetail(i)}>See rents</button>
    </section>
  );
}

// Someone bought (or won) a ticket: its mark big in an owner-colour ring, the happy buyer, and one line.
function BuyMoment({ beat, you, g, mood }) {
  const owner = playerById(g, beat.pid);
  return (
    <div className="buy-moment" key={beat.id} style={{ '--own': owner?.color || 'var(--f-accent)' }} aria-live="polite">
      <span className="buy-moment-pair">
        <span className="buy-moment-mark"><Mark i={beat.square} className="buy-moment-icon" always /></span>
        {owner ? <Buddy id={owner.avatar} color={owner.color} mood={mood || 'happy'} size={86} /> : null}
      </span>
      <p className="buy-moment-line"><span className="who">{owner?.id === you ? 'You' : owner?.name}</span> {beat.verb} {THEME.squares[beat.square].name}</p>
      <p className="buy-moment-sub">{beat.verb === 'won' ? 'at auction for ' : 'for '}<b className="fo-num">{money(beat.amount)}</b></p>
    </div>
  );
}

function BuildPill({ note, g, you }) {
  const p = g.players.find((x) => x.id === note.pid);
  return (
    <p className="build-pill" role="status" aria-live="polite" key={note.id}>
      <span className="fo-dot" style={{ background: p?.color }} aria-hidden="true" />{buildPillText(note, g, you)}
    </p>
  );
}
