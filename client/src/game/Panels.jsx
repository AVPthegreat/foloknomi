// Presentational pieces of the game screen. They render what game/logic.js computes and call send()/act().
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Icon, iconForType } from '../ui/icons.jsx';
import { Cash } from '../ui/PlayerPanel.jsx';
import { act, send, leaveRoom, toast } from '../net.js';
import { THEME, money, JAIL_NAME } from '../theme.js';
import { Avatar, Modal, useNow } from '../bits.jsx';
import { FaurusMark } from '../logos/BrandLogo.jsx';
import { SHORTCUTS, actionModel, auctionView, offersView, myMoney, squareActions } from './logic.js';
import { W } from '../words.js';
import { boardGuide } from './squareInfo.js';
import { resign, pauseGame, unpauseGame, requestPause, dismissPause, proposeEnd, pausedOf, pauseRequestOf, endVoteOf } from './protocol.js';

// ---------- tabs (WAI-ARIA pattern, arrow keys) ----------
export function Tabs({ label, value, onChange, items, idPrefix, sub }) {
  const move = (e) => {
    const i = items.findIndex(([k]) => k === value);
    const j = { ArrowRight: (i + 1) % items.length, ArrowLeft: (i - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[e.key];
    if (j == null) return;
    e.preventDefault();
    onChange(items[j][0]);
    document.getElementById(`${idPrefix}-tab-${items[j][0]}`)?.focus();
  };
  return (
    <div className={sub ? 'tabs sub' : 'tabs'} role="tablist" aria-label={label} onKeyDown={move}>
      {items.map(([k, text, badge]) => (
        <button key={k} type="button" role="tab" id={`${idPrefix}-tab-${k}`} aria-controls={`${idPrefix}-pane-${k}`} aria-selected={value === k}
          tabIndex={value === k ? 0 : -1} className="tab" onClick={() => onChange(k)}>
          {text}{badge}
        </button>
      ))}
    </div>
  );
}

// ---------- one action button: label, one-line hint, and the reason when it is not allowed ----------
export function Act({ a, busy, onRun }) {
  const off = !!a.disabled;
  const key = SHORTCUTS[a.key] && a.action ? SHORTCUTS[a.key] : null;
  return (
    <button type="button" className="act" data-primary={a.primary && !off ? 'true' : undefined} data-busy={busy ? 'true' : undefined}
      aria-disabled={off || busy ? 'true' : undefined} data-key={a.key} aria-keyshortcuts={key ? key.toUpperCase() : undefined}
      onClick={() => { if (off) { toast(a.reason || 'Not right now.', 'info'); return; } if (!busy) onRun(a); }}>
      {a.icon ? <Icon name={a.icon} size={20} className="act-icon" /> : null}
      <span className="act-text">
        <span className="act-label">{busy ? 'Sending…' : a.label}{key && !off ? <kbd className="kbd" aria-hidden="true">{key.toUpperCase()}</kbd> : null}</span>
        <span className="act-hint">{off ? a.reason : a.hint}</span>
      </span>
    </button>
  );
}

// "Sending…" on the button you pressed until the next snapshot (or 2.5 s).
function useBusy(seq) {
  const [busy, setBusy] = useState(null);
  const [seen, setSeen] = useState(seq);
  if (seen !== seq) { setSeen(seq); if (busy) setBusy(null); }
  useEffect(() => {
    if (!busy) return undefined;
    const t = setTimeout(() => setBusy(null), 2500);
    return () => clearTimeout(t);
  }, [busy]);
  return [busy, setBusy];
}

// ---------- the header: you (cash), the turn clock, the room code, the menu ----------
export function TurnHeader({ g, room, you, skew, onMenu, brand = false }) {
  const over = g.phase === 'over';
  const me = g.players.find((p) => p.id === you) || null;
  const cur = g.players[g.turn];
  const now = useNow(!!room.turnDeadline && !over, 500);
  const left = room.turnDeadline ? Math.max(0, Math.ceil((room.turnDeadline - skew - now) / 1000)) : null;
  const latest = [...g.log].reverse().find((l) => l.kind !== 'turn') || null;
  const mine = me && cur.id === me.id && !over && !room.paused;
  const self = me || { name: room.members.find((m) => m.id === you)?.name || 'Watching', color: '#6b625a' };
  return (
    <section className="turn-head" style={{ '--pc': me ? me.color : cur.color }} data-mine={mine ? 'true' : undefined} aria-label="You">
      {brand ? (
        <div className="desk-brand">
          <Link to="/" className="brand brand-sm" aria-label="Folonomy by Faurus, home" target="_blank" rel="noopener">
            <span className="brand-mark"><FaurusMark size={16} /></span><span className="brand-word">Folonomy</span><span className="brand-by">by Faurus</span>
          </Link>
        </div>
      ) : null}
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
        <div className="turn-tools">
          {left != null && !over ? <span className="timer" data-low={left <= 10 ? 'true' : undefined} role="timer" aria-label={`${left} seconds left in this turn`}>{left}s</span> : null}
          <span className="room-chip" translate="no" aria-label={`Room ${room.code}`}>{room.code}</span>
          <button type="button" className="fo-iconbtn" onClick={onMenu} aria-label="Game menu">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </button>
        </div>
      </div>
      {latest ? <p className="turn-latest" data-kind={latest.kind} key={latest.seq} aria-live="polite">{latest.text}</p> : null}
    </section>
  );
}

// ---------- the actions ----------
export function ActionPanel({ g, room, you, skew, onOpen, paused = false }) {
  const [busy, setBusy] = useBusy(g.seq);
  const model = actionModel(g, room, you);
  const now = useNow(model.kind === 'autoend', 200);
  const run = (a) => {
    if (a.action) { if (act(a.action)) setBusy(a.key); } else if (a.open) onOpen(a.open);
  };
  // laptop shortcuts for the main step; ignored while typing or with a dialog open
  const keys = useRef({});
  keys.current = {};
  if (model.kind === 'turn') for (const a of model.main) if (SHORTCUTS[a.key] && !a.disabled && a.action) keys.current[SHORTCUTS[a.key]] = () => run(a);
  if (model.kind === 'autoend') keys.current.e = () => act({ type: 'endTurn' });
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (document.querySelector('.fo-dlg-layer, dialog[open]')) return;
      const fn = keys.current[String(e.key).toLowerCase()];
      if (fn) { e.preventDefault(); fn(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (model.kind === 'over') return null;
  if (paused) return <div className="actions-panel"><h2 className="actions-title">The game is paused</h2><p className="note">Nothing moves until the host resumes it. Your seat, cash and companies are saved.</p></div>;
  if (model.kind === 'watch' || model.kind === 'out') return <div className="actions-panel"><p className="note">{model.note}</p></div>;
  if (model.kind === 'auction') {
    return (
      <div className="actions-panel">
        <AuctionPanel g={g} room={room} you={you} skew={skew} busy={busy} setBusy={setBusy} />
        <button type="button" className="btn btn-sm" onClick={() => onOpen('auction')}>Open the auction panel</button>
      </div>
    );
  }
  const extras = <div className="acts-extra">{model.extra.map((a) => <Act key={a.key} a={a} busy={false} onRun={run} />)}</div>;
  if (model.kind === 'autoend') {
    const ms = Math.max(0, model.autoAt - skew - now);
    const secs = Math.ceil(ms / 1000);
    return (
      <div className="actions-panel">
        <div className="autoend" role="timer" aria-live="off" aria-label={`Your turn ends in ${secs} seconds`}>
          <p className="autoend-title">{secs > 0 ? <>Turn ends in <span className="fo-num">{secs}</span>…</> : 'Ending your turn…'}</p>
          <p className="autoend-sub">{model.next ? `Then ${model.next} rolls.` : ''} You can still build, mortgage or trade.</p>
          <span className="autoend-bar" key={model.autoAt} style={{ animationDuration: `${ms}ms` }} aria-hidden="true" />
          <button type="button" className="btn autoend-wait" onClick={() => send({ t: 'holdTurn' })}><Icon name="clock" size={18} /> Wait 10 seconds</button>
        </div>
        {extras}
      </div>
    );
  }
  return (
    <div className="actions-panel">
      {model.title ? <h2 className="actions-title">{model.title}</h2> : null}
      {model.note ? <p className="note">{model.note}</p> : null}
      {model.main.length > 0 && <div className="acts-main">{model.main.map((a) => <Act key={a.key} a={a} busy={busy === a.key} onRun={run} />)}</div>}
      {extras}
    </div>
  );
}

function AuctionPanel({ g, room, you, skew, busy, setBusy }) {
  const v = auctionView(g, you);
  const now = useNow(!!room.auctionDeadline, 250);
  const left = room.auctionDeadline ? Math.max(0, Math.ceil((room.auctionDeadline - skew - now) / 1000)) : null;
  const [custom, setCustom] = useState('');
  const bid = (amount) => { if (act({ type: 'bid', amount })) setBusy(`bid${amount}`); };
  return (
    <div className="auction">
      <h2 className="actions-title">Auction: {v.sq.name}</h2>
      <p className="note">
        List price {money(v.sq.price)}. {v.leader ? <>Top bid <b className="fo-num">{money(v.high)}</b> by {v.leader.id === you ? 'you' : v.leader.name}.</> : 'No bids yet.'}
        {left != null ? <> Closes in <b className="fo-num">{left}s</b> unless someone bids.</> : null}
      </p>
      {!v.inIt ? <p className="note">You dropped out of this auction.</p> : (
        <>
          <div className="acts-main bid-grid">{v.steps.map((s) => <Act key={s.key} a={s} busy={busy === s.key} onRun={() => bid(s.amount)} />)}</div>
          <form className="bid-custom" onSubmit={(e) => {
            e.preventDefault();
            const n = Math.floor(Number(custom));
            if (!(n > v.high)) { toast(`Bid more than ${money(v.high)}.`); return; }
            if (n > v.cash) { toast('You cannot bid more cash than you have.'); return; }
            bid(n); setCustom('');
          }}>
            <label htmlFor="bid-amt" className="fo-sr">Your bid</label>
            <input id="bid-amt" className="input" type="number" inputMode="numeric" min={v.high + 1} max={v.cash} placeholder={`Any amount over ${money(v.high)}`} value={custom} onChange={(e) => setCustom(e.target.value)} disabled={v.top} />
            <button type="submit" className="btn" disabled={v.top || !custom}>Bid</button>
          </form>
          <Act a={{ key: 'pass', icon: 'close', label: 'Drop out', hint: 'Stop bidding on this one', disabled: v.top, reason: 'The top bidder cannot drop out' }}
            busy={busy === 'pass'} onRun={() => { if (act({ type: 'auctionPass' })) setBusy('pass'); }} />
        </>
      )}
    </div>
  );
}

// ---------- trade offers ----------
export function Offers({ g, you, onOpen }) {
  const me = g.players.find((p) => p.id === you);
  if (!me || me.bankrupt || g.phase === 'over') return null;
  const { incoming, outgoing } = offersView(g, you);
  if (!incoming.length && !outgoing.length) return null;
  return (
    <section className="offers" aria-label="Trade offers">
      {incoming.map((t) => (
        <div key={t.id} className="offer" data-dir="in">
          <p className="offer-title"><b>{t.who}</b> offers you a trade</p>
          <dl className="offer-sides"><dt>You get</dt><dd>{t.get}</dd><dt>You give</dt><dd>{t.give}</dd></dl>
          <div className="btn-row">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => act({ type: 'acceptTrade', id: t.id })}>Accept</button>
            <button type="button" className="btn btn-sm" onClick={() => act({ type: 'declineTrade', id: t.id })}>Decline</button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => onOpen({ trade: t.id })}>Details or counter</button>
          </div>
        </div>
      ))}
      {outgoing.map((t) => (
        <div key={t.id} className="offer" data-dir="out">
          <p className="offer-title">Waiting for <b>{t.who}</b> to answer</p>
          <dl className="offer-sides"><dt>You give</dt><dd>{t.give}</dd><dt>You get</dt><dd>{t.get}</dd></dl>
          <button type="button" className="btn btn-sm" onClick={() => act({ type: 'cancelTrade', id: t.id })}>Withdraw offer</button>
        </div>
      ))}
    </section>
  );
}

// ---------- my money ----------
export function MoneyLog({ g, you }) {
  const me = g.players.find((p) => p.id === you);
  if (!me) return <p className="note">Watchers have no money. Take a seat in the next game.</p>;
  const { rows, got, paid } = myMoney(g, me);
  return (
    <div className="money-log">
      <p className="money-sum"><span>In <b className="fo-num pos">{money(got)}</b></span><span>Out <b className="fo-num neg">{money(paid)}</b></span></p>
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

// ---------- a square's own actions, in its detail sheet ----------
export function SquareActions({ g, i, you }) {
  const m = squareActions(g, i, you);
  if (!m) return null;
  if (!m.items.length) return m.note ? <p className="detail-note">{m.note}</p> : null;
  return (
    <div className="detail-actions">
      <div className="detail-btns">
        {m.items.map((x) => (
          <button key={x.k} type="button" className="btn btn-sm" aria-disabled={x.why ? 'true' : undefined}
            onClick={() => { if (x.why) toast(x.why); else act({ type: x.k, square: i }); }}>{x.label}</button>
        ))}
      </div>
      {m.why ? <p className="detail-note">{m.why}</p> : null}
    </div>
  );
}

// ---------- a player asked the host to pause ----------
export function PauseRequestLine({ req }) {
  return (
    <div className="vote-line" role="status">
      <p><b>{req.byName}</b> asks to pause and save the game.</p>
      <span className="btn-row">
        <button type="button" className="btn btn-sm" onClick={dismissPause}>Not now</button>
        <button type="button" className="btn btn-sm btn-primary" onClick={pauseGame}>Pause</button>
      </span>
    </div>
  );
}

// ---------- an open end-game vote, when its sheet is closed ----------
export function VoteLine({ vote, onOpen }) {
  return (
    <div className="vote-line" role="status">
      <p><b>{vote.byName}</b> asked to end the game.{vote.youVoted ? ' You voted.' : ''}</p>
      <button type="button" className="btn btn-sm" onClick={onOpen}>{vote.youVoted ? 'See votes' : 'Vote'}</button>
    </div>
  );
}

// ---------- the menu ----------
export function MenuDialog({ open, onClose, room, you, onGuide }) {
  const [ask, setAsk] = useState(null); // null | 'resign' | 'pause'
  const isHost = room.hostId === you;
  const g = room.game;
  const me = g ? g.players.find((p) => p.id === you) : null;
  const live = g && g.phase !== 'over';
  const seated = !!me && !me.bankrupt && live;
  const paused = !!pausedOf(room);
  const voting = !!endVoteOf(room, you);
  const close = () => { setAsk(null); onClose(); };
  const debt = g?.debts?.find((d) => d.from === you && d.to);
  const owes = debt ? g.players.find((p) => p.id === debt.to)?.name : null;
  if (ask === 'resign') {
    return (
      <Modal open={open} onClose={close} title="Resign from this game?"
        footer={<><button type="button" className="btn" onClick={() => setAsk(null)}>Keep playing</button>
          <button type="button" className="btn btn-danger" onClick={() => { resign(); close(); }}>Resign</button></>}>
        <ul className="rules-list">
          <li>You are out for good. This cannot be undone.</li>
          {owes ? (
            <li>You owe {owes} right now, so {owes} takes everything you have: cash, companies and get-out cards.</li>
          ) : (
            <li>Your {W.offices} and {W.hqs} go back to the bank, and so do your cash and companies{g?.settings?.auctions ? ': the companies are auctioned to the other players one by one' : ''}.</li>
          )}
          {g && g.players.filter((p) => !p.bankrupt).length === 2 ? <li>With one player left, they win at once.</li> : <li>If it is your turn, play moves on to the next player.</li>}
          <li>You can stay and watch the rest of the game.</li>
        </ul>
      </Modal>
    );
  }
  if (ask === 'pause') {
    return (
      <Modal open={open} onClose={close} title="Pause and save the game?"
        footer={<><button type="button" className="btn" onClick={() => setAsk(null)}>Not now</button>
          <button type="button" className="btn btn-primary" onClick={() => { pauseGame(); close(); }}>Pause and save</button></>}>
        <ul className="rules-list">
          <li>The game stops for everyone: no turns, no timers, no auctions.</li>
          <li>Everything is saved. Friends can close the app and come back later with the room link ({location.host}/r/{room.code}) or from Your saved games on the home page.</li>
          <li>You resume it when everyone is back.</li>
        </ul>
      </Modal>
    );
  }
  return (
    <Modal open={open} onClose={close} title="Game menu">
      <div className="menu-list">
        <div className="menu-item">
          <p><b>Room {room.code}</b></p>
          <p className="muted small">Friends can watch or come back at {location.host}/r/{room.code}.</p>
        </div>
        <div className="menu-item">
          <p><b>Quick rules</b></p>
          <ul className="rules-list">
            <li>Roll, move, and buy what you land on. Others pay you rent there.</li>
            <li>{THEME.setThreshold ? `Own ${THEME.setThreshold} companies of one colour to double their base rent and build ${W.offices} (evenly), then an ${W.hq}.` : `Own a full colour set to double its rent and build ${W.offices} (evenly), then an ${W.hq}.`}</li>
            <li>Passing {THEME.squares[0].name} pays {money(THEME.salary)}. Doubles roll again; three doubles send you to {JAIL_NAME}.</li>
            <li>Short of cash? Sell {W.offices} or mortgage. If you still cannot pay, you are out.</li>
          </ul>
          <p className="small"><button type="button" className="link-btn" onClick={() => { close(); onGuide(); }}>Board guide</button> · <a className="link" href="/rules" target="_blank" rel="noopener">The full rules</a></p>
        </div>
        {isHost && live ? (
          paused
            ? <button type="button" className="btn btn-primary" onClick={() => { unpauseGame(); close(); }}>Resume the game</button>
            : <button type="button" className="btn" onClick={() => setAsk('pause')}>Pause and save</button>
        ) : null}
        {!isHost && seated && !paused ? (
          <button type="button" className="btn" disabled={!!pauseRequestOf(room)} onClick={() => { requestPause(); close(); }}>
            {pauseRequestOf(room) ? 'Pause asked for: waiting for the host' : 'Ask the host to pause'}
          </button>
        ) : null}
        {seated && !voting && !paused ? (
          <button type="button" className="btn" onClick={() => { proposeEnd(); close(); }}>Ask everyone to end the game</button>
        ) : null}
        {isHost && live ? (
          <button type="button" className="btn" onClick={() => { if (confirm('End the game now for everyone? The highest net worth wins.')) { send({ t: 'endGame' }); close(); } }}>End the game now (host)</button>
        ) : null}
        {seated ? <button type="button" className="btn btn-danger-quiet" onClick={() => setAsk('resign')}>Resign</button> : null}
        <button type="button" className="btn btn-quiet" onClick={() => { if (confirm('Leave this screen? Your seat stays in the game and is saved on this device: pick it up again from Your saved games on the home page.')) leaveRoom(); }}>Leave the game</button>
      </div>
    </Modal>
  );
}

// ---------- the rules of the special squares (theme.rulesPanel), like a rules card beside the board ----------
const RULE_ICON = { launch: 'go', start: 'go', cafe: 'parking', rest: 'parking', server_room: 'jail', jail: 'jail', outage: 'gotojail', gotojail: 'gotojail',
  pivot: 'chance', funding: 'chest', tax: 'tax', colours: 'buy', colors: 'buy', cloud: 'station', station: 'station', infra: 'utility', utility: 'utility' };
export function rulesRows(g) {
  const list = Array.isArray(THEME.rulesPanel) ? THEME.rulesPanel.filter((r) => r && r.title && r.text) : [];
  if (list.length) return list.map((r) => ({ id: String(r.id || r.title), title: r.title, text: r.text, icon: RULE_ICON[r.id] || iconForType(r.id) || 'info' }));
  return boardGuide(g).filter((r) => r.title).map((r) => ({ id: r.title, title: r.title, text: r.text, icon: r.icon }));
}
export function RulesPanel({ g, defaultOpen = false, className = '' }) {
  const rows = rulesRows(g);
  if (!rows.length) return null;
  return (
    <details className={`rules-panel ${className}`.trim()} open={defaultOpen || undefined}>
      <summary className="rules-panel-head">
        <Icon name="info" size={16} />
        <span>Square rules</span>
        <span className="rules-panel-chev" aria-hidden="true" />
      </summary>
      <ul className="rules-panel-list">
        {rows.map((r) => (
          <li key={r.id}>
            <span className="rules-panel-icon" aria-hidden="true"><Icon name={r.icon} size={16} /></span>
            <span className="rules-panel-text"><b>{r.title}</b> {r.text}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
