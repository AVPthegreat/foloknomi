// "/r/:code": the shareable room link. Not in the room yet: a join form. In it: the waiting room, then the game.
import { useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useNet, send, savedName, saveName, forgetRoom, clearProblem, retryNow, leaveRoom, resumeSeat, hasSeat as deviceSeat, justLeft } from '../net.js';
import { useAccount } from '../api.js';
import { THEME } from '../theme.js';
import GameScreen from '../game/GameScreen.jsx';
import { WaitingRoom, Reconnecting } from '../lobby/index.js';
import { CASH_OPTIONS } from '../lobby/protocol.js';

// Starting cash choices from the theme (v0.4: derived from the board's value, one marked recommended); else the old list.
const cashMetaOf = (t) => (Array.isArray(t.startingCashOptions) ? t.startingCashOptions.filter((o) => Number.isFinite(Number(o?.value)) && Number(o.value) > 0) : []);
const cashOptionsOf = (t) => {
  const list = cashMetaOf(t).map((o) => Number(o.value));
  return list.length ? [...new Set(list)].sort((a, b) => a - b) : CASH_OPTIONS;
};
import { Page, UserAvatar } from './bits.jsx';
import GoogleButton from '../GoogleButton.jsx';


export default function RoomPage() {
  const { code: raw } = useParams();
  const code = String(raw || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  const net = useNet();
  const nav = useNavigate();
  const { room } = net;
  const connected = net.status === 'open';
  const wasIn = useRef(false);

  // Leaving the room (Leave, menu, kicked by nobody) takes you home; a kick or a lost seat stays here with a message.
  useEffect(() => {
    if (room && room.code === code) { wasIn.current = true; return; }
    if (wasIn.current && !room && !net.problem) { wasIn.current = false; nav('/', { replace: true }); }
  }, [room, code, net.problem, nav]);

  if (code.length !== 4) return <Page title="Room not found"><Missing text="That link does not have a 4-letter room code." /></Page>;

  if (room && room.code === code) {
    if (room.game) return <GameScreen key={room.gameId || room.code} room={room} you={net.you} skew={net.clockSkew} />;
    return (
      <div className="site site-room">
        <WaitingRoom room={room} you={net.you} send={send} onLeave={forgetRoom} colors={THEME.playerColors} currency={THEME.currency}
          cashOptions={cashOptionsOf(THEME)} cashMeta={cashMetaOf(THEME)}
          restName={THEME.squares[20]?.name} connected={connected} shareUrl={`${location.origin}/r/${code}`}
          error={net.lastError && Date.now() - net.lastError.at < 8000 ? net.lastError.message : null} onDismissError={clearProblem} />
      </div>
    );
  }

  if (net.resuming) {
    return (
      <Page title={`Room ${code}`}>
        {connected ? <p className="muted" role="status">Reconnecting to room {code}…</p> : (
          <Reconnecting code={code} attempt={Math.max(1, net.attempt)} offline={typeof navigator !== 'undefined' && navigator.onLine === false} onRetry={retryNow} onLeave={forgetRoom} />
        )}
      </Page>
    );
  }

  if (room && room.code !== code) {
    return (
      <Page title={`Room ${code}`}>
        <section className="box narrow">
          <h1 className="h3">You are already in room {room.code}</h1>
          <p className="muted">One room at a time. Go back to it, or leave it to join room {code}.</p>
          <div className="btn-row">
            <Link className="btn btn-primary" to={`/r/${room.code}`}>Back to room {room.code}</Link>
            <button type="button" className="btn" onClick={() => leaveRoom()}>Leave it</button>
          </div>
        </section>
      </Page>
    );
  }

  return <Page title={`Join room ${code}`}><JoinForm code={code} net={net} /></Page>;
}

function Missing({ text }) {
  return (
    <section className="box narrow">
      <h1 className="h3">Room not found</h1>
      <p className="muted">{text}</p>
      <Link className="btn" to="/">Go home</Link>
    </section>
  );
}

function JoinForm({ code, net }) {
  const uid = useId();
  const { user, rooms, clientId } = useAccount();
  const [name, setName] = useState(() => savedName());
  const [err, setErr] = useState(null);
  const shown = user ? user.name : name;
  const hasSeat = !!user && (rooms || []).some((r) => r.code === code);
  const tried = useRef(false);
  const connected = net.status === 'open';
  const p = net.problem;
  const message = p?.t === 'kicked' ? 'The host removed you from this room.'
    : p?.t === 'resumeFailed' ? 'Your seat in this room is gone (the game may have ended). You can join again or watch.'
      : p?.t === 'error' ? p.message : null;
  const go = (spectator) => {
    const n = shown.trim();
    setErr(null); clearProblem();
    if (!n) { setErr('Type the name your friends will see.'); document.getElementById(`${uid}-name`)?.focus(); return; }
    if (!user) saveName(n);
    send({ t: 'join', name: n, code, ...(spectator ? { spectator: true } : {}) });
  };
  // Signed in with a seat in this room (from another device, say): take it back at once.
  // A seat saved on this device (a game you left, or one paused and saved): take it back with its token.
  // Signed in with a seat in this room (from another device, say): join takes it back.
  useEffect(() => {
    if (!connected || tried.current || p) return;
    if (deviceSeat(code) && !justLeft(code)) { tried.current = true; resumeSeat(code); return; }
    if (hasSeat) { tried.current = true; send({ t: 'join', name: user.name, code }); }
  }, [hasSeat, connected, p, user, code]);
  return (
    <section className="box narrow" aria-labelledby={`${uid}-t`}>
      <p className="eyebrow">Room <span translate="no">{code}</span></p>
      <h1 id={`${uid}-t`} className="h2 h2-sm">{deviceSeat(code) ? 'Your seat is saved' : 'Join the game'}</h1>
      {deviceSeat(code) ? (
        <div className="seat-back">
          <p className="muted">This device has a seat in this game. Take it back to carry on where you left off.</p>
          <button type="button" className="btn btn-primary" disabled={!connected} onClick={() => resumeSeat(code)}>Take your seat back</button>
        </div>
      ) : null}
      <form className="form" noValidate onSubmit={(e) => { e.preventDefault(); go(e.nativeEvent.submitter?.value === 'watch'); }}>
        {user ? (
          <p className="playing-as"><UserAvatar user={user} size={28} /> <span>You play as <b>{user.name}</b></span></p>
        ) : (
          <div className="field">
            <label htmlFor={`${uid}-name`}>Your name</label>
            <input id={`${uid}-name`} className="input" value={shown} maxLength={16} autoComplete="nickname" spellCheck={false} autoFocus
              onChange={(e) => setName(e.target.value)} aria-invalid={err ? 'true' : undefined} aria-describedby={err ? `${uid}-err` : undefined} />
            {err ? <p id={`${uid}-err`} className="err small">{err}</p> : null}
          </div>
        )}
        <div className="btn-row">
          <button type="submit" value="join" className="btn btn-primary" disabled={!!net.pending || !connected} aria-busy={net.pending === 'join' || undefined}>
            {net.pending === 'join' ? 'Joining…' : 'Join room'}
          </button>
          <button type="submit" value="watch" className="btn" disabled={!!net.pending || !connected}>Watch instead</button>
        </div>
        {message ? <p className="err" role="alert">{message}</p> : null}
        {p?.code === 'signin' && clientId ? <GoogleButton /> : null}
        {!connected ? <p className="muted small" role="status">Connecting to the game server…</p> : null}
      </form>
      <p className="muted small">Not your room? <Link className="link" to="/">Start your own</Link>.</p>
    </section>
  );
}
