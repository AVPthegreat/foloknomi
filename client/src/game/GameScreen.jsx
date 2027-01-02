// The game screen: layout only. Laptop ("desk"): the board in the middle; players on the left, you and the
// actions on the right. Your tickets, the event history, your money history and the chat are folding panels.
// Phone: the board on top, a sheet with tabs (Actions, Players, My tickets, History). Logic lives in ./logic.js, timing in ./useGameFx.js, pieces in ./Panels.jsx and ./Centre.jsx.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Board from '../ui/Board.jsx';
import CardReveal from '../ui/CardReveal.jsx';
import PlayerPanel from '../ui/PlayerPanel.jsx';
import { Icon } from '../ui/icons.jsx';
import { prefersReducedMotion } from '../ui/boardGeometry.js';
import { act, send, leaveRoom, recentError, useNet } from '../net.js';
import { play } from '../sound.js';
import { HOP_MS } from '../../../shared/beats.js';
import { THEME, SQUARES, TYPE_LABELS, money } from '../theme.js';
import { ChatBox, EventLog, Fold, useFolds } from '../bits.jsx';
import { TradeDialog, BuildDialog, MortgageDialog, DebtDialog, AuctionDialog, WinnerScreen } from '../dialogs/index.js';
import useGameFx, { buzz } from './useGameFx.js';
import Centre from './Centre.jsx';
import { Tabs, TurnHeader, ActionPanel, Offers, MoneyLog, MyTickets, SquareActions, MenuDialog, VoteLine, PauseRequestLine } from './Panels.jsx';
import { SquareSheet, EndVoteSheet, PausedBanner } from './Sheets.jsx';
import { HandoverDialog, handoverCard, boycottBadges, RulesSheet, RulesFab, LoanDialog } from './FairPlay.jsx';
import { pausedOf, pauseRequestOf, whoIsBack, endVoteOf } from './protocol.js';
import { TestBadge, TestDicePicker } from './TestMode.jsx';
import { BankChip, BankSheet, LoansPanel, loansBadge } from './Loans.jsx';
import { InvestDialog } from './Invest.jsx';
import { toast } from '../net.js';
import { boardView, panelPlayers, standings, mustAct as mustActOf } from './logic.js';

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
  const wide = useMedia('(min-width: 900px)');
  const desk = useMedia('(min-width: 1100px) and (min-height: 620px)');
  const roomy = useMedia('(min-width: 1250px) and (min-height: 680px)'); // the centre fits a whole ticket
  const sideRef = useRef(null);
  const [selected, setSelected] = useState(null);
  const [dialog, setDialog] = useState(null); // 'build' | 'mortgage' | 'trade' | { trade } | 'menu' | 'guide'
  const [hidden, setHidden] = useState({}); // automatic dialogs the player closed
  const [tabPick, setTab] = useState(null);
  const fold = useFolds();
  const [expanded, setExpanded] = useState(false);
  const tab = tabPick || 'actions';
  // v0.4.4 fixed game screen: the page itself never scrolls while a game is on; panels scroll inside themselves
  useEffect(() => {
    const el = document.documentElement;
    el.classList.add('in-game');
    return () => el.classList.remove('in-game');
  }, []);
  const { roll, card, dismissCard, shownPos, beat, moods, playing, view: seen, buildNote } = useGameFx(room, you);
  const over = g.phase === 'over' && !playing;
  const cur = seen.players[seen.turn] || g.players[g.turn];
  const lastError = useNet((s) => s.lastError);
  useEffect(() => { if (lastError && Date.now() - lastError.at < 1000) play('error'); }, [lastError]);
  const must = mustActOf(g, you);
  const paused = pausedOf(room);
  const vote = endVoteOf(room, you);
  const voteKey = vote ? `${vote.by}:${vote.deadline}` : null;
  const pauseReq = room.hostId === you ? pauseRequestOf(room) : null;

  // A vote that closes without ending the game: say so (the server's system chat line says why).
  const lastVote = useRef(null);
  useEffect(() => {
    const was = lastVote.current;
    lastVote.current = voteKey;
    if (was && !voteKey && g.phase !== 'over') {
      const last = [...(room.chat || [])].reverse().find((c) => c.kind === 'system');
      const line = last && /goes on|vote to end the game was cancelled/i.test(last.text) ? last : null;
      toast(line ? line.text : 'The vote to end the game did not pass. Play goes on.', 'info', 5000);
    }
  }, [voteKey, g.phase, room.chat]);

  // unread chat, while the chat is folded away
  const chatFold = fold('chat');
  const chatVisible = chatFold.open && (desk || tab === 'history');
  const lastChat = room.chat.length ? room.chat[room.chat.length - 1].seq : 0;
  const [seenChat, setSeenChat] = useState(lastChat);
  if (chatVisible && seenChat !== lastChat) setSeenChat(lastChat);
  const unread = room.chat.filter((c) => c.seq > seenChat && c.from && c.from !== you).length;

  // the tab title, a buzz, and the actions brought into view when it becomes your move
  useEffect(() => {
    document.title = over ? 'Game over · Folonomy' : must ? 'Your move · Folonomy' : `${cur.name}'s turn · Folonomy`;
    if (!must) return undefined;
    buzz([30, 40, 30]);
    const t = setTimeout(() => setTab((k) => (k && k !== 'actions' ? 'actions' : k)), 0);
    sideRef.current?.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    return () => clearTimeout(t);
  }, [must, over, cur.name]);

  const view = useMemo(() => boardView(seen, shownPos, moods), [seen, shownPos, moods]);
  const players = useMemo(() => panelPlayers(seen, you, room.members, moods), [seen, you, room.members, moods]);
  const openSquare = useCallback((i) => setSelected(i), []);
  const onChip = useCallback((i) => { setSelected(i); setExpanded(false); }, []);
  const onOpen = useCallback((what) => {
    if (what === 'vote') { setHidden((h) => ({ ...h, vote: null })); return; }
    if (what === 'handover') { setHidden((h) => ({ ...h, handover: null })); setDialog(null); return; }
    if (what === 'debt') { setHidden((h) => ({ ...h, debt: null })); setDialog(null); } else if (what === 'auction') { setHidden((h) => ({ ...h, auction: null })); setDialog(null); } else setDialog(what);
  }, []);

  let overlay = null;
  if (over) overlay = hidden.winner ? <Results g={g} room={room} you={you} onOpen={() => setHidden((h) => ({ ...h, winner: false }))} /> : null;
  else if (card) {
    overlay = (
      <CardReveal open deck={THEME.decks[card.deck]?.name || 'Card'} byline={card.roll ? `you rolled ${card.dice ? `${card.dice[0]}+${card.dice[1]} = ` : ''}${card.roll}` : 'you drew this'} title={card.title} text={card.text} cardKey={card.key} autoFocus
        accent={card.deck === 'pivot' ? 'var(--f-pivot)' : 'var(--f-funding)'} onDismiss={dismissCard} dismissLabel="Got it" />
    );
  }

  const debtKey = g.debts[0] && g.debts[0].from === you ? `${g.debts[0].from}:${g.debts[0].amount}:${g.debts.length}` : null;
  const auctionKey = g.phase === 'auction' && g.auction ? String(g.auction.square) : null;
  const showDebt = !!debtKey && !playing && hidden.debt !== debtKey && !dialog;
  const showAuction = !!auctionKey && !playing && g.auction.active.includes(you) && hidden.auction !== auctionKey && !dialog && !showDebt && me && !me.bankrupt;
  const err = recentError();

  const showVote = !!vote && hidden.vote !== voteKey && !dialog && !showDebt && !over && selected == null;
  // v0.4.3: the bankruptcy hand-over card, for the receiver, until closed (remembered on this device), for 3 turns at most
  const ho = g.handover && g.handover.to === you ? g.handover : null;
  const hoKey = ho ? `folonomy:handover:${room.code}:${ho.seq}` : null;
  const showHandover = !!ho && !over && !playing && hidden.handover !== ho.seq && !dialog && !showDebt && !showAuction && !showVote && selected == null
    && (g.turnNo || 0) - (ho.turnNo || 0) <= 3 && !seenHandover(hoKey) && !!handoverCard(g, you);
  const header = (
    <>
      <TurnHeader g={seen} room={room} you={you} skew={skew} mood={players.find((p) => p.id === you)?.mood} onMenu={() => setDialog('menu')} />
      <BankChip g={g} onOpen={() => setDialog('bank')} />
    </>
  );
  const loanWaiting = me && !me.bankrupt ? loansBadge(g, you) : 0;
  const loanBadge = loanWaiting > 0 ? <span className="badge" aria-label={`${loanWaiting} loan items waiting on you`}>{loanWaiting > 9 ? '9+' : loanWaiting}</span> : null;
  const showLoans = !over && (g.settings?.playerLoans || (g.loans || []).length > 0);
  const loans = <LoansPanel g={g} room={room} you={you} skew={skew} onOpen={onOpen} />;
  const actions = (
    <>
      {pauseReq ? <PauseRequestLine req={pauseReq} /> : null}
      {vote && !showVote ? <VoteLine vote={vote} onOpen={() => onOpen('vote')} /> : null}
      {room.hostId === you && g.settings?.testMode && !over ? <TestDicePicker g={g} /> : null}
      <Offers g={g} you={you} onOpen={onOpen} />
      <ActionPanel g={g} room={room} you={you} skew={skew} onOpen={onOpen} paused={!!paused} playing={playing} />
    </>
  );
  const playerList = (
    <PlayerPanel players={players} squares={SQUARES} currentPlayerId={over ? null : cur.id} mortgaged={view.mortgaged} buildings={view.buildings}
      onPropertyClick={onChip} formatMoney={money} title="Players" className="side-players" />
  );
  const badge = unread > 0 ? <span className="badge" aria-label={`${unread} new`}>{unread > 9 ? '9+' : unread}</span> : null;
  const owned = Object.values(g.props).filter((pr) => pr.owner === you).length;
  const tickets = <MyTickets g={g} you={you} onOpen={onChip} />;
  // the same three panels on both layouts, as cards: My money open by default, History and Chat folded (each remembered on this
  // device); the square rules live in the popup of each square, and all of them in "How to play"
  const histories = (
    <>
      {me ? <Fold title="My money" className="fold-money" {...fold('money', true)}><MoneyLog g={seen} you={you} /></Fold> : null}
      <Fold title="History" className="fold-log" {...fold(desk ? 'log' : 'log-phone', false)}><EventLog game={seen} /></Fold>
      <Fold title="Chat" className="fold-chat" badge={badge} {...chatFold}><ChatBox room={room} you={you} compact /></Fold>
      <p className="side-howto">
        <button type="button" className="howto-btn" onClick={() => setDialog('guide')}>
          <Icon name="info" size={16} /><span>How to play</span>
        </button>
        <span className="muted small">Tap any square for its rules.</span>
      </p>
    </>
  );
  const board = (
    <main className="game-board" aria-label="Board">
      <TestBadge g={g} />
      <Board badges={{ ...boycottBadges(g), ...(potBadge(g) || {}) }} squares={SQUARES} owners={view.owners} buildings={view.buildings} mortgaged={view.mortgaged} tokens={view.tokens}
        currentPlayerId={over ? null : cur.id} detailSquare={null} onSquareClick={openSquare}
        overlay={overlay} formatMoney={money} typeLabels={TYPE_LABELS} hopMs={HOP_MS}
        label="Folonomy board. Tap a square for details.">
        <Centre g={g} room={room} you={you} onHandover={() => { markUnseen(hoKey); onOpen('handover'); }} roll={roll} dieSize={wide ? 54 : 34} shownPos={shownPos} skew={skew} beat={beat} moods={moods} playing={playing} big={roomy} paused={!!paused} view={seen} onOpen={onOpen} onDetail={openSquare} buildNote={buildNote} />
      </Board>
    </main>
  );

  let body;
  if (desk) {
    body = (
      <>
        <aside className="desk-col desk-left" aria-label="Players and histories">
          {playerList}
          {histories}
        </aside>
        {board}
        <aside className="desk-col desk-right" aria-label="You, your actions and your tickets">
          {header}
          <section className="desk-card desk-actions" ref={sideRef}>{actions}</section>
          {showLoans ? <Fold title="Loans" className="fold-loans" badge={loanBadge} {...fold('loans', true)}>{loans}</Fold> : null}
          {me && !me.bankrupt && owned ? <Fold title="My tickets" side={owned || null} {...fold('tickets', true)}>{tickets}</Fold> : null}
        </aside>
      </>
    );
  } else {
    const items = [
      ['actions', 'Actions', must && tab !== 'actions' ? <span className="dot" role="img" aria-label="your move" /> : null],
      ['players', 'Players', null],
      ['tickets', typeof window !== 'undefined' && window.innerWidth < 380 && showLoans ? 'Tickets' : 'My tickets', null],
      ...(showLoans ? [['loans', 'Loans', loanBadge]] : []),
      ['history', 'History', badge],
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
              {tab === 'tickets' && tickets}
              {tab === 'loans' && loans}
              {tab === 'history' && histories}
            </div>
          </div>
        </aside>
      </>
    );
  }

  return (
    <div className="game" data-wide={wide ? 'true' : undefined} data-layout={desk ? 'desk' : wide ? 'side' : 'phone'} data-paused={paused ? 'true' : undefined}>
      {paused && !over ? <PausedBanner paused={paused} who={whoIsBack(room)} isHost={room.hostId === you} /> : null}
      {body}
      {dialog === 'build' && <BuildDialog game={g} theme={THEME} you={you} onAct={act} error={err} onClose={() => setDialog(null)} />}
      {dialog === 'mortgage' && <MortgageDialog game={g} theme={THEME} you={you} onAct={act} error={err} onClose={() => setDialog(null)} />}
      {(dialog === 'trade' || (dialog && dialog.trade)) && (
        <TradeDialog game={g} theme={THEME} you={you} offerId={dialog.trade || null} onAct={act} error={err} onClose={() => setDialog(null)} />
      )}
      {showDebt && <DebtDialog game={g} theme={THEME} you={you} onAct={act} error={err} onTrade={() => setDialog('trade')} onClose={() => setHidden((h) => ({ ...h, debt: debtKey }))} />}
      {showAuction && (
        <AuctionDialog game={g} theme={THEME} you={you} auctionDeadline={room.auctionDeadline} serverNow={room.serverNow} onAct={act} error={err} totalSeconds={12}
          onClose={() => setHidden((h) => ({ ...h, auction: auctionKey }))} />
      )}
      {over && !hidden.winner && (
        <WinnerScreen game={g} theme={THEME} you={you} isHost={room.hostId === you} onPlayAgain={room.hostId === you ? () => send({ t: 'rematch' }) : undefined}
          onLeave={leaveRoom} onClose={() => setHidden((h) => ({ ...h, winner: true }))} />
      )}
      <MenuDialog open={dialog === 'menu'} onClose={() => setDialog(null)} room={room} you={you} onGuide={() => setDialog('guide')} />
      <RulesSheet open={dialog === 'guide'} g={g} onClose={() => { markGuideSeen(); setDialog(null); }} />
      {showHandover && <HandoverDialog g={g} you={you} onClose={() => { markSeen(hoKey); setHidden((h) => ({ ...h, handover: ho.seq })); }} />}
      <RulesFab onOpen={() => setDialog('guide')} />
      {dialog === 'loan' && <LoanDialog g={g} you={you} onClose={() => setDialog(null)} />}
      {dialog === 'bank' && <BankSheet g={g} you={you} onClose={() => setDialog(null)} />}
      {dialog === 'invest' && <InvestDialog g={g} you={you} onClose={() => setDialog(null)} />}
      <SquareSheet g={g} i={showDebt || showAuction ? null : selected} you={you} onClose={() => setSelected(null)} onGuide={() => { setSelected(null); setDialog('guide'); }}>
        {selected != null ? <SquareActions g={g} i={selected} you={you} /> : null}
      </SquareSheet>
      {showVote && <EndVoteSheet vote={vote} you={you} room={room} skew={skew} onHide={() => setHidden((h) => ({ ...h, vote: voteKey }))} />}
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
      <p className="muted small">{g.endedEarly ? 'The game was ended early. Highest net worth wins.' : 'Last founder standing.'}</p>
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

// "First game? Board guide": shown until the guide has been opened once on this device.
const GUIDE_KEY = 'folonomy:guideSeen';
function markGuideSeen() { try { localStorage.setItem(GUIDE_KEY, '1'); } catch { /* ignore */ } }
function seenHandover(key) { try { return !!key && localStorage.getItem(key) === '1'; } catch { return false; } }
function markUnseen(key) { try { if (key) localStorage.removeItem(key); } catch { /* ignore */ } }
function markSeen(key) { try { if (key) localStorage.setItem(key, '1'); } catch { /* ignore */ } }

// v0.4.2: the café pot, live on its square (only when the pot rule is on)
function potBadge(g) {
  if (!g.settings?.jackpot) return undefined;
  const i = THEME.squares.findIndex((q) => q.type === 'rest');
  return i < 0 ? undefined : { [i]: { text: money(g.jackpot || 0), label: `café pot ${money(g.jackpot || 0)}` } };
}
