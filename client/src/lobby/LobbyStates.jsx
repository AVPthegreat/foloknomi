// Reconnecting and room-problem screens (room not found, full, already started, removed, closed, server busy).
import { useEffect, useRef } from 'react';
import { Icon } from './icons.jsx';
import { Logo, Spinner } from './parts.jsx';
import { msg, MAX_PLAYERS } from './protocol.js';

function useFocusOnMount() {
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  return ref;
}

/**
 * Shown while the socket is down and a saved session is being resumed.
 * @param {object} p
 * @param {string} [p.code]       the room being resumed
 * @param {number} [p.attempt]    1, 2, 3… (after 3 a "Leave" choice is offered more strongly)
 * @param {boolean} [p.offline]   navigator.onLine === false
 * @param {()=>void} [p.onRetry]  try now
 * @param {()=>void} [p.onLeave]  give up and go to the start screen (clear the saved session)
 */
export function Reconnecting({ code, attempt = 1, offline = false, onRetry, onLeave }) {
  const head = useFocusOnMount();
  const stuck = attempt >= 4;
  return (
    <main className="fo-lb fo-lb-state">
      <div className="fo-lb-state-logo fo-lb-enter"><Logo size="sm" /></div>
      <section className="fo-lb-card fo-lb-state-card fo-lb-enter" style={{ '--d': 1 }} aria-labelledby="fo-lb-rc-title" aria-busy={!offline}>
        <div className="fo-lb-state-visual" data-tone={offline ? 'warn' : 'info'}>
          {offline ? <Icon name="wifiOff" size={30} /> : <Spinner size={34} />}
        </div>
        <h1 id="fo-lb-rc-title" ref={head} tabIndex={-1} className="fo-lb-state-title">
          {offline ? 'You are offline' : 'Reconnecting…'}
        </h1>
        <p className="fo-lb-state-body">
          {offline
            ? 'Check your Wi-Fi or mobile data. We will reconnect as soon as you are back.'
            : <>Getting you back into {code ? <>room <b className="fo-lb-mono">{code}</b></> : 'your room'}. Your seat and money are kept.</>}
        </p>
        {!offline && attempt > 1 ? <p className="fo-lb-help fo-lb-center fo-lb-num" role="status">Attempt {attempt}</p> : null}
        <div className="fo-lb-state-actions">
          {onRetry ? (
            <button type="button" className={`fo-lb-btn ${stuck ? 'fo-lb-btn-primary' : 'fo-lb-btn-secondary'} fo-lb-btn-block`} onClick={onRetry}>
              <Icon name="refresh" size={18} /> Try again now
            </button>
          ) : null}
          {onLeave ? (
            <button type="button" className="fo-lb-btn fo-lb-btn-ghost fo-lb-btn-block" onClick={onLeave}>
              <Icon name="arrowLeft" size={18} /> Back to start
            </button>
          ) : null}
        </div>
      </section>
    </main>
  );
}

const COPY = {
  not_found: {
    icon: 'search', tone: 'warn',
    title: (c) => (c ? `No room with code ${c}` : 'That room does not exist'),
    body: () => 'Check the four letters with your host. Empty rooms close after a few hours.',
  },
  full: {
    icon: 'users', tone: 'info',
    title: (c) => (c ? `Room ${c} is full` : 'This room is full'),
    body: (max) => `It already has ${max} players. You can still watch the game live.`,
    watch: true,
  },
  started: {
    icon: 'play', tone: 'info',
    title: () => 'This game has already started',
    body: () => 'New players cannot join mid-game, but you can watch it live and chat.',
    watch: true,
  },
  kicked: {
    icon: 'door', tone: 'warn',
    title: () => 'The host removed you from the room',
    body: () => 'You can join another room or create your own.',
  },
  expired: {
    icon: 'door', tone: 'warn',
    title: () => 'That room has closed',
    body: () => 'The game ended or the room was empty for too long. Start a new one in seconds.',
  },
  server_full: {
    icon: 'alert', tone: 'warn',
    title: () => 'The server is busy',
    body: () => 'Too many rooms are open right now. Try again in a minute.',
    retry: true,
  },
  spectators_full: {
    icon: 'eye', tone: 'warn',
    title: () => 'Too many people are watching',
    body: () => 'This room has no more spectator seats. Ask a player to share their screen instead.',
  },
  generic: {
    icon: 'alert', tone: 'bad',
    title: () => 'Something went wrong',
    body: (max, message) => message || 'Please try that again.',
    retry: true,
  },
};

/**
 * A full-screen card for a lobby problem. Pair with lobbyErrorKind() from protocol.js.
 * @param {object} p
 * @param {string} p.kind                 not_found | full | started | kicked | expired | server_full | spectators_full | generic
 * @param {string} [p.code]               the room code the person tried
 * @param {string} [p.name]               their name (needed for "Watch instead")
 * @param {string} [p.message]            server text, shown for 'generic'
 * @param {(m:object)=>void} [p.send]     to send the watch request
 * @param {boolean} [p.pending]           a watch request is in flight
 * @param {()=>void} p.onBack             back to the start screen (keep the name; focus the code field)
 * @param {()=>void} [p.onRetry]          for server_full / generic
 */
export function RoomProblem({ kind, code, name, message, send, pending = false, onBack, onRetry, maxPlayers = MAX_PLAYERS }) {
  const head = useFocusOnMount();
  const c = COPY[kind] || COPY.generic;
  const canWatch = c.watch && send && name && code;
  return (
    <main className="fo-lb fo-lb-state">
      <div className="fo-lb-state-logo fo-lb-enter"><Logo size="sm" /></div>
      <section className="fo-lb-card fo-lb-state-card fo-lb-enter" style={{ '--d': 1 }} aria-labelledby="fo-lb-pb-title">
        <div className="fo-lb-state-visual" data-tone={c.tone}><Icon name={c.icon} size={30} /></div>
        <h1 id="fo-lb-pb-title" ref={head} tabIndex={-1} className="fo-lb-state-title">{c.title(code)}</h1>
        <p className="fo-lb-state-body">{c.body(maxPlayers, message)}</p>
        <div className="fo-lb-state-actions">
          {canWatch ? (
            <button type="button" className="fo-lb-btn fo-lb-btn-primary fo-lb-btn-block" disabled={pending} aria-busy={pending || undefined} onClick={() => send(msg.watch(name, code))}>
              {pending ? <Spinner /> : <Icon name="eye" size={18} />} Watch the game
            </button>
          ) : null}
          {c.retry && onRetry ? (
            <button type="button" className="fo-lb-btn fo-lb-btn-primary fo-lb-btn-block" onClick={onRetry}>
              <Icon name="refresh" size={18} /> Try again
            </button>
          ) : null}
          <button type="button" className={`fo-lb-btn ${canWatch || (c.retry && onRetry) ? 'fo-lb-btn-ghost' : 'fo-lb-btn-primary'} fo-lb-btn-block`} onClick={onBack}>
            <Icon name="arrowLeft" size={18} /> {kind === 'not_found' ? 'Try another code' : 'Back to start'}
          </button>
        </div>
      </section>
    </main>
  );
}
