import { useEffect, useId, useState } from 'react';
import { useNet, send, leaveRoom, savedName, saveName, clearToast } from './net.js';
import { THEME, money } from './theme.js';
import { Logo } from './ui/Board.jsx';
import { Icon } from './ui/icons.jsx';
import Game from './Game.jsx';
import { Avatar, ChatBox } from './bits.jsx';

export default function App() {
  const net = useNet();
  const { room } = net;
  let screen;
  if (!room) screen = net.resuming ? <Splash text="Reconnecting to your game…" /> : <Home />;
  else if (!room.game) screen = <Lobby room={room} you={net.you} />;
  else screen = <Game room={room} you={net.you} net={net} />;
  return (
    <>
      {screen}
      <ConnectionBanner status={net.status} hasRoom={!!room} />
      <Toast toast={net.toast} />
    </>
  );
}

function Splash({ text }) {
  return (
    <main className="splash">
      <Logo />
      <p className="muted" role="status">{text}</p>
    </main>
  );
}

function ConnectionBanner({ status, hasRoom }) {
  if (status === 'open') return null;
  return (
    <div className="conn" role="status" data-tone={status === 'closed' ? 'bad' : 'wait'}>
      <Icon name="wifiOff" size={16} />
      <span>{status === 'closed' ? 'Connection lost. Reconnecting…' : hasRoom ? 'Reconnecting…' : 'Connecting to the game server…'}</span>
    </div>
  );
}

function Toast({ toast }) {
  return (
    <div className="toast-zone" aria-live="assertive" aria-atomic="true">
      {toast ? (
        <div key={toast.id} className="toast" data-tone={toast.tone}>
          <span>{toast.text}</span>
          <button type="button" className="fo-iconbtn toast-x" onClick={clearToast} aria-label="Dismiss message"><Icon name="close" size={16} /></button>
        </div>
      ) : null}
    </div>
  );
}

// ---------------- home ----------------
const CODE_RE = /^[A-Z]{4}$/;

function Home() {
  const params = new URLSearchParams(location.search);
  const linkCode = (params.get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  const [name, setName] = useState(savedName());
  const [code, setCode] = useState(linkCode);
  const [mode, setMode] = useState(linkCode ? 'join' : 'create');
  const [err, setErr] = useState('');
  const nameId = useId();
  const codeId = useId();
  const errId = useId();

  const submit = (e, how) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) { setErr('Type your name first.'); return; }
    saveName(n);
    if (how === 'create') { setErr(''); send({ t: 'create', name: n }); return; }
    const c = code.trim().toUpperCase();
    if (!CODE_RE.test(c)) { setErr('Room codes are 4 letters, like KMQX.'); return; }
    setErr('');
    send({ t: 'join', name: n, code: c, spectator: how === 'watch' });
  };

  return (
    <main className="home">
      <div className="home-hero">
        <Logo />
        <p className="home-lede">Buy startups, build offices, trade hard and out-last your friends. One phone each.</p>
      </div>
      <form className="panel home-card" onSubmit={(e) => submit(e, mode === 'create' ? 'create' : 'join')} noValidate>
        <div className="seg" role="tablist" aria-label="Create or join">
          <button type="button" role="tab" aria-selected={mode === 'create'} className="seg-btn" onClick={() => setMode('create')}>New room</button>
          <button type="button" role="tab" aria-selected={mode === 'join'} className="seg-btn" onClick={() => setMode('join')}>Join with a code</button>
        </div>
        <label className="field" htmlFor={nameId}>
          <span>Your name</span>
          <input id={nameId} name="name" maxLength={18} autoComplete="nickname" spellCheck={false} required value={name}
            aria-describedby={err ? errId : undefined} aria-invalid={err && !name.trim() ? 'true' : undefined}
            onChange={(e) => setName(e.target.value)} placeholder="e.g. Anant…" />
        </label>
        {mode === 'join' && (
          <label className="field" htmlFor={codeId}>
            <span>Room code</span>
            <input id={codeId} name="code" className="code-input" maxLength={4} autoComplete="off" autoCapitalize="characters" spellCheck={false}
              inputMode="text" value={code} placeholder="ABCD" aria-describedby={err ? errId : undefined}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Za-z]/g, '').slice(0, 4))} />
          </label>
        )}
        {err ? <p id={errId} className="form-err" role="alert">{err}</p> : null}
        {mode === 'create' ? (
          <button type="submit" className="fo-btn fo-btn-primary big">Create a room</button>
        ) : (
          <div className="row2">
            <button type="submit" className="fo-btn fo-btn-primary big">Join game</button>
            <button type="button" className="fo-btn ghost big" onClick={(e) => submit(e, 'watch')}>Watch</button>
          </div>
        )}
        <p className="fine">{mode === 'create' ? 'You get a 4-letter code to share. Add computer players if you are short of friends.' : 'Ask your host for the code. Watching works even after the game starts.'}</p>
      </form>
      <p className="fine center">Folonomy is a fan-made party game for friends. Company names are used for fun only.</p>
    </main>
  );
}

// ---------------- lobby ----------------
const CASH = [1000, 1500, 2000, 2500, 3000];
const TIMERS = [0, 30, 60, 90, 120];

function Lobby({ room, you }) {
  const isHost = room.hostId === you;
  const s = room.settings;
  const players = room.members.filter((m) => m.role === 'player');
  const watchers = room.members.filter((m) => m.role === 'spectator');
  const link = `${location.origin}/?room=${room.code}`;
  const [copied, setCopied] = useState(false);
  const full = players.length >= 8;
  const set = (patch) => send({ t: 'settings', settings: patch });
  useEffect(() => { document.title = `Room ${room.code} · Folonomy`; }, [room.code]);

  const copy = async () => {
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title: 'Folonomy', text: `Join my Folonomy room: ${room.code}`, url: link }); return; }
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* user cancelled */ }
  };

  return (
    <main className="lobby">
      <header className="lobby-top">
        <Logo compact />
        <button type="button" className="fo-btn ghost small" onClick={leaveRoom}>Leave room</button>
      </header>
      <section className="panel lobby-code" aria-label="Room code">
        <p className="eyebrow">Room code</p>
        <p className="code" translate="no" aria-label={`Room code ${room.code.split('').join(' ')}`}>{room.code}</p>
        <p className="muted">Friends open <b>{location.host}</b> and type this code.</p>
        <button type="button" className="fo-btn ghost" onClick={copy} aria-live="polite">{copied ? 'Link copied' : 'Share invite link'}</button>
      </section>

      <section className="panel" aria-labelledby="lobby-players">
        <div className="panel-head">
          <h2 id="lobby-players" className="fo-panel-title">Players <span className="fo-num">{players.length}/8</span></h2>
          {isHost && (
            <button type="button" className="fo-btn ghost small" disabled={full} onClick={() => send({ t: 'addBot' })}
              title={full ? 'The room is full' : 'Adds a computer player that plays its own turns'}>+ Add computer</button>
          )}
        </div>
        <ul className="lobby-list">
          {players.map((m, i) => (
            <li key={m.id} className="lobby-row">
              <Avatar name={m.name} color={THEME.playerColors[i % THEME.playerColors.length]} />
              <span className="lobby-name fo-truncate">{m.name}</span>
              {m.bot && <span className="fo-tag">Computer</span>}
              {m.id === room.hostId && <span className="fo-tag">Host</span>}
              {m.id === you && <span className="fo-tag">You</span>}
              <span className="dot" data-on={m.online ? 'true' : undefined} aria-label={m.online ? 'online' : 'offline'} role="img" />
              {isHost && m.id !== you && (
                <button type="button" className="fo-btn ghost small" onClick={() => send(m.bot ? { t: 'removeBot', id: m.id } : { t: 'kick', id: m.id })}
                  aria-label={`Remove ${m.name}`}>Remove</button>
              )}
            </li>
          ))}
        </ul>
        {players.length < 2 && <p className="muted small">You need at least 2 players. {isHost ? 'Share the code or add a computer.' : ''}</p>}
        {watchers.length > 0 && <p className="muted small">Watching: {watchers.map((w) => w.name).join(', ')}</p>}
      </section>

      <section className="panel" aria-labelledby="lobby-rules">
        <h2 id="lobby-rules" className="fo-panel-title">House rules {isHost ? '' : <span className="muted small">(the host decides)</span>}</h2>
        <div className="rules">
          <label className="field inline">
            <span>Starting cash</span>
            <select value={s.startingCash} disabled={!isHost} onChange={(e) => set({ startingCash: Number(e.target.value) })}>
              {[...new Set([...CASH, s.startingCash])].sort((a, b) => a - b).map((v) => <option key={v} value={v}>{money(v)}</option>)}
            </select>
          </label>
          <label className="field inline">
            <span>Turn timer</span>
            <select value={s.turnTimer} disabled={!isHost} onChange={(e) => set({ turnTimer: Number(e.target.value) })}>
              {[...new Set([...TIMERS, s.turnTimer])].sort((a, b) => a - b).map((v) => <option key={v} value={v}>{v ? `${v} seconds` : 'Off'}</option>)}
            </select>
          </label>
          <Toggle checked={s.auctions} disabled={!isHost} onChange={(v) => set({ auctions: v })} label="Auctions" hint="If a player skips buying, everyone bids on it." />
          <Toggle checked={s.jackpot} disabled={!isHost} onChange={(v) => set({ jackpot: v })} label={`${THEME.squares[20].name} jackpot`} hint={`Taxes and fees go into a pot. Land on ${THEME.squares[20].name} to take it.`} />
        </div>
      </section>

      {isHost ? (
        <button type="button" className="fo-btn fo-btn-primary big start-btn" disabled={players.length < 2} onClick={() => send({ t: 'start' })}>
          {players.length < 2 ? 'Waiting for a second player' : `Start the game with ${players.length} players`}
        </button>
      ) : (
        <p className="muted center wait-line" role="status">Waiting for the host to start…</p>
      )}

      <section className="panel" aria-labelledby="lobby-chat">
        <h2 id="lobby-chat" className="fo-panel-title">Chat</h2>
        <ChatBox room={room} />
      </section>
    </main>
  );
}

function Toggle({ checked, disabled, onChange, label, hint }) {
  const id = useId();
  return (
    <div className="toggle-row">
      <div>
        <label htmlFor={id} className="toggle-label">{label}</label>
        <p className="muted small" id={`${id}-h`}>{hint}</p>
      </div>
      <button id={id} type="button" role="switch" aria-checked={!!checked} aria-describedby={`${id}-h`} className="switch" disabled={disabled} onClick={() => onChange(!checked)}>
        <span className="switch-knob" />
      </button>
    </div>
  );
}
