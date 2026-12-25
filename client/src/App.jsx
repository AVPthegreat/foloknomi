import { useEffect } from 'react';
import { useNet, send, savedName, saveName, clearToast, forgetRoom, clearProblem, retryNow } from './net.js';
import { THEME } from './theme.js';
import { Logo } from './ui/Board.jsx';
import { Icon } from './ui/icons.jsx';
import Game from './Game.jsx';
import { Landing, WaitingRoom, Reconnecting, RoomProblem, lobbyErrorKind, SCREEN_PROBLEMS } from './lobby/index.js';

const savedCode = () => { try { return JSON.parse(localStorage.getItem('folonomy:session') || 'null')?.code || ''; } catch { return ''; } };
const linkCode = () => (new URLSearchParams(location.search).get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);

export default function App() {
  const net = useNet();
  const { room } = net;
  const connected = net.status === 'open';
  useEffect(() => { if (!room) document.title = 'Folonomy'; }, [room]);
  let screen;
  if (!room) {
    const kind = lobbyErrorKind(net.problem);
    if (net.resuming) {
      screen = connected ? <Splash text="Reconnecting to your game…" />
        : <Reconnecting code={savedCode()} attempt={Math.max(1, net.attempt)} offline={typeof navigator !== 'undefined' && navigator.onLine === false} onRetry={retryNow} onLeave={forgetRoom} />;
    } else if (kind && SCREEN_PROBLEMS.has(kind)) {
      screen = (
        <RoomProblem kind={kind} code={net.problem?.code || linkCode()} name={savedName()} message={net.problem?.message} send={send}
          pending={!!net.pending} onBack={() => { clearProblem(); if (linkCode()) history.replaceState(null, '', '/'); }} onRetry={() => { clearProblem(); retryNow(); }} />
      );
    } else {
      screen = (
        <Landing send={send} initialName={savedName()} initialCode={linkCode()} onNameChange={saveName} pending={net.pending}
          error={net.problem} connected={connected} currency={THEME.currency} pitch={THEME.tagline || undefined} />
      );
    }
  } else if (!room.game) {
    screen = (
      <WaitingRoom room={room} you={net.you} send={send} onLeave={forgetRoom} colors={THEME.playerColors} currency={THEME.currency}
        restName={THEME.squares[20]?.name} connected={connected} error={net.lastError && Date.now() - net.lastError.at < 8000 ? net.lastError.message : null}
        onDismissError={clearProblem} />
    );
  } else screen = <Game room={room} you={net.you} net={net} />;
  return (
    <>
      {screen}
      {room ? <ConnectionBanner status={net.status} hasRoom /> : null}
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

