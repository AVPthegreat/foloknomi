// The game screen. Laptop ("desk"): the board in the middle, players + all events on the left, your cash, room,
// actions and your own money log on the right. Phone: the board on top and a sheet with tabs (Actions, Players,
// All events, My money, Chat). The board centre shows whose turn it is, the dice, where the mover landed, and big
// headlines for a moment when anyone buys, wins an auction, pays rent or tax, or draws a card.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Board from './ui/Board.jsx';
import Dice from './ui/Dice.jsx';
import CardReveal from './ui/CardReveal.jsx';
import PlayerPanel, { Cash } from './ui/PlayerPanel.jsx';
import { Icon } from './ui/icons.jsx';
import { prefersReducedMotion } from './ui/boardGeometry.js';
import { act, send, leaveRoom, toast, recentError } from './net.js';
import {
  THEME, SQUARES, TYPE_LABELS, JAIL_NAME, money, squareSummary, cardParts, netWorth, rentFor,
  buildProblem, sellProblem, mortgageProblem, unmortgageProblem, mortgageValue, unmortgageCost,
} from './theme.js';
import { Avatar, ChatBox, EventLog, Modal, useNow } from './bits.jsx';
import { describeSide } from './offers.js';
import {
  TradeDialog, BuildDialog, MortgageDialog, DebtDialog, AuctionDialog, WinnerScreen,
} from './dialogs/index.js';

// A short buzz on phones, only after the player has touched the page (browsers block it before).
function buzz(pattern) {
  try { if (navigator.vibrate && navigator.userActivation?.hasBeenActive) navigator.vibrate(pattern); } catch { /* ignore */ }
}

function useMedia(q) {
  const [m, setM] = useState(() => typeof matchMedia === 'function' && matchMedia(q).matches);
  useEffect(() => {
    const mq = matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [q]);
  return m;
}

export default function Game({ room, you, net }) {
  const g = room.game;
  const me = g.players.find((p) => p.id === you) || null;
  const cur = g.players[g.turn];
  const over = g.phase === 'over';
  const wide = useMedia('(min-width: 900px)');
  const desk = useMedia('(min-width: 1100px) and (min-height: 620px)');
  const sideRef = useRef(null);
  const [selected, setSelected] = useState(null);
  const [dialog, setDialog] = useState(null); // 'build' | 'mortgage' | 'trade' | { trade: offerId } | 'menu'
  const [hidden, setHidden] = useState({}); // auto dialogs the player closed: { debt: key, auction: key, winner: true }
  const [tabPick, setTab] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const [roll, setRoll] = useState({ id: 0, values: g.dice || [3, 4] });
  const [card, setCard] = useState(null);
  const [shownPos, setShownPos] = useState(() => Object.fromEntries(g.players.map((p) => [p.id, p.pos])));
  const tab = tabPick || 'actions';
  const [deskTab, setDeskTab] = useState('log');
  const logVisible = deskTab === 'log' && (desk || tab === 'log');
  const [heads, setHeads] = useState([]); // queued centre headlines
  const [head, setHead] = useState(null); // the one on show
  const lastHeadSeq = useRef(g.log.length ? g.log[g.log.length - 1].seq : 0);
  const holdUntil = useRef(0);
  const lastFx = useRef(0);
  const seenLog = useRef(g.log.length ? g.log[g.log.length - 1].seq : 0);
  const [unreadLog, setUnreadLog] = useState(0);

  // Read new animation hints (fx) once per snapshot. The timers outlive later snapshots (a computer player often
  // acts again before a card is shown), so they are only cleared when the game screen goes away.
  const fxTimers = useRef([]);
  useEffect(() => () => { fxTimers.current.forEach(clearTimeout); fxTimers.current = []; }, []);
  useEffect(() => {
    const fresh = (room.fx || []).filter((f) => f.seq > lastFx.current);
    if (!fresh.length) return;
    lastFx.current = fresh[fresh.length - 1].seq;
    const later = (fn, ms = 0) => {
      const id = setTimeout(() => { fxTimers.current = fxTimers.current.filter((x) => x !== id); fn(); }, ms);
      fxTimers.current.push(id);
    };
    const dice = [...fresh].reverse().find((f) => f.kind === 'dice');
    if (dice) {
      later(() => setRoll({ id: dice.seq, values: dice.dice }));
      if (!prefersReducedMotion()) holdUntil.current = Date.now() + 700;
    }
    const c = [...fresh].reverse().find((f) => f.kind === 'card');
    const settle = Math.max(0, holdUntil.current - Date.now()) + (dice ? 650 : 0);
    const news = [];
    if (c) {
      const parts = cardParts(c.deck, c.card, c.text);
      const drawer = g.players.find((p) => p.id === c.pid);
      // Your own card opens big over the board; somebody else's shows as a centre headline.
      if (c.pid === you) later(() => setCard({ key: c.seq, deck: c.deck, mine: true, who: drawer?.name, ...parts }), settle);
      else news.push({ id: `c${c.seq}`, kind: 'card', eyebrow: `${THEME.decks[c.deck]?.name || 'Card'} · ${drawer?.name || 'someone'}`, main: parts.title, sub: parts.text, color: drawer?.color, ms: 3600 });
    }
    for (const l of g.log) {
      if (l.seq <= lastHeadSeq.current) continue;
      const h = headlineFor(l, g);
      if (h) news.push(h);
    }
    if (g.log.length) lastHeadSeq.current = Math.max(lastHeadSeq.current, g.log[g.log.length - 1].seq);
    if (news.length) {
      const at = Date.now() + settle;
      setHeads((q) => [...q, ...news.map((n) => ({ ...n, at }))].slice(-3));
    }
    if (fresh.some((f) => f.kind === 'move' && f.pid === you)) buzz(12);
  }, [room, g.players, you]);

  // Token positions follow the state, but wait for the dice to land first.
  useEffect(() => {
    const t = setTimeout(() => setShownPos(Object.fromEntries(g.players.map((p) => [p.id, p.pos]))), Math.max(0, holdUntil.current - Date.now()));
    return () => clearTimeout(t);
  }, [g.seq, g.players]);

  // Headlines: one at a time, each for about 2 seconds (cards a little longer), after the dice and the move.
  useEffect(() => {
    if (!heads.length) return undefined;
    const h = heads[0];
    const wait = Math.max(0, h.at - Date.now());
    const t1 = setTimeout(() => setHead(h), wait);
    const t2 = setTimeout(() => { setHead(null); setHeads((q) => q.slice(1)); }, wait + (h.ms || 2200));
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [heads]);

  // Card auto-closes after a while so nobody has to tap it away.
  useEffect(() => {
    if (!card) return undefined;
    const t = setTimeout(() => setCard(null), card.mine ? 9000 : 6500);
    return () => clearTimeout(t);
  }, [card]);

  // Unread events badge on the Log tab.
  const lastLogSeq = g.log.length ? g.log[g.log.length - 1].seq : 0;
  useEffect(() => {
    if (logVisible) { seenLog.current = lastLogSeq; const t = setTimeout(() => setUnreadLog(0), 0); return () => clearTimeout(t); }
    const n = g.log.filter((l) => l.seq > seenLog.current).length;
    const t = setTimeout(() => setUnreadLog(n), 0);
    return () => clearTimeout(t);
  }, [lastLogSeq, logVisible, g.log]);

  // Tab title + a buzz when it becomes your turn.
  const myTurn = !!me && !me.bankrupt && !over && cur.id === me.id && !g.debts.length && g.phase !== 'auction';
  const mustAct = !!me && !over && ((g.debts[0] && g.debts[0].from === you) || (g.phase === 'auction' && g.auction?.active.includes(you)) || myTurn);
  useEffect(() => {
    document.title = over ? 'Game over · Folonomy' : mustAct ? 'Your move · Folonomy' : `${cur.name}'s turn · Folonomy`;
    if (mustAct) buzz([30, 40, 30]);
  }, [mustAct, over, cur.name]);

  // When it becomes your move, bring the actions into view (the sheet may be on another tab or scrolled down).
  useEffect(() => {
    if (!mustAct) return undefined;
    const t = setTimeout(() => setTab((k) => (k && k !== 'actions' ? 'actions' : k)), 0);
    if (sideRef.current) sideRef.current.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    return () => clearTimeout(t);
  }, [mustAct]);

  const owners = useMemo(() => {
    const o = {};
    for (const [i, pr] of Object.entries(g.props)) {
      if (pr.owner) { const p = g.players.find((x) => x.id === pr.owner); if (p) o[i] = { color: p.color, name: p.name }; }
    }
    return o;
  }, [g.props, g.players]);
  const buildings = useMemo(() => Object.fromEntries(Object.entries(g.props).filter(([, pr]) => pr.houses).map(([i, pr]) => [i, pr.houses])), [g.props]);
  const mortgaged = useMemo(() => Object.entries(g.props).filter(([, pr]) => pr.mortgaged).map(([i]) => Number(i)), [g.props]);
  const tokens = useMemo(() => g.players.filter((p) => !p.bankrupt).map((p) => ({ id: p.id, name: p.name, color: p.color, position: shownPos[p.id] ?? p.pos })), [g.players, shownPos]);
  const online = useMemo(() => Object.fromEntries(room.members.map((m) => [m.id, m])), [room.members]);
  const panelPlayers = useMemo(() => g.players.map((p) => ({
    id: p.id, name: p.name, color: p.color, cash: p.cash, bankrupt: p.bankrupt, inJail: p.inJail, isYou: p.id === you,
    offline: online[p.id] ? !online[p.id].online : false,
    properties: Object.entries(g.props).filter(([, pr]) => pr.owner === p.id).map(([i]) => Number(i)),
    meta: online[p.id]?.bot ? `Computer · worth ${money(netWorth(g, THEME, p.id))}` : `Worth ${money(netWorth(g, THEME, p.id))}${p.cards.length ? ` · ${p.cards.length} get-out card${p.cards.length > 1 ? 's' : ''}` : ''}`,
  })), [g, you, online]);

  const openSquare = useCallback((i) => setSelected((s) => (s === i ? null : i)), []);
  const onPropertyChip = useCallback((i) => { setSelected(i); setExpanded(false); }, []);

  const dieSize = wide ? 54 : 34;
  const centre = (
    <Centre g={g} room={room} you={you} me={me} cur={cur} roll={roll} dieSize={dieSize} shownPos={shownPos} skew={net.clockSkew} head={head} />
  );
  let overlay = null;
  if (over) overlay = hidden.winner ? <Winner g={g} room={room} you={you} onResults={() => setHidden((h) => ({ ...h, winner: false }))} /> : null;
  else if (card) {
    overlay = (
      <CardReveal open deck={THEME.decks[card.deck]?.name || 'Card'} byline={card.mine ? 'you drew this' : card.who ? `${card.who} drew this` : null}
        title={card.title} text={card.text} cardKey={card.key} autoFocus={card.mine}
        accent={card.deck === 'pivot' ? '#ffb86b' : '#7cc8ff'} onDismiss={() => setCard(null)} dismissLabel="Got it" />
    );
  }

  // Dialogs the game itself calls for: your debt, a live auction, the winner. Each can be closed to look at the board.
  const debtKey = g.debts[0] && g.debts[0].from === you ? `${g.debts[0].from}:${g.debts[0].amount}:${g.debts.length}` : null;
  const auctionOpenKey = g.phase === 'auction' && g.auction ? String(g.auction.square) : null;
  const showDebt = !!debtKey && hidden.debt !== debtKey && !dialog;
  const showAuction = !!auctionOpenKey && g.auction.active.includes(you) && hidden.auction !== auctionOpenKey && !dialog && !showDebt;
  const showWinner = over && !hidden.winner;
  const err = recentError();

  const detailExtra = useCallback((i) => <SquareActions g={g} i={i} you={you} me={me} />, [g, you, me]);

  const header = <TurnHeader g={g} room={room} you={you} me={me} cur={cur} skew={net.clockSkew} onMenu={() => setDialog('menu')} />;
  const actions = (
    <>
      <Offers g={g} you={you} me={me} onOpen={(id) => setDialog({ trade: id })} />
      <ActionPanel g={g} room={room} you={you} me={me} cur={cur} skew={net.clockSkew}
        onBuild={() => setDialog('build')} onMortgage={() => setDialog('mortgage')} onTrade={() => setDialog('trade')}
        onDebt={() => { setHidden((h) => ({ ...h, debt: null })); setDialog(null); }}
        onAuction={() => { setHidden((h) => ({ ...h, auction: null })); setDialog(null); }} />
    </>
  );
  const players = (
    <PlayerPanel players={panelPlayers} squares={SQUARES} currentPlayerId={over ? null : cur.id} mortgaged={mortgaged} buildings={buildings}
      onPropertyClick={onPropertyChip} formatMoney={money} title="Players" className="side-players" />
  );
  const logBadge = unreadLog > 0 ? <span className="badge" aria-label={`${unreadLog} new`}>{unreadLog > 9 ? '9+' : unreadLog}</span> : null;

  const board = (
    <main className="game-board" aria-label="Board">
      <Board squares={SQUARES} owners={owners} buildings={buildings} mortgaged={mortgaged} tokens={tokens}
        currentPlayerId={over ? null : cur.id} detailSquare={selected} onDetailClose={() => setSelected(null)} onSquareClick={openSquare}
        overlay={overlay} formatMoney={money} typeLabels={TYPE_LABELS} renderDetailExtra={detailExtra} hopMs={wide ? 130 : 115}
        label="Folonomy board. Tap a square for details.">
        {centre}
      </Board>
    </main>
  );

  let body;
  if (desk) {
    body = (
      <>
        <aside className="desk-col desk-left" aria-label="Players and all events">
          <section className="desk-card desk-players">{players}</section>
          <section className="desk-card desk-events" aria-label="All events">
            <Tabs label="All events and chat" value={deskTab} onChange={setDeskTab}
              items={[['log', 'All events', logBadge], ['chat', 'Chat', null]]} idPrefix="d" />
            <div className="desk-scroll" role="tabpanel" id={`d-pane-${deskTab}`} aria-labelledby={`d-tab-${deskTab}`}>
              {deskTab === 'log' ? <EventLog game={g} /> : <ChatBox room={room} compact />}
            </div>
          </section>
        </aside>
        {board}
        <aside className="desk-col desk-right" aria-label="You, your actions and your money">
          {header}
          <section className="desk-card desk-actions" ref={sideRef}>{actions}</section>
          <section className="desk-card desk-money" aria-labelledby="money-title">
            <h2 id="money-title" className="desk-title">My money</h2>
            <div className="desk-scroll"><MoneyLog g={g} me={me} /></div>
          </section>
        </aside>
      </>
    );
  } else {
    const items = [
      ['actions', 'Actions', mustAct && tab !== 'actions' ? <span className="dot" role="img" aria-label="your move" /> : null],
      ['players', 'Players', null],
      ['log', 'All events', logBadge],
      ['money', 'My money', null],
    ];
    body = (
      <>
        {board}
        <aside className="game-side" data-expanded={expanded ? 'true' : undefined} aria-label="Your turn and the players">
          {!wide && (
            <button type="button" className="sheet-handle" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
              <span className="sheet-grip" aria-hidden="true" />
              <span className="fo-sr">{expanded ? 'Show the board' : 'Expand this panel'}</span>
            </button>
          )}
          <div className="side-scroll" ref={sideRef}>
            {header}
            <Tabs label="Game panels" value={tab} onChange={setTab} items={items} idPrefix="m" />
            <div className="pane" role="tabpanel" id={`m-pane-${tab}`} aria-labelledby={`m-tab-${tab}`}>
              {tab === 'actions' && actions}
              {tab === 'players' && players}
              {tab === 'log' && (
                <>
                  <Tabs label="Events or chat" value={deskTab} onChange={setDeskTab} items={[['log', 'Events', null], ['chat', 'Chat', null]]} idPrefix="s" sub />
                  <div role="tabpanel" id={`s-pane-${deskTab}`} aria-labelledby={`s-tab-${deskTab}`}>
                    {deskTab === 'log' ? <EventLog game={g} /> : <ChatBox room={room} compact />}
                  </div>
                </>
              )}
              {tab === 'money' && <MoneyLog g={g} me={me} />}
            </div>
          </div>
        </aside>
      </>
    );
  }

  return (
    <div className="game" data-wide={wide ? 'true' : undefined} data-layout={desk ? 'desk' : wide ? 'side' : 'phone'}>
      {body}

      {dialog === 'build' && <BuildDialog game={g} theme={THEME} you={you} onAct={act} error={err} onClose={() => setDialog(null)} />}
      {dialog === 'mortgage' && <MortgageDialog game={g} theme={THEME} you={you} onAct={act} error={err} onClose={() => setDialog(null)} />}
      {(dialog === 'trade' || (dialog && dialog.trade)) && (
        <TradeDialog game={g} theme={THEME} you={you} offerId={dialog.trade || null} onAct={act} error={err} onClose={() => setDialog(null)} />
      )}
      {showDebt && (
        <DebtDialog game={g} theme={THEME} you={you} onAct={act} error={err} onTrade={() => setDialog('trade')}
          onClose={() => setHidden((h) => ({ ...h, debt: debtKey }))} />
      )}
      {showAuction && me && !me.bankrupt && (
        <AuctionDialog game={g} theme={THEME} you={you} auctionDeadline={room.auctionDeadline} serverNow={room.serverNow} onAct={act} error={err}
          onClose={() => setHidden((h) => ({ ...h, auction: auctionOpenKey }))} />
      )}
      {showWinner && (
        <WinnerScreen game={g} theme={THEME} you={you} isHost={room.hostId === you} onPlayAgain={room.hostId === you ? () => send({ t: 'rematch' }) : undefined}
          onLeave={leaveRoom} onClose={() => setHidden((h) => ({ ...h, winner: true }))} />
      )}
      <MenuDialog open={dialog === 'menu'} onClose={() => setDialog(null)} room={room} you={you} />
    </div>
  );
}

// Tabs with arrow-key movement (the WAI-ARIA tabs pattern). items: [key, label, badge?, spokenLabel?]
function Tabs({ label, value, onChange, items, idPrefix, sub }) {
  const move = (e) => {
    const i = items.findIndex(([k]) => k === value);
    let j = null;
    if (e.key === 'ArrowRight') j = (i + 1) % items.length;
    else if (e.key === 'ArrowLeft') j = (i - 1 + items.length) % items.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = items.length - 1;
    if (j == null) return;
    e.preventDefault();
    onChange(items[j][0]);
    document.getElementById(`${idPrefix}-tab-${items[j][0]}`)?.focus();
  };
  return (
    <div className={sub ? 'tabs sub' : 'tabs'} role="tablist" aria-label={label} onKeyDown={move}>
      {items.map(([k, text, badge, spoken]) => (
        <button key={k} type="button" role="tab" id={`${idPrefix}-tab-${k}`} aria-controls={`${idPrefix}-pane-${k}`} aria-selected={value === k}
          tabIndex={value === k ? 0 : -1} className="tab" data-icon={spoken ? 'true' : undefined} aria-label={spoken} onClick={() => onChange(k)}>
          {text}{badge}
        </button>
      ))}
    </div>
  );
}

// ---------------- headlines and the money log (read from the engine's log lines) ----------------
const esc = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const amountIn = (text) => {
  const m = new RegExp(`${esc(THEME.currency)}\\s?(\\d[\\d,]*)`).exec(text);
  return m ? Number(m[1].replace(/,/g, '')) : null;
};
const byName = (g, name) => g.players.find((p) => p.name === name);

function headlineFor(l, g) {
  const c = esc(THEME.currency);
  const amt = `(${c}\\s?[\\d,]+)`;
  let m;
  if ((m = new RegExp(`^(.+?) buys (.+) for ${amt}\\.$`).exec(l.text))) {
    return { id: `l${l.seq}`, kind: 'buy', eyebrow: 'Bought', main: `${m[1]} bought ${m[2]}`, sub: `for ${m[3]}`, color: byName(g, m[1])?.color };
  }
  if ((m = new RegExp(`^(.+?) wins (.+) at auction for ${amt}\\.$`).exec(l.text))) {
    return { id: `l${l.seq}`, kind: 'buy', eyebrow: 'Won at auction', main: `${m[1]} won ${m[2]}`, sub: `for ${m[3]}`, color: byName(g, m[1])?.color };
  }
  if ((m = new RegExp(`^(.+?) pays ${amt} rent to (.+?) for (.+)\\.$`).exec(l.text))) {
    return { id: `l${l.seq}`, kind: 'rent', eyebrow: `Rent · ${m[4]}`, main: `${m[1]} paid ${m[3]} ${m[2]}`, sub: null, color: byName(g, m[3])?.color };
  }
  if ((m = new RegExp(`^(.+?) pays ${amt} for (.+)\\.$`).exec(l.text)) && byName(g, m[1])) {
    return { id: `l${l.seq}`, kind: 'tax', eyebrow: m[3], main: `${m[1]} paid ${m[2]}`, sub: null, color: byName(g, m[1])?.color };
  }
  return null;
}

// Only the lines that moved your own money: salary, buys, rent paid or received, tax, fines, sales, mortgages, cards.
function myMoney(g, me) {
  if (!me) return [];
  const n = esc(me.name);
  const out = new RegExp(`(^|\\. )${n} (pays|buys|wins) `);
  const inn = new RegExp(`(^|\\. )${n} (passes|collects|sells|mortgages|receives|gets) `);
  const toMe = new RegExp(` to ${n}( for |\\.|$)`);
  const drew = new RegExp(`^${n} draws `);
  const rows = [];
  for (const l of g.log) {
    const amount = amountIn(l.text);
    let sign = 0;
    if (drew.test(l.text)) sign = 0;
    else if (amount == null) continue;
    else if (out.test(l.text)) sign = -1;
    else if (inn.test(l.text)) sign = 1;
    else if (toMe.test(l.text) && / pays /.test(l.text)) sign = 1;
    else continue;
    const card = drew.test(l.text);
    const text = card
      ? l.text.replace(drew, 'You drew ')
      : l.text.replace(new RegExp(`(^|\\. )${n} (\\w+)`), (x, a, v) => `${a}You ${v.endsWith('sses') ? v.slice(0, -2) : v.replace(/s$/, '')}`)
        .replace(' fine and moves.', ' fine and move.').replace(toMe, (x) => x.replace(me.name, 'you'));
    rows.push({ seq: l.seq, sign, amount: card ? null : amount, text });
  }
  return rows.reverse();
}

function MoneyLog({ g, me }) {
  const rows = useMemo(() => myMoney(g, me), [g, me]);
  if (!me) return <p className="note">Watchers have no money. Pick a seat in the next game.</p>;
  const got = rows.filter((r) => r.sign > 0).reduce((a, r) => a + r.amount, 0);
  const paid = rows.filter((r) => r.sign < 0).reduce((a, r) => a + r.amount, 0);
  return (
    <div className="money-log">
      <p className="money-sum">
        <span>In <b className="fo-num pos">{money(got)}</b></span>
        <span>Out <b className="fo-num neg">{money(paid)}</b></span>
      </p>
      {rows.length ? (
        <ol className="money-rows">
          {rows.map((r) => (
            <li key={r.seq} data-sign={r.sign > 0 ? 'in' : r.sign < 0 ? 'out' : 'card'}>
              <span className="money-amt fo-num">{r.amount == null ? 'Card' : `${r.sign > 0 ? '+' : '-'}${money(r.amount)}`}</span>
              <span className="money-text">{r.text}</span>
            </li>
          ))}
        </ol>
      ) : <p className="note">Salary, buys, rent you pay or collect, taxes and your cards show up here.</p>}
    </div>
  );
}

// ---------------- centre stage ----------------
function Centre({ g, room, you, me, cur, roll, dieSize, shownPos, skew, head }) {
  const over = g.phase === 'over';
  const pos = shownPos[cur.id] ?? cur.pos;
  const sq = THEME.squares[pos];
  const color = sq.group ? THEME.groups[sq.group].color : null;
  const debtor = g.debts[0] ? g.players.find((p) => p.id === g.debts[0].from) : null;
  const mine = me && cur.id === me.id;
  let line;
  if (over) line = 'Game over';
  else if (debtor) line = debtor.id === you ? 'You must raise money' : `${debtor.name} is raising money`;
  else if (g.phase === 'auction') line = 'Auction';
  else line = mine ? 'Your turn' : `${cur.name}'s turn`;
  const a = g.auction;
  const now = useNow(!!room.auctionDeadline && g.phase === 'auction', 250);
  const left = room.auctionDeadline ? Math.max(0, Math.ceil((room.auctionDeadline - skew - now) / 1000)) : null;
  return (
    <div className="centre">
      <p className="centre-turn" style={{ '--pc': (debtor || cur).color }}>
        <span className="centre-dot" aria-hidden="true" />
        <span>{line}</span>
      </p>
      <Dice values={roll.values} rollId={roll.id} size={dieSize} label="Last roll" showTotal={roll.id > 0 || !!g.dice} />
      {head ? (
        <div className="landed headline" data-kind={head.kind} data-band="true" style={{ '--band': head.color || 'var(--fo-line-strong)' }} key={head.id}>
          <p className="landed-eyebrow">{head.eyebrow}</p>
          <p className="landed-name">{head.main}</p>
          {head.sub ? <p className="landed-sub">{head.sub}</p> : null}
        </div>
      ) : g.phase === 'auction' && a ? (
        <div className="landed" style={{ '--band': THEME.squares[a.square].group ? THEME.groups[THEME.squares[a.square].group].color : 'var(--fo-line-strong)' }} key={`auc-${a.square}`}>
          <p className="landed-eyebrow">Up for auction{left != null ? ` · ${left}s` : ''}</p>
          <p className="landed-name">{THEME.squares[a.square].name}</p>
          <p className="landed-sub">
            {a.bidder ? <>Top bid <b className="fo-num">{money(a.high)}</b> · {g.players.find((p) => p.id === a.bidder)?.name}</> : <>No bids yet · list {money(THEME.squares[a.square].price)}</>}
          </p>
        </div>
      ) : !over ? (
        <div className="landed" data-band={color ? 'true' : undefined} style={{ '--band': color || 'transparent' }} key={`${cur.id}-${pos}`} aria-live="polite">
          <p className="landed-eyebrow">{mine ? 'You are on' : `${cur.name} is on`}</p>
          <p className="landed-name">{sq.name}</p>
          <p className="landed-sub">{cur.inJail && pos === 10 ? `Serving notice · try ${Math.min(3, cur.jailTries + 1)} of 3` : squareSummary(g, pos)}</p>
        </div>
      ) : null}
    </div>
  );
}

// ---------------- the turn header ----------------
function TurnHeader({ g, room, you, me, cur, skew, onMenu }) {
  const over = g.phase === 'over';
  const deadline = room.turnDeadline;
  const now = useNow(!!deadline && !over, 500);
  const left = deadline ? Math.max(0, Math.ceil((deadline - skew - now) / 1000)) : null;
  const latest = [...g.log].reverse().find((l) => l.kind !== 'turn') || null;
  const mine = me && cur.id === me.id && !over;
  // About you: your cash (animated), the turn clock, the room code and the menu. Whose turn it is lives in the board centre.
  const self = me || { name: room.members.find((m) => m.id === you)?.name || 'Watching', color: '#5b657d' };
  return (
    <section className="turn-head" style={{ '--pc': me ? me.color : cur.color }} data-mine={mine ? 'true' : undefined} aria-label="You">
      <div className="turn-row">
        <Avatar name={self.name} color={self.color} size={34} />
        <div className="turn-id">
          {me ? (
            <>
              <p className="turn-label">{me.bankrupt ? 'You are out of the game' : over ? 'Final cash' : mine ? 'Your move' : 'Your cash'}</p>
              <p className="turn-money"><Cash value={me.cash} formatMoney={money} /></p>
            </>
          ) : (
            <>
              <p className="turn-label">You are watching</p>
              <p className="turn-money turn-watch">{over ? 'Game over' : `${cur.name}'s turn`}</p>
            </>
          )}
        </div>
        {left != null && !over ? <span className="timer" data-low={left <= 10 ? 'true' : undefined} role="timer" aria-label={`${left} seconds left in this turn`}>{left}s</span> : null}
        <span className="room-chip" translate="no" aria-label={`Room ${room.code}`}>{room.code}</span>
        <button type="button" className="fo-iconbtn" onClick={onMenu} aria-label="Game menu"><MenuIcon /></button>
      </div>
      {latest ? <p className="turn-latest" data-kind={latest.kind} key={latest.seq} aria-live="polite">{latest.text}</p> : null}
    </section>
  );
}

function MenuIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>;
}

// ---------------- actions ----------------
function Act({ a, busy, onRun }) {
  const off = !!a.disabled;
  return (
    <button type="button" className="act" data-primary={a.primary && !off ? 'true' : undefined} data-danger={a.danger ? 'true' : undefined}
      data-busy={busy ? 'true' : undefined} aria-disabled={off || busy ? 'true' : undefined} data-key={a.key}
      aria-keyshortcuts={SHORTCUTS[a.key] && a.action ? SHORTCUTS[a.key].toUpperCase() : undefined}
      onClick={() => { if (off) { toast(a.reason || 'Not right now.', 'info'); return; } if (!busy) onRun(a); }}>
      {a.icon ? <Icon name={a.icon} size={20} className="act-icon" /> : null}
      <span className="act-text">
        <span className="act-label">{busy ? 'Sending…' : a.label}{SHORTCUTS[a.key] && a.action && !off ? <kbd className="kbd" aria-hidden="true">{SHORTCUTS[a.key].toUpperCase()}</kbd> : null}</span>
        <span className="act-hint">{off ? a.reason : a.hint}</span>
      </span>
    </button>
  );
}

function useBusy(g) {
  const [busy, setBusy] = useState(null);
  const key = `${g.seq}`;
  const [seenKey, setSeenKey] = useState(key);
  if (seenKey !== key) { setSeenKey(key); if (busy) setBusy(null); }
  useEffect(() => {
    if (!busy) return undefined;
    const t = setTimeout(() => setBusy(null), 2500);
    return () => clearTimeout(t);
  }, [busy]);
  return [busy, setBusy];
}

const SHORTCUTS = { roll: 'r', buy: 'b', decline: 'a', endTurn: 'e', payFine: 'p', payDebt: 'p', useCard: 'c' };

function ActionPanel({ g, room, you, me, cur, skew, onBuild, onMortgage, onTrade, onDebt, onAuction }) {
  const [busy, setBusy] = useBusy(g);
  const autoAt = room.autoEndAt && cur.id === you && g.phase === 'end' ? room.autoEndAt : null;
  const now = useNow(!!autoAt, 200);
  const run = (a) => {
    if (a.action) { if (act(a.action)) setBusy(a.key); } else a.run?.();
  };
  // Laptop shortcuts for the main step (R roll, B buy, A auction, E end turn, P pay, C card). Ignored while typing or in a dialog.
  const keysRef = useRef({});
  keysRef.current = {};
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const t = e.target;
      if (t && t.closest && t.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (document.querySelector('.fo-dlg-layer, dialog[open]')) return;
      const fn = keysRef.current[String(e.key).toLowerCase()];
      if (fn) { e.preventDefault(); fn(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  if (!me) return <div className="actions-panel"><p className="note">You are watching this game. Chat is open to you.</p></div>;
  if (g.phase === 'over') return null;
  if (me.bankrupt) return <div className="actions-panel"><p className="note">You are out of this game. Stay and watch the finish.</p></div>;

  const owns = Object.values(g.props).some((pr) => pr.owner === you);
  const others = g.players.filter((p) => !p.bankrupt && p.id !== you);
  const debt = g.debts[0];
  const auction = g.phase === 'auction';
  const canBuild = THEME.squares.some((sq, i) => sq.type === 'property' && g.props[i].owner === you && !buildProblem(g, THEME, you, i));
  const hasBuildings = Object.values(g.props).some((pr) => pr.owner === you && pr.houses > 0);
  const build = {
    key: 'build', icon: 'build', label: 'Build', hint: canBuild ? 'Add houses to a full set' : hasBuildings ? 'Sell houses for cash' : 'Needs a full colour set',
    disabled: (!canBuild && !hasBuildings) || auction, reason: auction ? 'Wait for the auction' : 'Own a full colour set first', run: onBuild,
  };
  const manage = {
    key: 'mortgage', icon: 'mortgage', label: 'Mortgage', hint: 'Borrow half the price',
    disabled: !owns || auction, reason: auction ? 'Wait for the auction' : 'You own nothing yet', run: onMortgage,
  };
  const trade = {
    key: 'trade', icon: 'trade', label: 'Trade', hint: 'Swap with a player',
    disabled: !others.length || auction,
    reason: auction ? 'Wait for the auction' : 'Nobody to trade with', run: onTrade,
  };

  let title = null;
  let note = null;
  let main = [];
  let extra = [build, manage, trade];

  if (debt && debt.from === you) {
    const to = debt.to ? g.players.find((p) => p.id === debt.to)?.name : 'the bank';
    const short = debt.amount - me.cash;
    title = `You owe ${money(debt.amount)} to ${to}`;
    note = short > 0 ? `You have ${money(me.cash)}. Raise ${money(short)} more by selling houses or mortgaging, then pay.` : `You have ${money(me.cash)}. You can pay now.`;
    main = [
      { key: 'payDebt', icon: 'buy', label: `Pay ${money(debt.amount)}`, hint: `Settle up with ${to} and play on`, primary: true, disabled: short > 0, reason: `You need ${money(short)} more first`, action: { type: 'payDebt' } },
      { key: 'debt', icon: 'mortgage', label: 'Raise money', hint: 'Sell houses, mortgage, or declare bankruptcy', primary: short > 0, run: onDebt },
    ];
    extra = [trade];
  } else if (debt) {
    const who = g.players.find((p) => p.id === debt.from);
    title = `Waiting for ${who?.name}`;
    note = `${who?.name} owes ${money(debt.amount)} and must raise money before play goes on.`;
  } else if (auction && g.auction) {
    return (
      <div className="actions-panel">
        <AuctionPanel g={g} room={room} me={me} skew={skew} busy={busy} setBusy={setBusy} />
        <button type="button" className="fo-btn ghost small" onClick={onAuction}>Open the auction panel</button>
      </div>
    );
  } else if (cur.id === you) {
    if (g.phase === 'roll' && me.inJail) {
      title = `You are on ${JAIL_NAME}`;
      note = `Try ${me.jailTries + 1} of 3. A double gets you out. After the third miss you pay ${money(THEME.jailFine)} and move.`;
      main = [
        { key: 'roll', icon: 'dice', label: 'Roll for a double', hint: 'A double frees you and moves you', primary: true, action: { type: 'roll' } },
        { key: 'payFine', icon: 'buy', label: `Pay ${money(THEME.jailFine)}`, hint: 'Leave now, then roll as normal', disabled: me.cash < THEME.jailFine, reason: `You need ${money(THEME.jailFine)}`, action: { type: 'payFine' } },
      ];
      if (me.cards.length) main.push({ key: 'useCard', icon: 'go', label: 'Use get-out card', hint: 'Leave free, then roll as normal', action: { type: 'useCard' } });
    } else if (g.phase === 'roll') {
      main = [{ key: 'roll', icon: 'dice', label: g.rollAgain ? 'Roll again' : 'Roll the dice', hint: g.rollAgain ? 'You rolled a double, so you go again' : 'Move ahead by the total of two dice', primary: true, action: { type: 'roll' } }];
    } else if (g.phase === 'buy') {
      const sq = THEME.squares[g.pendingBuy];
      const short = sq.price - me.cash;
      title = `${sq.name} is for sale`;
      note = buyNote(g, g.pendingBuy);
      main = [
        { key: 'buy', icon: 'buy', label: `Buy for ${money(sq.price)}`, hint: 'It is yours, and others pay you rent here', primary: true, disabled: short > 0, reason: `You need ${money(short)} more: mortgage or sell first`, action: { type: 'buy' } },
        g.settings.auctions
          ? { key: 'decline', icon: 'auction', label: 'Auction it', hint: 'Skip it: everyone bids, the highest bid wins', action: { type: 'decline' } }
          : { key: 'decline', icon: 'end', label: 'Skip it', hint: 'It stays with the bank', action: { type: 'decline' } },
      ];
      if (short > 0 && owns) main.splice(1, 0, { ...manage, label: 'Raise money', hint: 'Mortgage something to afford it' });
    } else if (g.phase === 'end' && autoAt) {
      // The server ends the turn by itself shortly (room setting "Auto end turn"); Wait buys 10 seconds, twice a turn.
      const next = nextPlayer(g);
      const ms = Math.max(0, autoAt - skew - now);
      const secs = Math.ceil(ms / 1000);
      keysRef.current.e = () => act({ type: 'endTurn' });
      return (
        <div className="actions-panel">
          <div className="autoend" role="timer" aria-live="off" aria-label={`Your turn ends in ${secs} seconds`}>
            <p className="autoend-title">{secs > 0 ? <>Turn ends in <span className="fo-num">{secs}</span>…</> : 'Ending your turn…'}</p>
            <p className="autoend-sub">{next ? `Then ${next.name} rolls.` : ''} You can still build, mortgage or trade.</p>
            <span className="autoend-bar" key={autoAt} style={{ animationDuration: `${ms}ms` }} aria-hidden="true" />
            <button type="button" className="fo-btn autoend-wait" onClick={() => send({ t: 'holdTurn' })}>
              <Icon name="clock" size={18} /> Wait 10 seconds
            </button>
          </div>
          <div className="acts-extra">{extra.map((a) => <Act key={a.key} a={a} busy={false} onRun={run} />)}</div>
        </div>
      );
    } else if (g.phase === 'end') {
      const next = nextPlayer(g);
      main = [{ key: 'endTurn', icon: 'end', label: 'End turn', hint: next ? `Pass the dice to ${next.name}` : 'Pass the dice', primary: true, action: { type: 'endTurn' } }];
    }
  } else {
    const verb = g.phase === 'buy' ? `deciding on ${THEME.squares[g.pendingBuy]?.name}` : g.phase === 'end' ? 'finishing the turn' : 'about to roll';
    note = `${cur.name} is ${verb}. You can build, mortgage or trade meanwhile.`;
  }

  for (const a of main) if (SHORTCUTS[a.key] && !a.disabled && a.action) keysRef.current[SHORTCUTS[a.key]] = () => run(a);
  return (
    <div className="actions-panel">
      {title ? <h2 className="actions-title">{title}</h2> : null}
      {note ? <p className="note">{note}</p> : null}
      {main.length > 0 && <div className="acts-main">{main.map((a) => <Act key={a.key} a={a} busy={busy === a.key} onRun={run} />)}</div>}
      <div className="acts-extra">{extra.map((a) => <Act key={a.key} a={a} busy={false} onRun={run} />)}</div>
    </div>
  );
}

function buyNote(g, i) {
  const sq = THEME.squares[i];
  if (sq.type === 'property') {
    const group = THEME.groups[sq.group];
    const set = THEME.squares.map((s, k) => [s, k]).filter(([s]) => s.group === sq.group);
    const mine = set.filter(([, k]) => g.props[k].owner === g.players[g.turn].id).length;
    return `Rent ${money(sq.rent[0])}, doubled with the full ${group.name} set (you have ${mine} of ${set.length}).`;
  }
  if (sq.type === 'station') return `Rent ${money(25)} to ${money(200)}, more for each cloud you own.`;
  if (sq.type === 'utility') return 'Rent is 4 times the dice, or 10 times with both infra squares.';
  return '';
}

function nextPlayer(g) {
  const n = g.players.length;
  for (let k = 1; k <= n; k++) { const p = g.players[(g.turn + k) % n]; if (!p.bankrupt) return p; }
  return null;
}

function AuctionPanel({ g, room, me, skew, busy, setBusy }) {
  const a = g.auction;
  const sq = THEME.squares[a.square];
  const now = useNow(!!room.auctionDeadline, 250);
  const left = room.auctionDeadline ? Math.max(0, Math.ceil((room.auctionDeadline - skew - now) / 1000)) : null;
  const leader = a.bidder ? g.players.find((p) => p.id === a.bidder) : null;
  const inIt = a.active.includes(me.id);
  const top = a.bidder === me.id;
  const [custom, setCustom] = useState('');
  const bid = (amt) => { if (act({ type: 'bid', amount: amt })) setBusy(`bid${amt}`); };
  const steps = [...new Set([1, 10, 50].map((k) => a.high + k))];
  return (
    <div className="auction">
      <h2 className="actions-title">Auction: {sq.name}</h2>
      <p className="note">
        List price {money(sq.price)}. {leader ? <>Top bid <b className="fo-num">{money(a.high)}</b> by {leader.id === me.id ? 'you' : leader.name}.</> : 'No bids yet.'}
        {left != null ? <> Closes in <b className="fo-num">{left}s</b> unless someone bids.</> : null}
      </p>
      {!inIt ? <p className="note">You dropped out of this auction.</p> : (
        <>
          <div className="acts-main bid-grid">
            {steps.map((v, k) => (
              <Act key={v} a={{ key: `bid${v}`, icon: k === 0 ? 'auction' : null, label: `Bid ${money(v)}`, hint: `Top bid + ${money(v - a.high)}`, primary: k === 0 && !top, disabled: v > me.cash || top, reason: top ? 'You are the top bidder' : 'More than your cash' }}
                busy={busy === `bid${v}`} onRun={() => bid(v)} />
            ))}
          </div>
          <form className="bid-custom" onSubmit={(e) => { e.preventDefault(); const v = Math.floor(Number(custom)); if (!(v > a.high)) { toast(`Bid more than ${money(a.high)}.`); return; } if (v > me.cash) { toast('You cannot bid more cash than you have.'); return; } bid(v); setCustom(''); }}>
            <label htmlFor="bid-amt" className="fo-sr">Your bid</label>
            <input id="bid-amt" type="number" inputMode="numeric" min={a.high + 1} max={me.cash} placeholder={`Any amount over ${money(a.high)}`} value={custom} onChange={(e) => setCustom(e.target.value)} disabled={top} />
            <button type="submit" className="fo-btn ghost" disabled={top || !custom}>Bid</button>
          </form>
          <Act a={{ key: 'pass', icon: 'close', label: 'Drop out', hint: 'Stop bidding on this one', disabled: top, reason: 'The top bidder cannot drop out' }}
            busy={busy === 'pass'} onRun={() => { if (act({ type: 'auctionPass' })) setBusy('pass'); }} />
        </>
      )}
    </div>
  );
}

// ---------------- trade offers ----------------
function Offers({ g, you, me, onOpen }) {
  if (!me || me.bankrupt || g.phase === 'over') return null;
  const mineIn = g.trades.filter((t) => t.to === you);
  const mineOut = g.trades.filter((t) => t.from === you);
  if (!mineIn.length && !mineOut.length) return null;
  const name = (id) => g.players.find((p) => p.id === id)?.name || 'someone';
  return (
    <section className="offers" aria-label="Trade offers">
      {mineIn.map((t) => (
        <div key={t.id} className="offer" data-dir="in">
          <p className="offer-title"><b>{name(t.from)}</b> offers you a trade</p>
          <dl className="offer-sides">
            <dt>You get</dt><dd>{describeSide(t.give)}</dd>
            <dt>You give</dt><dd>{describeSide(t.get)}</dd>
          </dl>
          <div className="row2">
            <button type="button" className="fo-btn fo-btn-primary" onClick={() => act({ type: 'acceptTrade', id: t.id })}>Accept</button>
            <button type="button" className="fo-btn ghost" onClick={() => act({ type: 'declineTrade', id: t.id })}>Decline</button>
          </div>
          <button type="button" className="fo-btn ghost small" onClick={() => onOpen(t.id)}>Details or counter-offer</button>
        </div>
      ))}
      {mineOut.map((t) => (
        <div key={t.id} className="offer" data-dir="out">
          <p className="offer-title">Waiting for <b>{name(t.to)}</b> to answer</p>
          <dl className="offer-sides">
            <dt>You give</dt><dd>{describeSide(t.give)}</dd>
            <dt>You get</dt><dd>{describeSide(t.get)}</dd>
          </dl>
          <button type="button" className="fo-btn ghost small" onClick={() => act({ type: 'cancelTrade', id: t.id })}>Withdraw offer</button>
        </div>
      ))}
    </section>
  );
}

// ---------------- square detail actions ----------------
function SquareActions({ g, i, you, me }) {
  const sq = THEME.squares[i];
  const pr = g.props[i];
  if (!pr || !me || pr.owner !== you || g.phase === 'over') {
    if (pr && pr.owner && pr.owner !== you && sq.type !== 'utility') return <p className="detail-note">Rent here now: <b>{money(rentFor(g, THEME, i, 7))}</b></p>;
    return null;
  }
  const items = [];
  if (sq.type === 'property') {
    const b = buildProblem(g, THEME, you, i);
    items.push({ k: 'build', label: pr.houses === 4 ? `Build hotel ${money(sq.house)}` : `Build house ${money(sq.house)}`, why: b });
    if (pr.houses) items.push({ k: 'sell', label: `Sell one +${money(Math.floor(sq.house / 2))}`, why: sellProblem(g, THEME, you, i) });
  }
  if (!pr.mortgaged) items.push({ k: 'mortgage', label: `Mortgage +${money(mortgageValue(sq))}`, why: mortgageProblem(g, THEME, you, i) });
  else items.push({ k: 'unmortgage', label: `Lift mortgage ${money(unmortgageCost(sq))}`, why: unmortgageProblem(g, THEME, you, i) });
  const firstWhy = items.find((x) => x.why)?.why;
  return (
    <div className="detail-actions">
      <div className="detail-btns">
        {items.map((x) => (
          <button key={x.k} type="button" className="fo-btn ghost small" aria-disabled={x.why ? 'true' : undefined}
            onClick={() => { if (x.why) toast(x.why); else act({ type: x.k, square: i }); }}>{x.label}</button>
        ))}
      </div>
      {firstWhy ? <p className="detail-note">{firstWhy}</p> : null}
    </div>
  );
}

// ---------------- winner ----------------
function Winner({ g, room, you, onResults }) {
  const w = g.players.find((p) => p.id === g.winner);
  const ranked = [...g.players].sort((a, b) => (b.bankrupt ? -1 : netWorth(g, THEME, b.id)) - (a.bankrupt ? -1 : netWorth(g, THEME, a.id)));
  const isHost = room.hostId === you;
  return (
    <div className="winner" role="dialog" aria-modal="false" aria-labelledby="win-title" style={{ '--pc': w?.color }}>
      <Icon name="crown" size={34} className="winner-crown" />
      <h2 id="win-title" className="winner-name">{w ? (w.id === you ? 'You win' : `${w.name} wins`) : 'Game over'}</h2>
      <p className="muted small">{g.endedEarly ? 'The host ended the game. Highest net worth wins.' : 'Last founder standing.'}</p>
      <ol className="standings">
        {ranked.map((p, k) => (
          <li key={p.id}>
            <span className="fo-num rank">{k + 1}</span>
            <span className="fo-dot" style={{ background: p.color }} aria-hidden="true" />
            <span className="fo-truncate">{p.name}{p.id === you ? ' (you)' : ''}</span>
            <span className="fo-num">{p.bankrupt ? 'Out' : money(netWorth(g, THEME, p.id))}</span>
          </li>
        ))}
      </ol>
      <div className="row2">
        <button type="button" className="fo-btn ghost" onClick={onResults}>Results</button>
        {isHost ? <button type="button" className="fo-btn fo-btn-primary" onClick={() => send({ t: 'rematch' })}>Play again</button> : null}
      </div>
    </div>
  );
}

// ---------------- dialogs ----------------
function MenuDialog({ open, onClose, room, you }) {
  const isHost = room.hostId === you;
  const g = room.game;
  return (
    <Modal open={open} onClose={onClose} title="Game menu">
      <div className="menu-list">
        <div className="menu-item">
          <p><b>Room {room.code}</b></p>
          <p className="muted small">Friends can watch by joining with this code.</p>
        </div>
        <div className="menu-item">
          <p><b>Quick rules</b></p>
          <ul className="rules-list">
            <li>Roll, move, and buy what you land on. Others pay you rent there.</li>
            <li>Own a full colour set to double its rent and build houses (evenly), then a hotel.</li>
            <li>Passing {THEME.squares[0].name} pays {money(THEME.salary)}. Doubles roll again; three doubles send you to {JAIL_NAME}.</li>
            <li>Short of cash? Sell houses or mortgage. If you still cannot pay, you are out.</li>
          </ul>
        </div>
        {isHost && g && g.phase !== 'over' ? (
          <button type="button" className="fo-btn ghost" onClick={() => { if (confirm('End the game now? The highest net worth wins.')) { send({ t: 'endGame' }); onClose(); } }}>End the game now</button>
        ) : null}
        <button type="button" className="fo-btn ghost" onClick={() => { if (confirm('Leave this game? Your seat stays in the game, but this device will not be able to take it back.')) { leaveRoom(); } }}>Leave the game</button>
      </div>
    </Modal>
  );
}
