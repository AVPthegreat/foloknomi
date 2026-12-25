// The game screen: layout only. Laptop ("desk"): the board in the middle; players and all events on the left; you,
// the actions and your money on the right. Phone: the board on top, a sheet with tabs (Actions, Players,
// All events, My money). Logic lives in ./logic.js, timing in ./useGameFx.js, pieces in ./Panels.jsx and ./Centre.jsx.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Board from '../ui/Board.jsx';
import CardReveal from '../ui/CardReveal.jsx';
import PlayerPanel from '../ui/PlayerPanel.jsx';
import { Icon } from '../ui/icons.jsx';
import { prefersReducedMotion } from '../ui/boardGeometry.js';
import { act, send, leaveRoom, recentError } from '../net.js';
import { THEME, SQUARES, TYPE_LABELS, money } from '../theme.js';
import { ChatBox, EventLog } from '../bits.jsx';
import { TradeDialog, BuildDialog, MortgageDialog, DebtDialog, AuctionDialog, WinnerScreen } from '../dialogs/index.js';
import useGameFx, { buzz } from './useGameFx.js';
import Centre from './Centre.jsx';
import { Tabs, TurnHeader, ActionPanel, Offers, MoneyLog, SquareActions, MenuDialog } from './Panels.jsx';
import { boardView, panelPlayers, standings, mustAct as mustActOf, lastSeq } from './logic.js';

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

export default function GameScreen({ room, you, skew }) {
  const g = room.game;
  const me = g.players.find((p) => p.id === you) || null;
  const cur = g.players[g.turn];
  const over = g.phase === 'over';
  const wide = useMedia('(min-width: 900px)');
  const desk = useMedia('(min-width: 1100px) and (min-height: 620px)');
  const sideRef = useRef(null);
  const [selected, setSelected] = useState(null);
  const [dialog, setDialog] = useState(null); // 'build' | 'mortgage' | 'trade' | { trade } | 'menu'
  const [hidden, setHidden] = useState({}); // automatic dialogs the player closed
  const [tabPick, setTab] = useState(null);
  const [logTab, setLogTab] = useState('log');
  const [expanded, setExpanded] = useState(false);
  const tab = tabPick || 'actions';
  const { roll, card, dismissCard, shownPos, head } = useGameFx(room, you);
  const must = mustActOf(g, you);

  // unread events badge
  const logVisible = logTab === 'log' && (desk || tab === 'log');
  const seen = useRef(lastSeq(g));
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (logVisible) seen.current = lastSeq(g);
    const n = logVisible ? 0 : g.log.filter((l) => l.seq > seen.current).length;
    const t = setTimeout(() => setUnread(n), 0);
    return () => clearTimeout(t);
  }, [g, logVisible]);

  // the tab title, a buzz, and the actions brought into view when it becomes your move
  useEffect(() => {
    document.title = over ? 'Game over · Folonomy' : must ? 'Your move · Folonomy' : `${cur.name}'s turn · Folonomy`;
    if (!must) return undefined;
    buzz([30, 40, 30]);
    const t = setTimeout(() => setTab((k) => (k && k !== 'actions' ? 'actions' : k)), 0);
    sideRef.current?.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    return () => clearTimeout(t);
  }, [must, over, cur.name]);

  const view = useMemo(() => boardView(g, shownPos), [g, shownPos]);
  const players = useMemo(() => panelPlayers(g, you, room.members), [g, you, room.members]);
  const openSquare = useCallback((i) => setSelected((s) => (s === i ? null : i)), []);
  const onChip = useCallback((i) => { setSelected(i); setExpanded(false); }, []);
  const detailExtra = useCallback((i) => <SquareActions g={g} i={i} you={you} />, [g, you]);
  const onOpen = useCallback((what) => {
    if (what === 'debt') { setHidden((h) => ({ ...h, debt: null })); setDialog(null); } else if (what === 'auction') { setHidden((h) => ({ ...h, auction: null })); setDialog(null); } else setDialog(what);
  }, []);

  let overlay = null;
  if (over) overlay = hidden.winner ? <Results g={g} room={room} you={you} onOpen={() => setHidden((h) => ({ ...h, winner: false }))} /> : null;
  else if (card) {
    overlay = (
      <CardReveal open deck={THEME.decks[card.deck]?.name || 'Card'} byline="you drew this" title={card.title} text={card.text} cardKey={card.key} autoFocus
        accent={card.deck === 'pivot' ? '#ffb86b' : '#7cc8ff'} onDismiss={dismissCard} dismissLabel="Got it" />
    );
  }

  const debtKey = g.debts[0] && g.debts[0].from === you ? `${g.debts[0].from}:${g.debts[0].amount}:${g.debts.length}` : null;
  const auctionKey = g.phase === 'auction' && g.auction ? String(g.auction.square) : null;
  const showDebt = !!debtKey && hidden.debt !== debtKey && !dialog;
  const showAuction = !!auctionKey && g.auction.active.includes(you) && hidden.auction !== auctionKey && !dialog && !showDebt && me && !me.bankrupt;
  const err = recentError();

  const header = <TurnHeader g={g} room={room} you={you} skew={skew} onMenu={() => setDialog('menu')} brand={desk} />;
  const actions = <><Offers g={g} you={you} onOpen={onOpen} /><ActionPanel g={g} room={room} you={you} skew={skew} onOpen={onOpen} /></>;
  const playerList = (
    <PlayerPanel players={players} squares={SQUARES} currentPlayerId={over ? null : cur.id} mortgaged={view.mortgaged} buildings={view.buildings}
      onPropertyClick={onChip} formatMoney={money} title="Players" className="side-players" />
  );
  const badge = unread > 0 ? <span className="badge" aria-label={`${unread} new`}>{unread > 9 ? '9+' : unread}</span> : null;
  const events = (prefix, items) => (
    <>
      <Tabs label="All events and chat" value={logTab} onChange={setLogTab} items={items} idPrefix={prefix} sub={prefix === 's'} />
      <div className={prefix === 'd' ? 'desk-scroll' : undefined} role="tabpanel" id={`${prefix}-pane-${logTab}`} aria-labelledby={`${prefix}-tab-${logTab}`}>
        {logTab === 'log' ? <EventLog game={g} /> : <ChatBox room={room} compact />}
      </div>
    </>
  );
  const board = (
    <main className="game-board" aria-label="Board">
      <Board squares={SQUARES} owners={view.owners} buildings={view.buildings} mortgaged={view.mortgaged} tokens={view.tokens}
        currentPlayerId={over ? null : cur.id} detailSquare={selected} onDetailClose={() => setSelected(null)} onSquareClick={openSquare}
        overlay={overlay} formatMoney={money} typeLabels={TYPE_LABELS} renderDetailExtra={detailExtra} hopMs={wide ? 130 : 115}
        label="Folonomy board. Tap a square for details.">
        <Centre g={g} room={room} you={you} roll={roll} dieSize={wide ? 54 : 34} shownPos={shownPos} skew={skew} head={head} />
      </Board>
    </main>
  );

  let body;
  if (desk) {
    body = (
      <>
        <aside className="desk-col desk-left" aria-label="Players and all events">
          <section className="desk-card desk-players">{playerList}</section>
          <section className="desk-card desk-events" aria-label="All events">{events('d', [['log', 'All events', badge], ['chat', 'Chat', null]])}</section>
        </aside>
        {board}
        <aside className="desk-col desk-right" aria-label="You, your actions and your money">
          {header}
          <section className="desk-card desk-actions" ref={sideRef}>{actions}</section>
          <section className="desk-card desk-money" aria-labelledby="money-title">
            <h2 id="money-title" className="desk-title">My money</h2>
            <div className="desk-scroll"><MoneyLog g={g} you={you} /></div>
          </section>
        </aside>
      </>
    );
  } else {
    const items = [
      ['actions', 'Actions', must && tab !== 'actions' ? <span className="dot" role="img" aria-label="your move" /> : null],
      ['players', 'Players', null],
      ['log', 'All events', badge],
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
              {tab === 'players' && playerList}
              {tab === 'log' && events('s', [['log', 'Events', null], ['chat', 'Chat', null]])}
              {tab === 'money' && <MoneyLog g={g} you={you} />}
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
      {showDebt && <DebtDialog game={g} theme={THEME} you={you} onAct={act} error={err} onTrade={() => setDialog('trade')} onClose={() => setHidden((h) => ({ ...h, debt: debtKey }))} />}
      {showAuction && (
        <AuctionDialog game={g} theme={THEME} you={you} auctionDeadline={room.auctionDeadline} serverNow={room.serverNow} onAct={act} error={err}
          onClose={() => setHidden((h) => ({ ...h, auction: auctionKey }))} />
      )}
      {over && !hidden.winner && (
        <WinnerScreen game={g} theme={THEME} you={you} isHost={room.hostId === you} onPlayAgain={room.hostId === you ? () => send({ t: 'rematch' }) : undefined}
          onLeave={leaveRoom} onClose={() => setHidden((h) => ({ ...h, winner: true }))} />
      )}
      <MenuDialog open={dialog === 'menu'} onClose={() => setDialog(null)} room={room} you={you} />
    </div>
  );
}

// After the winner screen is closed: a compact result in the board centre.
function Results({ g, room, you, onOpen }) {
  const w = g.players.find((p) => p.id === g.winner);
  const isHost = room.hostId === you;
  return (
    <div className="winner" role="dialog" aria-modal="false" aria-labelledby="win-title" style={{ '--pc': w?.color }}>
      <Icon name="crown" size={34} className="winner-crown" />
      <h2 id="win-title" className="winner-name">{w ? (w.id === you ? 'You win' : `${w.name} wins`) : 'Game over'}</h2>
      <p className="muted small">{g.endedEarly ? 'The host ended the game. Highest net worth wins.' : 'Last founder standing.'}</p>
      <ol className="standings">
        {standings(g).map((p, k) => (
          <li key={p.id}>
            <span className="fo-num rank">{k + 1}</span>
            <span className="fo-dot" style={{ background: p.color }} aria-hidden="true" />
            <span className="fo-truncate">{p.name}{p.id === you ? ' (you)' : ''}</span>
            <span className="fo-num">{p.bankrupt ? 'Out' : money(p.worth)}</span>
          </li>
        ))}
      </ol>
      <div className="btn-row">
        <button type="button" className="btn" onClick={onOpen}>Results</button>
        {isHost ? <button type="button" className="btn btn-primary" onClick={() => send({ t: 'rematch' })}>Play again</button> : null}
      </div>
    </div>
  );
}
